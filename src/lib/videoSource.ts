import * as dbx from './dropbox'
import { getLocalVideoFile } from './localVideos'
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
  if (v.source === 'local' && v.localId) {
    const file = await getLocalVideoFile(v.localId)
    if (file) src = { url: URL.createObjectURL(file), remote: false }
    else {
      const copy = v.path ? { path_display: v.path } : await findDropboxCopy(v.name, v.size).catch(() => undefined)
      if (copy) src = { url: await dbx.temporaryLink(copy.path_display), remote: true }
    }
    if (!src) throw new Error(`Das Video „${v.name}“ ist auf diesem Mac nicht mehr gespeichert. Öffne das Spiel in der Analyse, um es neu hinzuzufügen.`)
  } else if (v.path) {
    src = { url: await dbx.temporaryLink(v.path), remote: true }
  } else throw new Error('Video nicht gefunden.')
  cache.set(key, { src, until: Date.now() + (src.remote ? 3 * 3600_000 : Infinity) })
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
  if (v?.source === 'local' && v.localId) {
    const file = await getLocalVideoFile(v.localId)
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
