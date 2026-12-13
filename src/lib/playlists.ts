import * as sync from './sync'
import { newId, parseAll } from './store'

// Playlists liegen in Dropbox unter /playlists/<id>.json.
// Ein Eintrag verweist auf eine getaggte Szene (Spiel + Tag). start/end sind
// optionale Anpassungen für diese Playlist (Clip-Editor, M4) – ohne sie gilt die Szene.

export interface PlaylistItem {
  id: string
  projectId: string
  tagId: string
  start?: number
  end?: number
}

export interface Playlist {
  version: 1
  id: string
  name: string
  items: PlaylistItem[]
  createdAt: string
  updatedAt: string
}

const path = (id: string) => `/playlists/${id}.json`

export async function listPlaylists(): Promise<Playlist[]> {
  const lists = parseAll<Playlist>(await sync.readFolder('/playlists', (n) => n.endsWith('.json')))
  return lists.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
}

export function newPlaylist(name: string): Playlist {
  const now = new Date().toISOString()
  return { version: 1, id: newId(), name, items: [], createdAt: now, updatedAt: now }
}

export async function savePlaylist(p: Playlist): Promise<Playlist> {
  const next = { ...p, updatedAt: new Date().toISOString() }
  await sync.writeText(path(p.id), JSON.stringify(next, null, 2))
  return next
}

export async function deletePlaylist(id: string): Promise<void> {
  await sync.removePath(path(id))
}
