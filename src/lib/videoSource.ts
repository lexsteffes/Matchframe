import * as dbx from './dropbox'
import { getVideoFileFor } from './localVideos'
import { findDropboxCopy, type Project } from './store'

// Liefert eine abspielbare Adresse für das Video eines Spiels:
// lokale Kopie (Objekt-URL) → sonst Dropbox-Backup → sonst Dropbox-Original.
// Ergebnisse werden zwischengespeichert (Dropbox-Links gelten 4 h, wir nehmen 3 h).

export interface VideoSource {
  url: string
  remote: boolean
}

const cache = new Map<string, { src: VideoSource; until: number }>()

export async function resolveVideo(p: Project): Promise<VideoSource> {
  const v = p.video
  if (!v) throw new Error('Diesem Spiel ist kein Video zugeordnet.')
  const key = v.source === 'local' ? 'local:' + v.localId : 'dropbox:' + v.path
  const hit = cache.get(key)
  if (hit && hit.until > Date.now()) return hit.src
  let src: VideoSource | null = null
  const file = await getVideoFileFor(v)
  if (file) src = { url: URL.createObjectURL(file), remote: false }
  else
    try {
      src = await remoteSource(v)
    } catch (e) {
      if (e instanceof dbx.OfflineError)
        throw new Error(`Das Video „${v.name}“ liegt nicht auf diesem Gerät und ist ohne Internet nicht verfügbar. Tipp: Mit Internet in der Analyse „Auf diesem Gerät speichern“ wählen.`)
      throw e
    }
  cache.set(key, { src, until: Date.now() + (src.remote ? 3 * 3600_000 : Infinity) })
  return src
}

async function remoteSource(v: NonNullable<Project['video']>): Promise<VideoSource> {
  let src: VideoSource | null = null
  if (v.source === 'local') {
    const copy = v.path ? { path_display: v.path } : await findDropboxCopy(v.name, v.size).catch(() => undefined)
    if (copy) src = { url: await dbx.temporaryLink(copy.path_display), remote: true }
    if (!src) throw new Error(`Das Video „${v.name}“ ist auf diesem Gerät nicht gespeichert. Öffne das Spiel in der Analyse, um es hinzuzufügen.`)
  } else if (v.path) {
    src = { url: await dbx.temporaryLink(v.path), remote: true }
  } else throw new Error('Video nicht gefunden.')
  return src
}

/** Abgelaufenen/kaputten Eintrag verwerfen, damit der nächste Versuch neu auflöst. */
export function forgetVideo(p: Project) {
  const v = p.video
  if (!v) return
  const key = v.source === 'local' ? 'local:' + v.localId : 'dropbox:' + v.path
  const hit = cache.get(key)
  if (hit && !hit.src.remote) URL.revokeObjectURL(hit.src.url)
  cache.delete(key)
}

/** Quelle für den Export: lokale Datei direkt (schneller, ohne Objekt-URL), sonst Dropbox-Link. */
export async function resolveExportSource(p: Project): Promise<string | File> {
  const v = p.video
  if (v) {
    const file = await getVideoFileFor(v)
    if (file) return file
  }
  const src = await resolveVideo(p)
  if (!src.remote) {
    // Objekt-URL ohne Datei? (sollte nicht vorkommen) – über fetch in eine Datei wandeln
    const blob = await (await fetch(src.url)).blob()
    return new File([blob], v?.name ?? 'video', { type: blob.type })
  }
  return src.url
}

/**
 * Lädt das Video eines Spiels von diesem Gerät nach Dropbox (/videos/…), damit es auf
 * anderen Geräten (Arbeits-PC, iPad) verfügbar ist. Gibt den Dropbox-Pfad zurück.
 */
export async function backupVideo(
  v: NonNullable<Project['video']>,
  onProgress?: (fraction: number) => void,
  signal?: AbortSignal,
): Promise<string> {
  const file = await getVideoFileFor(v)
  if (!file) throw new Error('Das Video liegt nicht auf diesem Gerät.')
  const existing = await findDropboxCopy(v.name, file.size).catch(() => undefined)
  if (existing) {
    onProgress?.(1)
    return existing.path_display
  }
  const entry = await dbx.uploadLarge(`/videos/${v.name}`, file, onProgress, signal)
  return entry.path_display
}
