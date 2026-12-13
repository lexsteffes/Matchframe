import type { CaptionPos, Freeze } from './drawing'
// Datenhaltung in Dropbox (App-Ordner):
//   /kader.json                     Mannschaft und Spieler
//   /projekte/<id>/projekt.json     ein Spiel mit Video-Verweis (später auch Tags, Clips …)
//   /videos/…                       hochgeladene Spielvideos (Videos dürfen aber überall liegen)
//   /exporte/…                      exportierte Clips

import * as dbx from './dropbox'

export const VIDEO_EXT = /\.(mp4|m4v|mov|webm)$/i

export interface Player {
  id: string
  name: string
  number?: number
  position?: string
}

export interface Squad {
  version: 1
  teamName: string
  players: Player[]
}

export interface ProjectVideo {
  /** 'local' = im lokalen Matchframe-Speicher auf dem Mac, sonst Dropbox */
  source?: 'dropbox' | 'local'
  /** Dropbox-Pfad (bei source 'dropbox'; bei 'local' das Backup des Originals in Dropbox, falls vorhanden) */
  path?: string
  /** ID im lokalen Speicher (bei source 'local') */
  localId?: string
  name: string
  size: number
}

export function videoKey(v: ProjectVideo): string {
  return v.source === 'local' ? 'local:' + v.localId : 'dropbox:' + (v.path ?? '').toLowerCase()
}

export interface Project {
  version: 1
  id: string
  home: string
  away: string
  date: string // YYYY-MM-DD
  score?: { home: number; away: number }
  notes: string
  video?: ProjectVideo
  /** verwendetes Tagging-Board */
  boardId?: string
  /** getaggte Szenen */
  tags?: Tag[]
  createdAt: string
  updatedAt: string
}

/**
 * Eine getaggte Szene. Name, Kategorie und Farbe werden mitgespeichert,
 * damit die Szene auch dann stimmt, wenn das Board später geändert wird.
 */
export interface Tag {
  id: string
  actionId: string
  name: string
  category: string
  color: string
  /** Zeitpunkt des Klicks (s) */
  time: number
  /** Szenenbeginn / -ende (s) */
  start: number
  end: number
  /** Spieler-IDs aus dem Kader */
  players: string[]
  /** Standbilder mit Zeichnungen (Clip-Editor) */
  freezes?: Freeze[]
  /** Kommentar, der während der Szene unten eingeblendet wird */
  comment?: string
  /** Position des Kommentars im Video */
  commentPos?: CaptionPos
  createdAt: string
}

export function newId(): string {
  return crypto.randomUUID().slice(0, 8)
}

function slug(s: string) {
  return s
    .toLowerCase()
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .replace(/ß/g, 'ss')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 40)
}

export function projectFolderId(p: Pick<Project, 'date' | 'home' | 'away'>) {
  return `${p.date}_${slug(p.home)}-vs-${slug(p.away)}_${newId()}`
}

const projectPath = (id: string) => `/projekte/${id}/projekt.json`

// ---------- Kader ----------

export async function loadSquad(): Promise<Squad> {
  const raw = await dbx.downloadText('/kader.json')
  if (!raw) return { version: 1, teamName: '', players: [] }
  return JSON.parse(raw) as Squad
}

export async function saveSquad(squad: Squad): Promise<void> {
  await dbx.writeFile('/kader.json', JSON.stringify(squad, null, 2))
}

// ---------- Projekte ----------

export async function listProjects(): Promise<Project[]> {
  let entries: dbx.DropboxEntry[]
  try {
    entries = await dbx.listFolder('/projekte')
  } catch (e) {
    if (String(e).includes('not_found')) return []
    throw e
  }
  const files = entries.filter((e) => e['.tag'] === 'file' && e.name === 'projekt.json')
  const projects = await Promise.all(
    files.map(async (f) => {
      try {
        const raw = await dbx.downloadText(f.path_lower)
        return raw ? (JSON.parse(raw) as Project) : null
      } catch {
        return null
      }
    }),
  )
  return projects.filter((p): p is Project => !!p).sort((a, b) => b.date.localeCompare(a.date))
}

export async function loadProject(id: string): Promise<Project | null> {
  const raw = await dbx.downloadText(projectPath(id))
  return raw ? (JSON.parse(raw) as Project) : null
}

export async function saveProject(p: Project): Promise<Project> {
  const next = { ...p, updatedAt: new Date().toISOString() }
  await dbx.writeFile(projectPath(p.id), JSON.stringify(next, null, 2))
  return next
}

/** Löscht nur das Projekt (Tags, Notizen …), nie das Video. */
export async function deleteProject(id: string): Promise<void> {
  await dbx.deletePath(`/projekte/${id}`)
}

/** Sucht in Dropbox ein Video mit gleichem Namen und gleicher Größe (Backup des Originals). */
export async function findDropboxCopy(name: string, size: number): Promise<dbx.DropboxEntry | undefined> {
  const vids = await listVideos()
  return vids.find((v) => v.name === name && v.size === size) ?? vids.find((v) => v.name.toLowerCase() === name.toLowerCase() && v.size === size)
}

export async function listVideos(): Promise<dbx.DropboxEntry[]> {
  const all = await dbx.listFolder('')
  return all
    .filter((e) => e['.tag'] === 'file' && VIDEO_EXT.test(e.name) && !e.path_lower.startsWith('/exporte/'))
    .sort((a, b) => a.path_lower.localeCompare(b.path_lower))
}
