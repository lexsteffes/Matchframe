import { useEffect, useRef, useState } from 'react'
import type { Board, BoardAction, BoardCategory } from '../lib/boards'
import { formatHotkey, hotkeyFromEvent } from '../lib/boards'
import { fmtTime } from '../lib/format'
import type { Player, Tag } from '../lib/store'
import { Icon } from './Icon'

interface Props {
  boards: Board[]
  board: Board | null
  onBoardChange: (id: string) => void
  players: Player[]
  tags: Tag[]
  /** Szene, der gerade Spieler zugeordnet werden */
  activeTag: Tag | null
  onTag: (action: BoardAction, category: BoardCategory) => void
  onTogglePlayer: (playerId: string) => void
  onSelectTag: (t: Tag) => void
  onDeleteTag: (id: string) => void
  onCloseAssign: () => void
}

export function TaggingPanel(p: Props) {
  const [flash, setFlash] = useState<string | null>(null)
  const flashTimer = useRef<number>(0)
  const latest = useRef(p)
  latest.current = p

  function trigger(a: BoardAction, c: BoardCategory) {
    latest.current.onTag(a, c)
    setFlash(a.id)
    clearTimeout(flashTimer.current)
    flashTimer.current = window.setTimeout(() => setFlash(null), 450)
  }

  // Tastenkürzel der Aktionen
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement
      if (t.closest('input, textarea, select, [contenteditable="true"], dialog')) return
      const { board, activeTag, onCloseAssign } = latest.current
      if (e.key === 'Escape' && activeTag) {
        onCloseAssign()
        return
      }
      if (!board) return
      const key = hotkeyFromEvent(e)
      if (!key) return
      for (const c of board.categories)
        for (const a of c.actions)
          if (a.hotkey === key) {
            e.preventDefault()
            trigger(a, c)
            return
          }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const sortedTags = [...p.tags].sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  const playerName = (id: string) => p.players.find((x) => x.id === id)?.name ?? '?'

  return (
    <>
      <section className="side-card">
        <div className="side-head">
          <h2>Tagging-Board</h2>
          <a href="#/boards" className="small">
            Bearbeiten
          </a>
        </div>
        {p.boards.length > 1 && (
          <select className="board-select" value={p.board?.id ?? ''} onChange={(e) => p.onBoardChange(e.target.value)} aria-label="Tagging-Board wählen">
            {p.boards.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
        )}
        {!p.board && <p className="muted">Lade Board …</p>}
        {p.board?.categories.map((c) => (
          <div key={c.id} className="tag-group">
            <div className="tag-group-title">
              <span className="sw" style={{ background: c.color }} />
              {c.name}
            </div>
            <div className="tag-grid">
              {c.actions.map((a) => (
                <button
                  key={a.id}
                  className={'tag-btn' + (flash === a.id ? ' flash' : '')}
                  style={{ ['--c' as string]: c.color }}
                  onClick={() => trigger(a, c)}
                  title={`${a.name}: −${a.pre} s / +${a.post} s`}
                >
                  <span className="tag-name">{a.name}</span>
                  {a.hotkey && <kbd>{formatHotkey(a.hotkey)}</kbd>}
                </button>
              ))}
            </div>
          </div>
        ))}
      </section>

      <section className={'side-card assign-card' + (p.activeTag ? ' assigning' : '')}>
        <div className="side-head">
          <h2>
            {p.activeTag ? (
              <>
                Spieler für <span style={{ color: p.activeTag.color }}>{p.activeTag.name}</span>
              </>
            ) : (
              'Spieler'
            )}
          </h2>
          {p.activeTag && (
            <button className="btn ghost small" onClick={p.onCloseAssign}>
              Fertig
            </button>
          )}
        </div>
        {p.players.length === 0 ? (
          <p className="muted">
            Noch kein Kader angelegt. <a href="#/kader">Spieler eintragen</a>
          </p>
        ) : (
          <>
            {!p.activeTag && <p className="muted">Nach einem Tag hier Spieler antippen, oder eine Szene unten anklicken.</p>}
            <div className="player-chips">
              {p.players.map((pl) => {
                const on = !!p.activeTag?.players.includes(pl.id)
                return (
                  <button
                    key={pl.id}
                    className={'pchip' + (on ? ' on' : '')}
                    disabled={!p.activeTag}
                    aria-pressed={on}
                    onClick={() => p.onTogglePlayer(pl.id)}
                  >
                    {pl.number !== undefined && <span className="pnum">{pl.number}</span>}
                    {pl.name}
                  </button>
                )
              })}
            </div>
          </>
        )}
      </section>

      <section className="side-card scenes-card">
        <div className="side-head">
          <h2>
            Szenen <span className="muted">({p.tags.length})</span>
          </h2>
        </div>
        {sortedTags.length === 0 && <p className="muted">Noch keine Szenen. Klicke während des Videos auf eine Aktion oder drücke ihr Tastenkürzel.</p>}
        <ul className="scene-list">
          {sortedTags.map((t) => (
            <li key={t.id} className={t.id === p.activeTag?.id ? 'sel' : undefined}>
              <button className="scene" onClick={() => p.onSelectTag(t)}>
                <span className="sw" style={{ background: t.color }} />
                <span className="scene-main">
                  <span className="scene-name">{t.name}</span>
                  {t.players.length > 0 && <span className="muted small ellipsis">{t.players.map(playerName).join(', ')}</span>}
                </span>
                <span className="scene-time">{fmtTime(t.time)}</span>
              </button>
              <button className="icon-btn" aria-label={`Szene ${t.name} bei ${fmtTime(t.time)} löschen`} onClick={() => p.onDeleteTag(t.id)}>
                <Icon name="trash" size={15} />
              </button>
            </li>
          ))}
        </ul>
      </section>
    </>
  )
}
