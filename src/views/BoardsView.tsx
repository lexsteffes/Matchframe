import { useEffect, useMemo, useRef, useState } from 'react'
import { Icon } from '../components/Icon'
import { Modal } from '../components/Modal'
import {
  CATEGORY_COLORS,
  copyBoard,
  DEFAULT_BOARD_ID,
  DEFAULT_POST,
  DEFAULT_PRE,
  defaultBoard,
  deleteBoard,
  hotkeyProblems,
  listBoards,
  RESERVED_KEYS,
  saveBoard,
  type Board,
  type BoardAction,
  type BoardCategory,
  hotkeyFromEvent,
  formatHotkey,
} from '../lib/boards'
import { newId } from '../lib/store'

type SaveState = 'idle' | 'saving' | 'saved' | 'error'

export function BoardsView() {
  const [boards, setBoards] = useState<Board[] | null>(null)
  const [currentId, setCurrentId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [saveState, setSaveState] = useState<SaveState>('idle')
  const [dialog, setDialog] = useState<'new' | 'rename' | 'delete' | null>(null)
  const saveTimer = useRef<number | undefined>(undefined)
  const pending = useRef<Board | null>(null)

  useEffect(() => {
    listBoards()
      .then((b) => {
        setBoards(b)
        setCurrentId(b[0]?.id ?? null)
      })
      .catch((e) => setError(e.message))
  }, [])

  // ausstehende Änderung beim Verlassen speichern
  useEffect(
    () => () => {
      if (pending.current) saveBoard(pending.current)
    },
    [],
  )

  const board = boards?.find((b) => b.id === currentId) ?? null
  const problems = useMemo(() => (board ? hotkeyProblems(board) : new Map<string, string>()), [board])

  function update(fn: (b: Board) => Board) {
    if (!board) return
    const next = fn(board)
    setBoards((bs) => bs!.map((b) => (b.id === next.id ? next : b)))
    pending.current = next
    setSaveState('saving')
    clearTimeout(saveTimer.current)
    saveTimer.current = window.setTimeout(() => {
      const toSave = pending.current
      pending.current = null
      if (!toSave) return
      saveBoard(toSave)
        .then(() => setSaveState('saved'))
        .catch((e) => {
          setSaveState('error')
          setError(e.message)
        })
    }, 700)
  }

  const updateCat = (catId: string, fn: (c: BoardCategory) => BoardCategory) =>
    update((b) => ({ ...b, categories: b.categories.map((c) => (c.id === catId ? fn(c) : c)) }))
  const updateAction = (catId: string, actId: string, patch: Partial<BoardAction>) =>
    updateCat(catId, (c) => ({ ...c, actions: c.actions.map((a) => (a.id === actId ? { ...a, ...patch } : a)) }))

  // ---------- Drag & Drop der Aktionen (auch zwischen Kategorien) ----------
  const drag = useRef<{ catId: string; actId: string } | null>(null)
  const [dropTarget, setDropTarget] = useState<string | null>(null)
  function dropOn(catId: string, beforeActId: string | null) {
    const d = drag.current
    drag.current = null
    setDropTarget(null)
    if (!d || d.actId === beforeActId) return
    update((b) => {
      const action = b.categories.find((c) => c.id === d.catId)?.actions.find((a) => a.id === d.actId)
      if (!action) return b
      const cats = b.categories.map((c) => ({ ...c, actions: c.actions.filter((a) => a.id !== d.actId) }))
      return {
        ...b,
        categories: cats.map((c) => {
          if (c.id !== catId) return c
          const idx = beforeActId ? c.actions.findIndex((a) => a.id === beforeActId) : -1
          const actions = [...c.actions]
          actions.splice(idx < 0 ? actions.length : idx, 0, action)
          return { ...c, actions }
        }),
      }
    })
  }

  async function createBoard(name: string, from: 'template' | 'current' | 'empty') {
    const base =
      from === 'empty'
        ? { version: 1 as const, id: newId(), name, categories: [], updatedAt: '' }
        : copyBoard(from === 'current' && board ? board : defaultBoard(), name)
    const saved = await saveBoard(base)
    setBoards((bs) => [...(bs ?? []), saved])
    setCurrentId(saved.id)
  }

  return (
    <div className="page wide">
      <header className="page-head">
        <div>
          <h1>Tagging-Boards</h1>
          <p className="muted">Aktionen per Drag &amp; Drop sortieren, Tastenkürzel anklicken und Taste oder Kombination (z. B. ⇧A, ⌥1) drücken.</p>
        </div>
        <div className="row wrap">
          <span className={'save-state ' + saveState} role="status">
            {saveState === 'saving' && 'Speichere …'}
            {saveState === 'saved' && (
              <>
                <Icon name="check" size={14} /> In Dropbox gespeichert
              </>
            )}
            {saveState === 'error' && 'Nicht gespeichert'}
          </span>
          <button className="btn primary" onClick={() => setDialog('new')}>
            <Icon name="plus" size={16} /> Neues Board
          </button>
        </div>
      </header>

      {error && <div className="alert err">{error}</div>}
      {!boards && !error && <p className="muted">Lade Boards …</p>}

      {boards && (
        <div className="board-tabs" role="tablist" aria-label="Boards">
          {boards.map((b) => (
            <button key={b.id} role="tab" aria-selected={b.id === currentId} className={b.id === currentId ? 'on' : undefined} onClick={() => setCurrentId(b.id)}>
              {b.name}
            </button>
          ))}
        </div>
      )}

      {board && (
        <>
          <div className="row wrap board-meta">
            <button className="btn ghost small" onClick={() => setDialog('rename')}>
              <Icon name="edit" size={14} /> Umbenennen
            </button>
            {board.id !== DEFAULT_BOARD_ID && (
              <button className="btn ghost small" onClick={() => setDialog('delete')}>
                <Icon name="trash" size={14} /> Löschen
              </button>
            )}
            {problems.size > 0 && <span className="warn-text">Bitte doppelte oder reservierte Tastenkürzel korrigieren (rot markiert).</span>}
          </div>

          <div className="board-columns">
            {board.categories.map((c) => (
              <section key={c.id} className="board-col" style={{ ['--c' as string]: c.color }}>
                <div className="col-head">
                  <ColorPicker value={c.color} onChange={(color) => updateCat(c.id, (x) => ({ ...x, color }))} />
                  <input className="col-name" value={c.name} aria-label="Name der Kategorie" onChange={(e) => updateCat(c.id, (x) => ({ ...x, name: e.target.value }))} />
                  <button
                    className="icon-btn"
                    aria-label={`Kategorie ${c.name} löschen`}
                    onClick={() => {
                      if (c.actions.length && !confirm(`Kategorie „${c.name}“ mit ${c.actions.length} Aktionen löschen?\n\nBereits getaggte Szenen bleiben erhalten.`)) return
                      update((b) => ({ ...b, categories: b.categories.filter((x) => x.id !== c.id) }))
                    }}
                  >
                    <Icon name="trash" size={15} />
                  </button>
                </div>
                <ul
                  className={'act-list' + (dropTarget === c.id + ':end' ? ' drop-end' : '')}
                  onDragOver={(e) => {
                    e.preventDefault()
                    if (e.target === e.currentTarget) setDropTarget(c.id + ':end')
                  }}
                  onDrop={(e) => {
                    e.preventDefault()
                    if (e.target === e.currentTarget) dropOn(c.id, null)
                  }}
                >
                  {c.actions.map((a) => (
                    <li
                      key={a.id}
                      className={'act' + (dropTarget === a.id ? ' drop-before' : '')}
                      draggable
                      onDragStart={(e) => {
                        drag.current = { catId: c.id, actId: a.id }
                        e.dataTransfer.effectAllowed = 'move'
                      }}
                      onDragOver={(e) => {
                        e.preventDefault()
                        setDropTarget(a.id)
                      }}
                      onDrop={(e) => {
                        e.preventDefault()
                        e.stopPropagation()
                        dropOn(c.id, a.id)
                      }}
                      onDragEnd={() => setDropTarget(null)}
                    >
                      <span className="grip" aria-hidden="true">
                        ⋮⋮
                      </span>
                      <div className="act-body">
                        <input className="act-name" value={a.name} aria-label="Name der Aktion" onChange={(e) => updateAction(c.id, a.id, { name: e.target.value })} />
                        <div className="act-meta">
                          <HotkeyInput value={a.hotkey} problem={problems.get(a.id)} onChange={(hotkey) => updateAction(c.id, a.id, { hotkey })} />
                          <label className="sec">
                            <span>−</span>
                            <input
                              type="number"
                              min={0}
                              max={60}
                              value={a.pre}
                              aria-label="Vorlauf in Sekunden"
                              onChange={(e) => updateAction(c.id, a.id, { pre: Math.max(0, Number(e.target.value)) })}
                            />
                            <span>s</span>
                          </label>
                          <label className="sec">
                            <span>+</span>
                            <input
                              type="number"
                              min={0}
                              max={60}
                              value={a.post}
                              aria-label="Nachlauf in Sekunden"
                              onChange={(e) => updateAction(c.id, a.id, { post: Math.max(0, Number(e.target.value)) })}
                            />
                            <span>s</span>
                          </label>
                        </div>
                      </div>
                      <button
                        className="icon-btn"
                        aria-label={`Aktion ${a.name} löschen`}
                        onClick={() => updateCat(c.id, (x) => ({ ...x, actions: x.actions.filter((y) => y.id !== a.id) }))}
                      >
                        <Icon name="close" size={15} />
                      </button>
                    </li>
                  ))}
                </ul>
                <button
                  className="btn ghost small add-act"
                  onClick={() =>
                    updateCat(c.id, (x) => ({ ...x, actions: [...x.actions, { id: newId(), name: 'Neue Aktion', pre: DEFAULT_PRE, post: DEFAULT_POST }] }))
                  }
                >
                  <Icon name="plus" size={14} /> Aktion
                </button>
              </section>
            ))}
            <button
              className="board-col add-col"
              onClick={() =>
                update((b) => ({
                  ...b,
                  categories: [
                    ...b.categories,
                    { id: newId(), name: 'Neue Kategorie', color: CATEGORY_COLORS[b.categories.length % CATEGORY_COLORS.length], actions: [] },
                  ],
                }))
              }
            >
              <Icon name="plus" size={20} />
              Kategorie hinzufügen
            </button>
          </div>
        </>
      )}

      {dialog === 'new' && <NewBoardDialog hasCurrent={!!board} onClose={() => setDialog(null)} onCreate={async (n, f) => (await createBoard(n, f), setDialog(null))} />}
      {dialog === 'rename' && board && (
        <NameDialog
          title="Board umbenennen"
          initial={board.name}
          onClose={() => setDialog(null)}
          onSubmit={(name) => {
            update((b) => ({ ...b, name }))
            setDialog(null)
          }}
        />
      )}
      {dialog === 'delete' && board && (
        <Modal title="Board löschen?" onClose={() => setDialog(null)} width={440}>
          <p>
            „{board.name}“ wird gelöscht. Bereits getaggte Szenen in deinen Spielen bleiben erhalten.
          </p>
          <div className="form-actions">
            <button className="btn ghost" onClick={() => setDialog(null)}>
              Abbrechen
            </button>
            <button
              className="btn danger"
              onClick={async () => {
                await deleteBoard(board.id)
                const rest = boards!.filter((b) => b.id !== board.id)
                setBoards(rest)
                setCurrentId(rest[0]?.id ?? null)
                setDialog(null)
              }}
            >
              Löschen
            </button>
          </div>
        </Modal>
      )}
    </div>
  )
}

function HotkeyInput({ value, problem, onChange }: { value?: string; problem?: string; onChange: (k: string | undefined) => void }) {
  const [listening, setListening] = useState(false)
  const btn = useRef<HTMLButtonElement>(null)
  const latest = useRef(onChange)
  useEffect(() => {
    latest.current = onChange
  })

  // Safari fokussiert Buttons beim Anklicken nicht – daher global auf den nächsten Tastendruck hören.
  useEffect(() => {
    if (!listening) return
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault()
      e.stopPropagation()
      if (e.key === 'Escape') return setListening(false)
      if (e.key === 'Backspace' || e.key === 'Delete') {
        latest.current(undefined)
        return setListening(false)
      }
      const k = hotkeyFromEvent(e)
      if (!k) return // z. B. nur Shift gedrückt: auf die eigentliche Taste warten
      if (!RESERVED_KEYS.has(k)) latest.current(k)
      setListening(false)
    }
    const onDown = (e: PointerEvent) => {
      if (!btn.current?.contains(e.target as Node)) setListening(false)
    }
    window.addEventListener('keydown', onKey, true)
    window.addEventListener('pointerdown', onDown, true)
    return () => {
      window.removeEventListener('keydown', onKey, true)
      window.removeEventListener('pointerdown', onDown, true)
    }
  }, [listening])

  return (
    <button
      ref={btn}
      type="button"
      className={'hotkey' + (problem ? ' bad' : '') + (listening ? ' listening' : '')}
      title={problem ?? 'Klicken und Taste oder Kombination (⇧, ⌥, ⌃) drücken · Rückschritt = entfernen · Esc = abbrechen'}
      aria-label={value ? `Tastenkürzel ${formatHotkey(value)}, zum Ändern klicken` : 'Tastenkürzel festlegen'}
      onClick={() => setListening((l) => !l)}
    >
      <Icon name="keyboard" size={13} />
      {listening ? 'Taste …' : value ? formatHotkey(value) : '–'}
    </button>
  )
}

function ColorPicker({ value, onChange }: { value: string; onChange: (c: string) => void }) {
  const [open, setOpen] = useState(false)
  return (
    <div className="color-pick">
      <button className="swatch" style={{ background: value }} aria-label="Farbe wählen" aria-expanded={open} onClick={() => setOpen((o) => !o)} />
      {open && (
        <div className="swatches" role="listbox" aria-label="Farben">
          {CATEGORY_COLORS.map((c) => (
            <button
              key={c}
              role="option"
              aria-selected={c === value}
              className={'swatch' + (c === value ? ' on' : '')}
              style={{ background: c }}
              aria-label={c}
              onClick={() => {
                onChange(c)
                setOpen(false)
              }}
            />
          ))}
        </div>
      )}
    </div>
  )
}

function NameDialog({ title, initial, onClose, onSubmit }: { title: string; initial: string; onClose: () => void; onSubmit: (n: string) => void }) {
  const [name, setName] = useState(initial)
  return (
    <Modal title={title} onClose={onClose} width={440}>
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault()
          if (name.trim()) onSubmit(name.trim())
        }}
      >
        <label className="field">
          <span>Name</span>
          <input value={name} onChange={(e) => setName(e.target.value)} autoFocus required />
        </label>
        <div className="form-actions">
          <button type="button" className="btn ghost" onClick={onClose}>
            Abbrechen
          </button>
          <button type="submit" className="btn primary">
            Speichern
          </button>
        </div>
      </form>
    </Modal>
  )
}

function NewBoardDialog({
  hasCurrent,
  onClose,
  onCreate,
}: {
  hasCurrent: boolean
  onClose: () => void
  onCreate: (name: string, from: 'template' | 'current' | 'empty') => Promise<void>
}) {
  const [name, setName] = useState('')
  const [from, setFrom] = useState<'template' | 'current' | 'empty'>('template')
  const [busy, setBusy] = useState(false)
  return (
    <Modal title="Neues Board" onClose={onClose} width={480}>
      <form
        className="form"
        onSubmit={async (e) => {
          e.preventDefault()
          setBusy(true)
          await onCreate(name.trim(), from)
        }}
      >
        <label className="field">
          <span>Name</span>
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="z. B. Gegneranalyse" autoFocus required />
        </label>
        <fieldset className="field radios">
          <legend>Starten mit</legend>
          <label>
            <input type="radio" checked={from === 'template'} onChange={() => setFrom('template')} /> Vorlage „Fußball Standard“
          </label>
          {hasCurrent && (
            <label>
              <input type="radio" checked={from === 'current'} onChange={() => setFrom('current')} /> Kopie des aktuellen Boards
            </label>
          )}
          <label>
            <input type="radio" checked={from === 'empty'} onChange={() => setFrom('empty')} /> Leeres Board
          </label>
        </fieldset>
        <div className="form-actions">
          <button type="button" className="btn ghost" onClick={onClose}>
            Abbrechen
          </button>
          <button type="submit" className="btn primary" disabled={!name.trim() || busy}>
            Erstellen
          </button>
        </div>
      </form>
    </Modal>
  )
}
