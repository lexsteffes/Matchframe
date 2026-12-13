// Lokaler Videospeicher (wie bei Desktop-Programmen): Spielvideos werden einmal
// in den privaten Speicher von Matchframe im Browser kopiert (Origin Private File System).
// Kein Upload, kein Internet nötig – Projekte, Tags und Exporte liegen weiter in Dropbox.

export interface LocalVideo {
  id: string
  name: string
  size: number
  importedAt: string
}

const INDEX_KEY = 'mf.localVideos'

function readIndex(): LocalVideo[] {
  try {
    return JSON.parse(localStorage.getItem(INDEX_KEY) || '[]') as LocalVideo[]
  } catch {
    return []
  }
}

function writeIndex(list: LocalVideo[]) {
  localStorage.setItem(INDEX_KEY, JSON.stringify(list))
}

export function localVideosSupported(): boolean {
  return typeof navigator.storage?.getDirectory === 'function' && typeof Worker !== 'undefined'
}

async function videoDir() {
  const root = await navigator.storage.getDirectory()
  return root.getDirectoryHandle('videos', { create: true })
}

/** Liste der lokal gespeicherten Videos (nur die, deren Datei wirklich noch existiert). */
export async function listLocalVideos(): Promise<LocalVideo[]> {
  if (!localVideosSupported()) return []
  const dir = await videoDir()
  const present = new Set<string>()
  for await (const name of (dir as unknown as { keys(): AsyncIterable<string> }).keys()) present.add(name)
  const list = readIndex().filter((v) => present.has(v.id))
  writeIndex(list)
  return list
}

export async function getLocalVideoFile(id: string): Promise<File | null> {
  if (!localVideosSupported()) return null
  try {
    const dir = await videoDir()
    const fh = await dir.getFileHandle(id)
    const file = await fh.getFile()
    return file.size > 0 ? file : null
  } catch {
    return null
  }
}

// ---------- Zuletzt benutzt (für „Platz freigeben“) ----------
const USED_KEY = 'mf.videoUsed'
export function lastUsed(id: string): number | null {
  try {
    return (JSON.parse(localStorage.getItem(USED_KEY) || '{}') as Record<string, number>)[id] ?? null
  } catch {
    return null
  }
}
function markUsed(id: string) {
  try {
    const m = JSON.parse(localStorage.getItem(USED_KEY) || '{}') as Record<string, number>
    m[id] = Date.now()
    localStorage.setItem(USED_KEY, JSON.stringify(m))
  } catch {
    /* egal */
  }
}

/**
 * Lokale Datei zum Video eines Spiels – erst über die gespeicherte ID, sonst über Name + Größe
 * (die ID ist je Gerät verschieden, z. B. MacBook und iPad).
 */
export async function getVideoFileFor(v: { localId?: string; name: string; size: number }): Promise<File | null> {
  let id = v.localId
  let file = id ? await getLocalVideoFile(id) : null
  if (!file) {
    id = findLocalVideo(v.name, v.size)?.id
    file = id ? await getLocalVideoFile(id) : null
  }
  if (file && id) markUsed(id)
  return file
}

/** Gleiches Video (Name + Größe) schon vorhanden? Dann nicht erneut kopieren. */
export function findLocalVideo(name: string, size: number): LocalVideo | undefined {
  return readIndex().find((v) => v.name === name && v.size === size)
}

export async function requestPersistentStorage(): Promise<boolean> {
  try {
    if (await navigator.storage.persisted()) return true
    return await navigator.storage.persist()
  } catch {
    return false
  }
}

export async function storageEstimate(): Promise<{ usage: number; quota: number } | null> {
  try {
    const e = await navigator.storage.estimate()
    return { usage: e.usage ?? 0, quota: e.quota ?? 0 }
  } catch {
    return null
  }
}

/** Kopiert eine Datei vom Mac in den lokalen Matchframe-Speicher. */
export async function importLocalVideo(file: File, onProgress?: (fraction: number) => void): Promise<LocalVideo> {
  if (!localVideosSupported()) throw new Error('Dieser Browser unterstützt keinen lokalen Videospeicher (privates Fenster?).')
  const existing = findLocalVideo(file.name, file.size)
  if (existing && (await getLocalVideoFile(existing.id))) {
    onProgress?.(1)
    return existing
  }

  const est = await storageEstimate()
  if (est && est.quota && est.quota - est.usage < file.size) {
    throw new Error('Nicht genug Speicherplatz für dieses Video. Lösche ältere lokale Videos unter „Lokale Videos“.')
  }
  await requestPersistentStorage()

  const ext = file.name.match(/\.[a-z0-9]+$/i)?.[0] ?? '.mp4'
  const video: LocalVideo = { id: crypto.randomUUID() + ext.toLowerCase(), name: file.name, size: file.size, importedAt: new Date().toISOString() }

  await runWorker({ file, fileName: video.id }, video.id, onProgress)
  writeIndex([...readIndex().filter((v) => v.id !== video.id), video])
  return video
}

/** Holt ein Video aus Dropbox (Download-Link) zurück in den lokalen Speicher. */
export async function importLocalVideoFromUrl(
  url: string,
  name: string,
  size: number,
  onProgress?: (fraction: number) => void,
): Promise<LocalVideo> {
  if (!localVideosSupported()) throw new Error('Dieser Browser unterstützt keinen lokalen Videospeicher.')
  const existing = findLocalVideo(name, size)
  if (existing && (await getLocalVideoFile(existing.id))) return existing
  await requestPersistentStorage()
  const ext = name.match(/\.[a-z0-9]+$/i)?.[0] ?? '.mp4'
  const video: LocalVideo = { id: crypto.randomUUID() + ext.toLowerCase(), name, size, importedAt: new Date().toISOString() }
  await runWorker({ url, size, fileName: video.id }, video.id, onProgress)
  writeIndex([...readIndex().filter((v) => v.id !== video.id), video])
  return video
}

async function runWorker(message: { file?: File; url?: string; size?: number; fileName: string }, id: string, onProgress?: (f: number) => void) {
  const worker = new Worker(new URL('./opfsWorker.ts', import.meta.url), { type: 'module' })
  try {
    await new Promise<void>((resolve, reject) => {
      worker.onmessage = (e) => {
        if (e.data.type === 'progress') onProgress?.(e.data.value)
        else if (e.data.type === 'done') resolve()
        else if (e.data.type === 'error') reject(new Error(e.data.message))
      }
      worker.onerror = (e) => reject(new Error(e.message || 'Kopieren fehlgeschlagen.'))
      worker.postMessage(message)
    })
  } catch (e) {
    await deleteLocalVideo(id).catch(() => {})
    throw e
  } finally {
    worker.terminate()
  }
}

export async function deleteLocalVideo(id: string): Promise<void> {
  const dir = await videoDir()
  await dir.removeEntry(id).catch(() => {})
  writeIndex(readIndex().filter((v) => v.id !== id))
}
