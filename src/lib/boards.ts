// Tagging-Boards: Kategorien (Spalten) mit Aktionen (Buttons).
// Gespeichert in Dropbox unter /boards/<id>.json

import * as dbx from './dropbox'
import { newId } from './store'

export interface BoardAction {
  id: string
  name: string
  /** Tastenkürzel (ein Zeichen, klein geschrieben) */
  hotkey?: string
  /** Sekunden vor dem Klick */
  pre: number
  /** Sekunden nach dem Klick */
  post: number
}

export interface BoardCategory {
  id: string
  name: string
  color: string
  actions: BoardAction[]
}

export interface Board {
  version: 1
  id: string
  name: string
  categories: BoardCategory[]
  updatedAt: string
}

export const DEFAULT_PRE = 5
export const DEFAULT_POST = 5

/** Vom Videoplayer belegte Tasten – dürfen nicht als Tastenkürzel verwendet werden. */
export const RESERVED_KEYS = new Set([' ', 'f', 'm', ',', '.'])

/**
 * Tastenkürzel aus einem Tastendruck. Format: optionale Modifier ("ctrl+", "alt+", "shift+")
 * gefolgt von der Taste, z. B. "a", "shift+a", "alt+1". ⌘-Kombinationen gehören dem Browser.
 * Gibt null zurück, wenn der Tastendruck kein gültiges Kürzel ist.
 */
export function hotkeyFromEvent(e: KeyboardEvent | { key: string; code: string; shiftKey: boolean; altKey: boolean; ctrlKey: boolean; metaKey: boolean }): string | null {
  if (e.metaKey) return null
  if (['Shift', 'Alt', 'Control', 'Meta', 'CapsLock', 'Dead'].includes(e.key)) return null
  let base: string | null = null
  const digit = /^(?:Digit|Numpad)(\d)$/.exec(e.code)
  const letter = /^Key([A-Z])$/.exec(e.code)
  if (digit) base = digit[1]
  else if (!e.altKey && e.key.length === 1 && e.key !== ' ') base = e.key.toLowerCase()
  else if (letter) base = letter[1].toLowerCase()
  else if (e.key.length === 1 && e.key !== ' ') base = e.key.toLowerCase()
  if (!base) return null
  // Bei Sonderzeichen ist Shift schon im Zeichen enthalten (z. B. „!“), bei Buchstaben/Ziffern nicht.
  const shift = e.shiftKey && (/^[\p{L}\d]$/u.test(base))
  return (e.ctrlKey ? 'ctrl+' : '') + (e.altKey ? 'alt+' : '') + (shift ? 'shift+' : '') + base
}

/** Anzeige eines Kürzels im Mac-Stil, z. B. "⇧A", "⌥1". */
export function formatHotkey(k: string): string {
  const parts = k.split('+')
  const base = parts.pop()!
  const sym: Record<string, string> = { ctrl: '⌃', alt: '⌥', shift: '⇧' }
  return parts.map((m) => sym[m] ?? m).join('') + base.toUpperCase()
}

export const CATEGORY_COLORS = ['#3DDC84', '#F59E0B', '#60A5FA', '#FACC15', '#F472B6', '#A78BFA', '#2DD4BF', '#F87171', '#94A3B8']

export const DEFAULT_BOARD_ID = 'fussball-standard'

function cat(name: string, color: string, actions: [string, string][]): BoardCategory {
  return {
    id: newId(),
    name,
    color,
    actions: actions.map(([n, k]) => ({ id: newId(), name: n, hotkey: k || undefined, pre: DEFAULT_PRE, post: DEFAULT_POST })),
  }
}

export function defaultBoard(): Board {
  return {
    version: 1,
    id: DEFAULT_BOARD_ID,
    name: 'Fußball Standard',
    updatedAt: new Date().toISOString(),
    categories: [
      cat('Angriff', '#3DDC84', [
        ['Spielaufbau', 'a'],
        ['Letztes Drittel', 's'],
        ['Konter', 'd'],
        ['Flanke', 'g'],
        ['Torchance', 'h'],
        ['Tor', 'j'],
      ]),
      cat('Verteidigung', '#F59E0B', [
        ['Pressing', 'q'],
        ['Gegenpressing', 'w'],
        ['Balleroberung', 'e'],
        ['Torchance Gegner', 'r'],
        ['Gegentor', 't'],
      ]),
      cat('Umschalten', '#60A5FA', [
        ['Umschalten Offensive', 'u'],
        ['Umschalten Defensive', 'i'],
      ]),
      cat('Standards', '#FACC15', [
        ['Ecke', '1'],
        ['Freistoß', '2'],
        ['Ecke Gegner', '3'],
        ['Freistoß Gegner', '4'],
      ]),
    ],
  }
}

const boardPath = (id: string) => `/boards/${id}.json`

/** Alle Boards; ist noch keins gespeichert, gibt es die Vorlage „Fußball Standard“. */
export async function listBoards(): Promise<Board[]> {
  let entries: dbx.DropboxEntry[] = []
  try {
    entries = await dbx.listFolder('/boards')
  } catch (e) {
    if (!String(e).includes('not_found')) throw e
  }
  const boards = (
    await Promise.all(
      entries
        .filter((e) => e['.tag'] === 'file' && e.name.endsWith('.json'))
        .map(async (e) => {
          try {
            const raw = await dbx.downloadText(e.path_lower)
            return raw ? (JSON.parse(raw) as Board) : null
          } catch {
            return null
          }
        }),
    )
  ).filter((b): b is Board => !!b)
  if (!boards.some((b) => b.id === DEFAULT_BOARD_ID)) boards.unshift(defaultBoard())
  return boards.sort((a, b) => (a.id === DEFAULT_BOARD_ID ? -1 : b.id === DEFAULT_BOARD_ID ? 1 : a.name.localeCompare(b.name)))
}

export async function saveBoard(b: Board): Promise<Board> {
  const next = { ...b, updatedAt: new Date().toISOString() }
  await dbx.writeFile(boardPath(b.id), JSON.stringify(next, null, 2))
  return next
}

export async function deleteBoard(id: string): Promise<void> {
  await dbx.deletePath(boardPath(id)).catch((e) => {
    if (!String(e).includes('not_found')) throw e
  })
}

export function copyBoard(b: Board, name: string): Board {
  return {
    ...structuredClone(b),
    id: newId(),
    name,
    categories: b.categories.map((c) => ({ ...c, id: newId(), actions: c.actions.map((a) => ({ ...a, id: newId() })) })),
  }
}

/** Doppelte oder reservierte Tastenkürzel finden. */
export function hotkeyProblems(b: Board): Map<string, string> {
  const problems = new Map<string, string>()
  const seen = new Map<string, string>()
  for (const c of b.categories)
    for (const a of c.actions) {
      if (!a.hotkey) continue
      if (RESERVED_KEYS.has(a.hotkey)) problems.set(a.id, 'Diese Taste steuert den Videoplayer.')
      else if (seen.has(a.hotkey)) {
        problems.set(a.id, `Taste „${formatHotkey(a.hotkey)}“ ist doppelt vergeben.`)
        problems.set(seen.get(a.hotkey)!, `Taste „${formatHotkey(a.hotkey)}“ ist doppelt vergeben.`)
      } else seen.set(a.hotkey, a.id)
    }
  return problems
}
