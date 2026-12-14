// Automatische Sicherung der Spielvideos in Dropbox: Liegt ein Video nur auf diesem Gerät,
// wird es im Hintergrund nach Dropbox (/videos/…) hochgeladen. So ist es auf allen Geräten verfügbar.

import { OfflineError } from './dropbox'
import { getVideoFileFor } from './localVideos'
import * as sync from './sync'
import { listProjects, listVideos, loadProject, saveProject, type Project } from './store'
import { backupVideo } from './videoSource'

export interface BackupStatus {
  /** Name des Videos, das gerade hochgeladen wird */
  current: string | null
  progress: number
  /** noch zu sichernde Videos (inkl. aktuellem) */
  waiting: number
  error: string | null
}

let status: BackupStatus = { current: null, progress: 0, waiting: 0, error: null }
const listeners = new Set<(s: BackupStatus) => void>()
function set(p: Partial<BackupStatus>) {
  status = { ...status, ...p }
  listeners.forEach((l) => l(status))
}
export const getBackupStatus = () => status
export function onBackupStatus(fn: (s: BackupStatus) => void) {
  listeners.add(fn)
  return () => void listeners.delete(fn)
}

let running: Promise<void> | null = null
let again = false
let retry: number | undefined

/** Alle Videos, die nur auf diesem Gerät liegen, nach Dropbox sichern (läuft im Hintergrund). */
export function ensureBackups(): Promise<void> {
  if (running) {
    again = true
    return running
  }
  running = run().finally(() => {
    running = null
    if (again) {
      again = false
      void ensureBackups()
    }
  })
  return running
}

async function setPath(id: string, path: string) {
  const p = await loadProject(id)
  if (p?.video && !p.video.path) await saveProject({ ...p, video: { ...p.video, path } })
}

async function run() {
  clearTimeout(retry)
  if (!navigator.onLine) return
  let projects: Project[]
  let inDropbox: Awaited<ReturnType<typeof listVideos>>
  try {
    ;[projects, inDropbox] = await Promise.all([listProjects(), listVideos()])
  } catch {
    retry = window.setTimeout(() => void ensureBackups(), 5 * 60_000)
    return
  }
  // Spiele mit lokalem Video ohne bekannte Sicherung
  const todo: Project[] = []
  for (const p of projects) {
    const v = p.video
    if (!v || v.source !== 'local' || v.path) continue
    const copy = inDropbox.find((e) => e.name.toLowerCase() === v.name.toLowerCase() && e.size === v.size)
    if (copy) await setPath(p.id, copy.path_display)
    else if (await getVideoFileFor(v)) todo.push(p)
  }
  // gleiche Videos (mehrere Spiele mit demselben Video) nur einmal hochladen
  const byVideo = new Map<string, Project[]>()
  for (const p of todo) {
    const k = `${p.video!.name}|${p.video!.size}`
    byVideo.set(k, [...(byVideo.get(k) ?? []), p])
  }
  let left = byVideo.size
  set({ waiting: left, error: null })
  const warn = (e: BeforeUnloadEvent) => e.preventDefault()
  if (left) window.addEventListener('beforeunload', warn)
  try {
    for (const games of byVideo.values()) {
      const v = games[0].video!
      set({ current: v.name, progress: 0 })
      try {
        const path = await backupVideo(v, (f) => set({ progress: f }))
        for (const g of games) await setPath(g.id, path)
        await sync.flush()
      } catch (e) {
        const offline = e instanceof OfflineError || !navigator.onLine
        set({ error: offline ? null : (e as Error).message })
        retry = window.setTimeout(() => void ensureBackups(), offline ? 60_000 : 10 * 60_000)
        return
      }
      set({ waiting: --left })
    }
  } finally {
    window.removeEventListener('beforeunload', warn)
    set({ current: null, progress: 0, waiting: status.error ? status.waiting : 0 })
  }
}

/** Beim Start und wenn wieder Internet da ist. */
export function startBackups() {
  window.setTimeout(() => void ensureBackups(), 3000)
  window.addEventListener('online', () => void ensureBackups())
}
