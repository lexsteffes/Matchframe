import * as dbx from './dropbox'
import { newId } from './store'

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
  let entries: dbx.DropboxEntry[] = []
  try {
    entries = await dbx.listFolder('/playlists')
  } catch (e) {
    if (!String(e).includes('not_found')) throw e
  }
  const lists = await Promise.all(
    entries
      .filter((e) => e['.tag'] === 'file' && e.name.endsWith('.json'))
      .map(async (e) => {
        try {
          const raw = await dbx.downloadText(e.path_lower)
          return raw ? (JSON.parse(raw) as Playlist) : null
        } catch {
          return null
        }
      }),
  )
  return lists.filter((p): p is Playlist => !!p).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
}

export function newPlaylist(name: string): Playlist {
  const now = new Date().toISOString()
  return { version: 1, id: newId(), name, items: [], createdAt: now, updatedAt: now }
}

export async function savePlaylist(p: Playlist): Promise<Playlist> {
  const next = { ...p, updatedAt: new Date().toISOString() }
  await dbx.writeFile(path(p.id), JSON.stringify(next, null, 2))
  return next
}

export async function deletePlaylist(id: string): Promise<void> {
  await dbx.deletePath(path(id)).catch((e) => {
    if (!String(e).includes('not_found')) throw e
  })
}
