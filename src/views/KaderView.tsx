import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Icon } from '../components/Icon'
import { loadSquad, newId, saveSquad, type Player, type Squad } from '../lib/store'

const POSITIONS = ['TW', 'IV', 'AV', 'DM', 'ZM', 'OM', 'Flügel', 'ST']

type SaveState = 'idle' | 'saving' | 'saved' | 'error'

export function KaderView() {
  const [squad, setSquad] = useState<Squad | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [saveState, setSaveState] = useState<SaveState>('idle')
  const dirty = useRef(false)

  useEffect(() => {
    loadSquad()
      .then(setSquad)
      .catch((e) => setError(e.message))
  }, [])

  // Automatisch speichern, 800 ms nach der letzten Änderung
  useEffect(() => {
    if (!squad || !dirty.current) return
    setSaveState('saving')
    const t = setTimeout(() => {
      saveSquad(squad)
        .then(() => setSaveState('saved'))
        .catch((e) => {
          setSaveState('error')
          setError(e.message)
        })
    }, 800)
    return () => clearTimeout(t)
  }, [squad])

  function update(fn: (s: Squad) => Squad) {
    dirty.current = true
    setSquad((s) => (s ? fn(s) : s))
  }

  function updatePlayer(id: string, patch: Partial<Player>) {
    update((s) => ({ ...s, players: s.players.map((p) => (p.id === id ? { ...p, ...patch } : p)) }))
  }

  const [newName, setNewName] = useState('')
  const [newNumber, setNewNumber] = useState('')
  const [newPos, setNewPos] = useState('')
  const nameInput = useRef<HTMLInputElement>(null)

  function addPlayer(e: FormEvent) {
    e.preventDefault()
    if (!newName.trim()) return
    const player: Player = {
      id: newId(),
      name: newName.trim(),
      number: newNumber ? Number(newNumber) : undefined,
      position: newPos || undefined,
    }
    update((s) => ({ ...s, players: [...s.players, player] }))
    setNewName('')
    setNewNumber('')
    nameInput.current?.focus()
  }

  const sorted = squad ? [...squad.players].sort((a, b) => (a.number ?? 999) - (b.number ?? 999) || a.name.localeCompare(b.name)) : []

  return (
    <div className="page narrow">
      <header className="page-head">
        <div>
          <h1>Kader</h1>
          <p className="muted">Die Spieler stehen später als Spieler-Tags in jedem Spiel zur Verfügung.</p>
        </div>
        <span className={'save-state ' + saveState} role="status">
          {saveState === 'saving' && 'Speichere …'}
          {saveState === 'saved' && (
            <>
              <Icon name="check" size={14} /> In Dropbox gespeichert
            </>
          )}
          {saveState === 'error' && 'Nicht gespeichert'}
        </span>
      </header>

      {error && <div className="alert err">{error}</div>}
      {!squad && !error && <p className="muted">Lade Kader …</p>}

      {squad && (
        <>
          <section className="panel">
            <label className="field">
              <span>Eigene Mannschaft</span>
              <input
                value={squad.teamName}
                onChange={(e) => update((s) => ({ ...s, teamName: e.target.value }))}
                placeholder="z. B. SV Heimteam – 1. Mannschaft"
              />
            </label>
          </section>

          <section className="panel">
            <h2 className="panel-title">
              Spieler <span className="muted">({squad.players.length})</span>
            </h2>

            <form className="player-row add" onSubmit={addPlayer}>
              <input
                className="num"
                type="number"
                min={1}
                max={99}
                inputMode="numeric"
                placeholder="Nr."
                aria-label="Rückennummer"
                value={newNumber}
                onChange={(e) => setNewNumber(e.target.value)}
              />
              <input ref={nameInput} placeholder="Name des Spielers" aria-label="Name" value={newName} onChange={(e) => setNewName(e.target.value)} />
              <select aria-label="Position" value={newPos} onChange={(e) => setNewPos(e.target.value)}>
                <option value="">Position</option>
                {POSITIONS.map((p) => (
                  <option key={p}>{p}</option>
                ))}
              </select>
              <button className="btn primary" type="submit" disabled={!newName.trim()}>
                <Icon name="plus" size={16} /> Hinzufügen
              </button>
            </form>

            {sorted.length === 0 && <p className="muted pad">Noch keine Spieler. Trage oben den ersten Spieler ein.</p>}
            <ul className="player-list">
              {sorted.map((p) => (
                <li key={p.id} className="player-row">
                  <input
                    className="num"
                    type="number"
                    min={1}
                    max={99}
                    aria-label={`Rückennummer von ${p.name}`}
                    value={p.number ?? ''}
                    onChange={(e) => updatePlayer(p.id, { number: e.target.value ? Number(e.target.value) : undefined })}
                  />
                  <input aria-label="Name" value={p.name} onChange={(e) => updatePlayer(p.id, { name: e.target.value })} />
                  <select aria-label={`Position von ${p.name}`} value={p.position ?? ''} onChange={(e) => updatePlayer(p.id, { position: e.target.value || undefined })}>
                    <option value="">–</option>
                    {POSITIONS.map((pos) => (
                      <option key={pos}>{pos}</option>
                    ))}
                  </select>
                  <button
                    className="icon-btn"
                    aria-label={`${p.name} entfernen`}
                    onClick={() => update((s) => ({ ...s, players: s.players.filter((x) => x.id !== p.id) }))}
                  >
                    <Icon name="trash" size={16} />
                  </button>
                </li>
              ))}
            </ul>
          </section>
        </>
      )}
    </div>
  )
}
