// Offline-Modus: Alle Matchframe-Daten (Projekte, Kader, Boards, Playlists) liegen
// zusätzlich auf dem Gerät (IndexedDB). Änderungen werden sofort lokal gespeichert
// und im Hintergrund nach Dropbox hochgeladen – auch später, wenn wieder Internet da ist.
// Videos sind davon nicht betroffen (die liegen im lokalen Videospeicher).

import * as dbx from './dropbox'

const DB_NAME = 'matchframe'
const FILES = 'files' // path_lower → CachedFile
const PENDING = 'pending' // path_lower → PendingOp

interface CachedFile {
  path: string
  text: string
  hash?: string
}
interface PendingOp {
  path: string
  op: 'write' | 'delete'
  text?: string
  ts: number
}

// ---------- IndexedDB ----------

let dbPromise: Promise<IDBDatabase> | null = null
function db(): Promise<IDBDatabase> {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1)
      req.onupgradeneeded = () => {
        req.result.createObjectStore(FILES)
        req.result.createObjectStore(PENDING)
      }
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => reject(req.error)
    })
  }
  return dbPromise
}

function reqP<T>(r: IDBRequest<T>): Promise<T> {
  return new Promise((res, rej) => {
    r.onsuccess = () => res(r.result)
    r.onerror = () => rej(r.error)
  })
}

async function store(name: string, mode: IDBTransactionMode = 'readonly') {
  return (await db()).transaction(name, mode).objectStore(name)
}
const get = async <T>(name: string, key: string) => (await reqP((await store(name)).get(key))) as T | undefined
const put = async (name: string, key: string, value: unknown) => void (await reqP((await store(name, 'readwrite')).put(value, key)))
const del = async (name: string, key: string) => void (await reqP((await store(name, 'readwrite')).delete(key)))
async function all<T>(name: string): Promise<Map<string, T>> {
  const s = await store(name)
  const [keys, values] = await Promise.all([reqP(s.getAllKeys()), reqP(s.getAll())])
  return new Map(keys.map((k, i) => [String(k), values[i] as T]))
}

const norm = (p: string) => p.toLowerCase()
const under = (key: string, folder: string) => key === norm(folder) || key.startsWith(norm(folder) + '/')

// ---------- Status ----------

export interface SyncStatus {
  online: boolean
  pending: number
  syncing: boolean
  error: string | null
}
let status: SyncStatus = { online: navigator.onLine, pending: 0, syncing: false, error: null }
const listeners = new Set<(s: SyncStatus) => void>()
function setStatus(p: Partial<SyncStatus>) {
  status = { ...status, ...p }
  listeners.forEach((l) => l(status))
}
export function getSyncStatus() {
  return status
}
export function onSyncStatus(fn: (s: SyncStatus) => void) {
  listeners.add(fn)
  return () => void listeners.delete(fn)
}

const isOffline = (e: unknown) => e instanceof dbx.OfflineError || !navigator.onLine

// ---------- Lesen ----------

/** Eine Datei lesen: ausstehende lokale Änderung → Dropbox → lokale Kopie. */
export async function readText(path: string): Promise<string | null> {
  const key = norm(path)
  const p = await get<PendingOp>(PENDING, key)
  if (p) return p.op === 'write' ? p.text! : null
  try {
    const text = await dbx.downloadText(path)
    if (text === null) await del(FILES, key)
    else await put(FILES, key, { path, text } satisfies CachedFile)
    setStatus({ online: true })
    return text
  } catch (e) {
    if (!isOffline(e)) throw e
    setStatus({ online: false })
    return (await get<CachedFile>(FILES, key))?.text ?? null
  }
}

/** Alle Dateien eines Ordners (rekursiv), die `accept` erfüllen – online aktuell, offline aus der lokalen Kopie. */
export async function readFolder(folder: string, accept: (name: string) => boolean): Promise<string[]> {
  const cached = await all<CachedFile>(FILES)
  const pending = await all<PendingOp>(PENDING)
  const texts = new Map<string, string>()
  try {
    let entries: dbx.DropboxEntry[] = []
    try {
      entries = await dbx.listFolder(folder)
    } catch (e) {
      if (!String(e).includes('not_found')) throw e
    }
    setStatus({ online: true })
    const files = entries.filter((e) => e['.tag'] === 'file' && accept(e.name))
    const seen = new Set(files.map((f) => f.path_lower))
    // Lokale Kopien von Dateien, die in Dropbox gelöscht wurden, aufräumen (außer es wartet eine Änderung)
    for (const key of cached.keys()) if (under(key, folder) && accept(key.split('/').pop()!) && !seen.has(key) && !pending.has(key)) await del(FILES, key)
    await Promise.all(
      files.map(async (f) => {
        const c = cached.get(f.path_lower)
        if (c && f.content_hash && c.hash === f.content_hash) {
          texts.set(f.path_lower, c.text) // unverändert – nicht erneut laden
          return
        }
        try {
          const text = await dbx.downloadText(f.path_lower)
          if (text === null) return
          texts.set(f.path_lower, text)
          await put(FILES, f.path_lower, { path: f.path_display, text, hash: f.content_hash } satisfies CachedFile)
        } catch {
          if (c) texts.set(f.path_lower, c.text)
        }
      }),
    )
  } catch (e) {
    if (!isOffline(e)) throw e
    setStatus({ online: false })
    for (const [key, c] of cached) if (under(key, folder) && accept(key.split('/').pop()!)) texts.set(key, c.text)
  }
  // Ausstehende lokale Änderungen haben Vorrang
  for (const [key, p] of pending) {
    if (!under(key, folder)) continue
    if (p.op === 'delete') for (const k of [...texts.keys()]) if (under(k, key)) texts.delete(k)
    if (p.op === 'write' && accept(key.split('/').pop()!)) texts.set(key, p.text!)
  }
  return [...texts.values()]
}

// ---------- Schreiben ----------

/** Speichert sofort auf dem Gerät und lädt im Hintergrund nach Dropbox hoch. */
export async function writeText(path: string, text: string): Promise<void> {
  const key = norm(path)
  await put(PENDING, key, { path, op: 'write', text, ts: Date.now() } satisfies PendingOp)
  await put(FILES, key, { path, text } satisfies CachedFile)
  await refreshCount()
  void flush()
}

/** Löscht eine Datei oder einen Ordner (lokal sofort, in Dropbox im Hintergrund). */
export async function removePath(path: string): Promise<void> {
  const key = norm(path)
  for (const k of (await all<PendingOp>(PENDING)).keys()) if (under(k, key)) await del(PENDING, k)
  for (const k of (await all<CachedFile>(FILES)).keys()) if (under(k, key)) await del(FILES, k)
  await put(PENDING, key, { path, op: 'delete', ts: Date.now() } satisfies PendingOp)
  await refreshCount()
  void flush()
}

async function refreshCount() {
  setStatus({ pending: (await all<PendingOp>(PENDING)).size })
}

let flushing: Promise<void> | null = null
let retryTimer: number | undefined

/** Ausstehende Änderungen nach Dropbox hochladen. */
export function flush(): Promise<void> {
  if (!flushing)
    flushing = doFlush().finally(() => {
      flushing = null
    })
  return flushing
}

async function doFlush() {
  clearTimeout(retryTimer)
  const ops = [...(await all<PendingOp>(PENDING)).entries()].sort((a, b) => a[1].ts - b[1].ts)
  if (!ops.length) return setStatus({ pending: 0, syncing: false, error: null })
  if (!navigator.onLine) return setStatus({ online: false, pending: ops.length, syncing: false })
  setStatus({ syncing: true, pending: ops.length })
  for (const [key, op] of ops) {
    try {
      if (op.op === 'write') {
        const entry = await dbx.writeFile(op.path, op.text!)
        const cur = await get<CachedFile>(FILES, key)
        if (cur && cur.text === op.text) await put(FILES, key, { ...cur, hash: entry.content_hash })
      } else {
        await dbx.deletePath(op.path).catch((e) => {
          if (!String(e).includes('not_found')) throw e
        })
      }
      // nur entfernen, wenn in der Zwischenzeit keine neuere Änderung kam
      const now = await get<PendingOp>(PENDING, key)
      if (now && now.ts === op.ts) await del(PENDING, key)
      setStatus({ online: true, error: null })
    } catch (e) {
      const offline = isOffline(e)
      setStatus({ online: !offline, syncing: false, error: offline ? null : (e as Error).message })
      await refreshCount()
      // später erneut versuchen
      retryTimer = window.setTimeout(() => void flush(), offline ? 30_000 : 60_000)
      return
    }
  }
  await refreshCount()
  setStatus({ syncing: false })
  // während des Hochladens neu entstandene Änderungen gleich mitnehmen
  if (status.pending) void flush()
}

/** Beim Start: Status laden, bei Verbindung hochladen. */
export function startSync() {
  void refreshCount().then(() => flush())
  window.addEventListener('online', () => {
    setStatus({ online: true })
    void flush()
  })
  window.addEventListener('offline', () => setStatus({ online: false }))
  // Beim Zurückkehren in die App (z. B. iPad aus dem Standby) erneut versuchen
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && void flush())
}

/** Beim Abmelden: lokale Kopie der Daten entfernen (Videos bleiben). */
export async function clearLocalData() {
  for (const name of [FILES, PENDING]) await reqP((await store(name, 'readwrite')).clear())
  await refreshCount()
}
