import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Icon } from '../components/Icon'
import { Modal } from '../components/Modal'
import { VideoPlayer, type PlayerApi } from '../components/VideoPlayer'
import { fmtDate, fmtTime } from '../lib/format'
import { deletePlaylist, listPlaylists, newPlaylist, savePlaylist, type Playlist, type PlaylistItem } from '../lib/playlists'
import { listProjects, loadSquad, newId, type Player, type Project, type Tag } from '../lib/store'
import { forgetVideo, resolveVideo, type VideoSource } from '../lib/videoSource'

/** Eine abspielbare Szene: getaggte Szene eines Spiels, ggf. aus einer Playlist. */
interface Clip {
  key: string
  project: Project
  tag: Tag
  start: number
  end: number
  itemId?: string
}

const sceneKey = (projectId: string, tagId: string) => `${projectId}/${tagId}`
const actionKey = (t: Pick<Tag, 'category' | 'name'>) => `${t.category}|${t.name}`
const matchName = (p: Project) => `${p.home} – ${p.away}`

const FILTER_KEY = 'mf.sceneFilters'
interface Filters {
  games: string[]
  actions: string[]
  players: string[]
}

export function ScenesView({ projectId }: { projectId?: string }) {
  const [projects, setProjects] = useState<Project[] | null>(null)
  const [players, setPlayers] = useState<Player[]>([])
  const [playlists, setPlaylists] = useState<Playlist[]>([])
  const [error, setError] = useState<string | null>(null)

  const [filters, setFilters] = useState<Filters>(() => {
    let saved: Filters = { games: [], actions: [], players: [] }
    try {
      saved = { ...saved, ...JSON.parse(sessionStorage.getItem(FILTER_KEY) || '{}') }
    } catch {
      /* ignorieren */
    }
    return projectId ? { ...saved, games: [projectId] } : saved
  })
  useEffect(() => sessionStorage.setItem(FILTER_KEY, JSON.stringify(filters)), [filters])

  const [tab, setTab] = useState<'szenen' | 'playlists'>('szenen')
  const [openListId, setOpenListId] = useState<string | null>(null)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [notice, setNotice] = useState<string | null>(null)
  const [askName, setAskName] = useState<null | { forSelection: boolean }>(null)

  useEffect(() => {
    Promise.all([listProjects(), loadSquad(), listPlaylists()])
      .then(([p, s, l]) => {
        setProjects(p)
        setPlayers(s.players)
        setPlaylists(l)
      })
      .catch((e) => setError((e as Error).message))
  }, [])

  // ---------- Szenen & Filter ----------
  const allClips = useMemo<Clip[]>(() => {
    if (!projects) return []
    const out: Clip[] = []
    for (const p of projects)
      for (const t of [...(p.tags ?? [])].sort((a, b) => a.start - b.start))
        out.push({ key: sceneKey(p.id, t.id), project: p, tag: t, start: t.start, end: t.end })
    return out
  }, [projects])

  const clipByKey = useMemo(() => new Map(allClips.map((c) => [c.key, c])), [allClips])

  const filtered = useMemo(
    () =>
      allClips.filter(
        (c) =>
          (filters.games.length === 0 || filters.games.includes(c.project.id)) &&
          (filters.actions.length === 0 || filters.actions.includes(actionKey(c.tag))) &&
          (filters.players.length === 0 || c.tag.players.some((id) => filters.players.includes(id))),
      ),
    [allClips, filters],
  )

  const actionGroups = useMemo(() => {
    const groups = new Map<string, { category: string; color: string; actions: Map<string, { name: string; color: string; count: number }> }>()
    for (const c of allClips) {
      const g = groups.get(c.tag.category) ?? { category: c.tag.category, color: c.tag.color, actions: new Map() }
      const k = actionKey(c.tag)
      const a = g.actions.get(k) ?? { name: c.tag.name, color: c.tag.color, count: 0 }
      a.count++
      g.actions.set(k, a)
      groups.set(c.tag.category, g)
    }
    return [...groups.values()]
  }, [allClips])

  const playerCounts = useMemo(() => {
    const m = new Map<string, number>()
    for (const c of allClips) for (const id of c.tag.players) m.set(id, (m.get(id) ?? 0) + 1)
    return m
  }, [allClips])

  const playerName = useCallback((id: string) => players.find((p) => p.id === id)?.name ?? '?', [players])

  const toggleIn = (key: keyof Filters, value: string) =>
    setFilters((f) => ({ ...f, [key]: f[key].includes(value) ? f[key].filter((x) => x !== value) : [...f[key], value] }))
  const activeFilterCount = filters.games.length + filters.actions.length + filters.players.length

  // ---------- Wiedergabe ----------
  const [queue, setQueue] = useState<Clip[]>([])
  const [qi, setQi] = useState<number | null>(null)
  const [autoNext, setAutoNext] = useState(true)
  const [src, setSrc] = useState<(VideoSource & { projectId: string }) | null>(null)
  const [videoError, setVideoError] = useState<string | null>(null)
  const apiRef = useRef<PlayerApi | null>(null)
  const pendingStart = useRef<number | null>(null)
  const current = qi !== null ? queue[qi] : null

  const playQueue = useCallback((clips: Clip[], index: number) => {
    setQueue(clips)
    setQi(index)
  }, [])

  // Szene laden: gleiches Spiel → nur springen, anderes Spiel → Video wechseln
  const loadToken = useRef(0)
  useEffect(() => {
    if (!current) return
    const token = ++loadToken.current
    setVideoError(null)
    if (src?.projectId === current.project.id && apiRef.current && apiRef.current.getDuration() > 0) {
      apiRef.current.seek(current.start)
      apiRef.current.play()
      return
    }
    pendingStart.current = current.start
    resolveVideo(current.project)
      .then((s) => token === loadToken.current && setSrc({ ...s, projectId: current.project.id }))
      .catch((e) => token === loadToken.current && setVideoError((e as Error).message))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current?.key, current?.itemId, qi])

  const onDuration = useCallback(() => {
    const api = apiRef.current
    if (api && pendingStart.current !== null) {
      api.seek(pendingStart.current)
      pendingStart.current = null
      api.play()
    }
  }, [])

  // Am Szenenende: nächste Szene oder anhalten
  const latest = useRef({ current, qi, queue, autoNext })
  useEffect(() => {
    latest.current = { current, qi, queue, autoNext }
  })
  useEffect(() => {
    let raf = 0
    const tick = () => {
      const { current: c, qi: i, queue: q, autoNext: auto } = latest.current
      const api = apiRef.current
      if (c && i !== null && api && !api.isPaused() && pendingStart.current === null && api.getTime() >= c.end - 0.04) {
        if (auto && i + 1 < q.length) setQi(i + 1)
        else {
          api.pause()
          api.seek(c.end)
        }
      }
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [])

  const step = (d: 1 | -1) => setQi((i) => (i === null ? i : Math.max(0, Math.min(queue.length - 1, i + d))))
  const replay = () => {
    if (!current || !apiRef.current) return
    apiRef.current.seek(current.start)
    apiRef.current.play()
  }

  // ---------- Auswahl & Playlists ----------
  const toggleSelected = (key: string) =>
    setSelected((s) => {
      const n = new Set(s)
      if (n.has(key)) n.delete(key)
      else n.add(key)
      return n
    })
  const allFilteredSelected = filtered.length > 0 && filtered.every((c) => selected.has(c.key))
  const toggleAll = () =>
    setSelected((s) => {
      const n = new Set(s)
      if (allFilteredSelected) filtered.forEach((c) => n.delete(c.key))
      else filtered.forEach((c) => n.add(c.key))
      return n
    })

  const saveTimers = useRef(new Map<string, number>())
  const persist = useCallback((pl: Playlist, immediate = false) => {
    clearTimeout(saveTimers.current.get(pl.id))
    saveTimers.current.set(
      pl.id,
      window.setTimeout(
        () => {
          saveTimers.current.delete(pl.id)
          savePlaylist(pl).catch(() => setNotice('Playlist konnte nicht gespeichert werden.'))
        },
        immediate ? 0 : 700,
      ),
    )
  }, [])
  const updatePlaylist = useCallback(
    (id: string, fn: (p: Playlist) => Playlist, immediate = false) => {
      setPlaylists((ls) =>
        ls.map((p) => {
          if (p.id !== id) return p
          const next = { ...fn(p), updatedAt: new Date().toISOString() }
          persist(next, immediate)
          return next
        }),
      )
    },
    [persist],
  )

  const addSelectionTo = (pl: Playlist) => {
    const keys = filtered.filter((c) => selected.has(c.key)).map((c) => c.key)
    // Auch ausgewählte Szenen, die gerade ausgefiltert sind
    for (const k of selected) if (!keys.includes(k)) keys.push(k)
    const have = new Set(pl.items.map((i) => sceneKey(i.projectId, i.tagId)))
    const add: PlaylistItem[] = keys
      .filter((k) => !have.has(k))
      .map((k) => {
        const c = clipByKey.get(k)!
        return { id: newId(), projectId: c.project.id, tagId: c.tag.id }
      })
    updatePlaylist(pl.id, (p) => ({ ...p, items: [...p.items, ...add] }), true)
    const skipped = keys.length - add.length
    setNotice(
      `${add.length} ${add.length === 1 ? 'Szene' : 'Szenen'} zu „${pl.name}“ hinzugefügt` +
        (skipped ? ` (${skipped} war${skipped === 1 ? '' : 'en'} schon drin)` : '') +
        '.',
    )
    setSelected(new Set())
  }

  const createPlaylist = (name: string, forSelection: boolean) => {
    const pl = newPlaylist(name)
    setPlaylists((ls) => [pl, ...ls])
    persist(pl, true)
    if (forSelection) setTimeout(() => addSelectionTo(pl))
    else {
      setTab('playlists')
      setOpenListId(pl.id)
    }
  }

  useEffect(() => {
    if (!notice) return
    const t = setTimeout(() => setNotice(null), 4000)
    return () => clearTimeout(t)
  }, [notice])

  // ausstehende Playlist-Speicherungen beim Verlassen sofort ausführen
  const playlistsRef = useRef(playlists)
  useEffect(() => {
    playlistsRef.current = playlists
  })
  useEffect(() => {
    const timers = saveTimers.current
    return () => {
      for (const [id, t] of timers) {
        clearTimeout(t)
        const pl = playlistsRef.current.find((p) => p.id === id)
        if (pl) savePlaylist(pl).catch(() => {})
      }
    }
  }, [])

  const openList = playlists.find((p) => p.id === openListId) ?? null
  const listClips = useCallback(
    (pl: Playlist): (Clip | null)[] =>
      pl.items.map((it) => {
        const c = clipByKey.get(sceneKey(it.projectId, it.tagId))
        return c ? { ...c, start: it.start ?? c.start, end: it.end ?? c.end, itemId: it.id } : null
      }),
    [clipByKey],
  )

  // ---------- Darstellung ----------
  if (error) return <div className="page"><p className="err-text">{error}</p></div>
  if (!projects) return <div className="page"><p className="muted">Lade Szenen …</p></div>

  const gameProjects = projects.filter((p) => (p.tags?.length ?? 0) > 0)
  const singleGame = filters.games.length === 1 ? projects.find((p) => p.id === filters.games[0]) : null

  // gefilterte Szenen nach Spiel gruppieren
  const groups: { project: Project; clips: Clip[] }[] = []
  for (const c of filtered) {
    const last = groups[groups.length - 1]
    if (last?.project.id === c.project.id) last.clips.push(c)
    else groups.push({ project: c.project, clips: [c] })
  }

  return (
    <div className="scenes">
      <header className="scenes-head">
        <div className="scenes-title">
          <h1>Szenen</h1>
          <p className="muted">
            {singleGame ? `${matchName(singleGame)} · ${fmtDate(singleGame.date)}` : filters.games.length > 1 ? `${filters.games.length} Spiele` : 'Alle Spiele'} ·{' '}
            {filtered.length} von {allClips.length} Szenen
          </p>
        </div>
        <div className="filter-bar">
          <FilterMenu label="Spiele" count={filters.games.length}>
            {gameProjects.length === 0 && <p className="muted small pad">Noch keine Spiele mit Szenen.</p>}
            {gameProjects.map((p) => (
              <label key={p.id} className="fopt">
                <input type="checkbox" checked={filters.games.includes(p.id)} onChange={() => toggleIn('games', p.id)} />
                <span className="grow ellipsis">
                  {matchName(p)} <span className="muted small">{fmtDate(p.date)}</span>
                </span>
                <span className="muted small">{p.tags?.length}</span>
              </label>
            ))}
          </FilterMenu>
          <FilterMenu label="Aktionen" count={filters.actions.length} wide>
            {actionGroups.length === 0 && <p className="muted small pad">Noch keine Szenen getaggt.</p>}
            {actionGroups.map((g) => {
              const keys = [...g.actions.keys()]
              const all = keys.every((k) => filters.actions.includes(k))
              return (
                <div key={g.category} className="fgroup">
                  <label className="fopt fgroup-head">
                    <input
                      type="checkbox"
                      checked={all}
                      onChange={() =>
                        setFilters((f) => ({
                          ...f,
                          actions: all ? f.actions.filter((k) => !keys.includes(k)) : [...new Set([...f.actions, ...keys])],
                        }))
                      }
                    />
                    <span className="sw" style={{ background: g.color }} />
                    <span className="grow">{g.category}</span>
                  </label>
                  {[...g.actions.entries()].map(([k, a]) => (
                    <label key={k} className="fopt indent">
                      <input type="checkbox" checked={filters.actions.includes(k)} onChange={() => toggleIn('actions', k)} />
                      <span className="grow ellipsis">{a.name}</span>
                      <span className="muted small">{a.count}</span>
                    </label>
                  ))}
                </div>
              )
            })}
          </FilterMenu>
          <FilterMenu label="Spieler" count={filters.players.length}>
            {players.length === 0 && <p className="muted small pad">Noch kein Kader angelegt.</p>}
            {players.map((pl) => (
              <label key={pl.id} className="fopt">
                <input type="checkbox" checked={filters.players.includes(pl.id)} onChange={() => toggleIn('players', pl.id)} />
                {pl.number !== undefined && <span className="pnum">{pl.number}</span>}
                <span className="grow ellipsis">{pl.name}</span>
                <span className="muted small">{playerCounts.get(pl.id) ?? 0}</span>
              </label>
            ))}
          </FilterMenu>
          {activeFilterCount > 0 && (
            <button className="link small" onClick={() => setFilters({ games: [], actions: [], players: [] })}>
              Filter zurücksetzen
            </button>
          )}
        </div>
      </header>

      <div className="scenes-body">
        <section className="scenes-video" aria-label="Video">
          <div className="now-bar">
            {current ? (
              <>
                <span className="sw" style={{ background: current.tag.color }} />
                <div className="grow ellipsis">
                  <strong>{current.tag.name}</strong>
                  <span className="muted">
                    {' '}
                    · {matchName(current.project)} · {fmtTime(current.start)}–{fmtTime(current.end)}
                    {current.tag.players.length > 0 && ` · ${current.tag.players.map(playerName).join(', ')}`}
                  </span>
                </div>
                <span className="muted small nowrap">
                  {qi! + 1} / {queue.length}
                </span>
                <button className="icon-btn" onClick={() => step(-1)} disabled={qi === 0} aria-label="Vorherige Szene" title="Vorherige Szene">
                  <Icon name="stepBack" size={18} />
                </button>
                <button className="icon-btn" onClick={replay} aria-label="Szene wiederholen" title="Szene wiederholen">
                  <Icon name="refresh" size={18} />
                </button>
                <button className="icon-btn" onClick={() => step(1)} disabled={qi === queue.length - 1} aria-label="Nächste Szene" title="Nächste Szene">
                  <Icon name="stepFwd" size={18} />
                </button>
                <label className="auto-next" title="Nach dem Ende einer Szene automatisch die nächste abspielen">
                  <input type="checkbox" checked={autoNext} onChange={(e) => setAutoNext(e.target.checked)} /> Weiter
                </label>
              </>
            ) : (
              <span className="muted">Klicke rechts auf eine Szene – danach laufen alle weiteren automatisch nacheinander.</span>
            )}
          </div>
          {videoError && (
            <div className="video-empty">
              <p className="err-text">{videoError}</p>
            </div>
          )}
          {!videoError && src && (
            <VideoPlayer
              key={`${src.projectId}|${src.url}`}
              src={src.url}
              remote={src.remote}
              apiRef={apiRef}
              onDuration={onDuration}
              below={current && <SceneBar clip={current} apiRef={apiRef} />}
              onSourceError={() => {
                if (current) forgetVideo(current.project)
                setVideoError('Das Video kann nicht abgespielt werden. Bitte Szene erneut anklicken.')
                setSrc(null)
              }}
            />
          )}
          {!videoError && !src && (
            <div className="video-empty muted">
              <Icon name="scenes" size={32} />
              {current ? 'Lade Video …' : 'Noch keine Szene ausgewählt.'}
            </div>
          )}
        </section>

        <aside className="scenes-side">
          <div className="tabs" role="tablist">
            <button role="tab" aria-selected={tab === 'szenen'} className={tab === 'szenen' ? 'on' : ''} onClick={() => setTab('szenen')}>
              Szenen <span className="muted">{filtered.length}</span>
            </button>
            <button role="tab" aria-selected={tab === 'playlists'} className={tab === 'playlists' ? 'on' : ''} onClick={() => setTab('playlists')}>
              Playlists <span className="muted">{playlists.length}</span>
            </button>
          </div>

          {tab === 'szenen' && (
            <>
              <div className="list-tools">
                <label className="fopt compact">
                  <input type="checkbox" checked={allFilteredSelected} onChange={toggleAll} disabled={filtered.length === 0} /> Alle auswählen
                </label>
                <button className="btn primary small push" disabled={filtered.length === 0} onClick={() => playQueue(filtered, 0)}>
                  <Icon name="play" size={14} /> Alle abspielen
                </button>
              </div>
              <div className="scene-scroll">
                {allClips.length === 0 && (
                  <p className="muted pad">Noch keine Szenen. Öffne ein Spiel unter „Projekte“ und tagge im Tagging-Modus.</p>
                )}
                {allClips.length > 0 && filtered.length === 0 && <p className="muted pad">Keine Szene passt zu den Filtern.</p>}
                {groups.map((g) => (
                  <div key={g.project.id} className="scene-group">
                    <div className="scene-group-head">
                      <span className="ellipsis">{matchName(g.project)}</span>
                      <span className="muted small">{fmtDate(g.project.date)}</span>
                    </div>
                    <ul className="lib-list">
                      {g.clips.map((c) => (
                        <li key={c.key} className={(current?.key === c.key && !current.itemId ? 'playing ' : '') + (selected.has(c.key) ? 'checked' : '')}>
                          <input type="checkbox" checked={selected.has(c.key)} onChange={() => toggleSelected(c.key)} aria-label={`${c.tag.name} auswählen`} />
                          <button className="lib-scene" onClick={() => playQueue(filtered, filtered.indexOf(c))}>
                            <span className="sw" style={{ background: c.tag.color }} />
                            <span className="scene-main">
                              <span className="scene-name">{c.tag.name}</span>
                              {c.tag.players.length > 0 && <span className="muted small ellipsis">{c.tag.players.map(playerName).join(', ')}</span>}
                            </span>
                            <span className="scene-time">
                              {fmtTime(c.start)}
                              <span className="muted small"> · {Math.round(c.end - c.start)} s</span>
                            </span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
              {selected.size > 0 && (
                <AddBar
                  count={selected.size}
                  playlists={playlists}
                  onAdd={addSelectionTo}
                  onNew={() => setAskName({ forSelection: true })}
                  onClear={() => setSelected(new Set())}
                />
              )}
            </>
          )}

          {tab === 'playlists' && !openList && (
            <div className="scene-scroll">
              <div className="list-tools">
                <button className="btn ghost small" onClick={() => setAskName({ forSelection: false })}>
                  <Icon name="plus" size={14} /> Neue Playlist
                </button>
              </div>
              {playlists.length === 0 && (
                <p className="muted pad">
                  Noch keine Playlists. Wähle unter „Szenen“ Szenen per Häkchen aus und lege sie in eine Playlist – z. B. „Spielaufbau gegen FC Gast“.
                </p>
              )}
              <ul className="pl-list">
                {playlists.map((pl) => {
                  const clips = listClips(pl).filter((c): c is Clip => !!c)
                  const dur = clips.reduce((s, c) => s + (c.end - c.start), 0)
                  return (
                    <li key={pl.id}>
                      <button className="pl-row" onClick={() => setOpenListId(pl.id)}>
                        <span className="pl-icon">
                          <Icon name="scenes" size={18} />
                        </span>
                        <span className="scene-main">
                          <span className="scene-name">{pl.name}</span>
                          <span className="muted small">
                            {pl.items.length} {pl.items.length === 1 ? 'Szene' : 'Szenen'} · {fmtTime(dur)}
                          </span>
                        </span>
                        <Icon name="back" size={16} className="flip" />
                      </button>
                    </li>
                  )
                })}
              </ul>
            </div>
          )}

          {tab === 'playlists' && openList && (
            <PlaylistDetail
              playlist={openList}
              clips={listClips(openList)}
              current={current}
              playerName={playerName}
              onBack={() => setOpenListId(null)}
              onRename={(name) => updatePlaylist(openList.id, (p) => ({ ...p, name }))}
              onItems={(items) => updatePlaylist(openList.id, (p) => ({ ...p, items }), true)}
              onPlay={(index) => {
                const clips = listClips(openList)
                const playable = clips.filter((c): c is Clip => !!c)
                const target = clips[index]
                playQueue(playable, target ? playable.indexOf(target) : 0)
              }}
              onDelete={() => {
                deletePlaylist(openList.id).catch(() => setNotice('Playlist konnte nicht gelöscht werden.'))
                clearTimeout(saveTimers.current.get(openList.id))
                saveTimers.current.delete(openList.id)
                setPlaylists((ls) => ls.filter((p) => p.id !== openList.id))
                setOpenListId(null)
              }}
            />
          )}
        </aside>
      </div>

      {notice && (
        <div className="toast" role="status">
          <Icon name="check" size={16} /> {notice}
        </div>
      )}

      {askName && (
        <NameDialog
          title="Neue Playlist"
          onClose={() => setAskName(null)}
          onSave={(name) => {
            const forSel = askName.forSelection
            setAskName(null)
            createPlaylist(name, forSel)
          }}
        />
      )}
    </div>
  )
}

/** Fortschritt innerhalb der aktuellen Szene (unter der Steuerleiste). */
function SceneBar({ clip, apiRef }: { clip: Clip; apiRef: React.RefObject<PlayerApi | null> }) {
  const fill = useRef<HTMLDivElement>(null)
  const label = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    let raf = 0
    const tick = () => {
      const t = apiRef.current?.getTime() ?? 0
      const f = Math.max(0, Math.min(1, (t - clip.start) / Math.max(0.1, clip.end - clip.start)))
      if (fill.current) fill.current.style.width = `${f * 100}%`
      if (label.current) label.current.textContent = `${fmtTime(Math.max(0, t - clip.start))} / ${fmtTime(clip.end - clip.start)}`
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [clip, apiRef])
  return (
    <div
      className="scene-bar"
      onClick={(e) => {
        const r = e.currentTarget.querySelector('.scene-bar-track')!.getBoundingClientRect()
        const f = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width))
        apiRef.current?.seek(clip.start + f * (clip.end - clip.start))
      }}
    >
      <span className="small muted">Szene</span>
      <div className="scene-bar-track">
        <div ref={fill} style={{ background: clip.tag.color }} />
      </div>
      <span ref={label} className="small muted nowrap" />
    </div>
  )
}

function FilterMenu({ label, count, wide, children }: { label: string; count: number; wide?: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const onDown = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && setOpen(false)
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    window.addEventListener('pointerdown', onDown)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('pointerdown', onDown)
      window.removeEventListener('keydown', onKey)
    }
  }, [open])
  return (
    <div className="fmenu" ref={ref}>
      <button className={'fbtn' + (count ? ' active' : '')} aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        {label}
        {count > 0 && <span className="fcount">{count}</span>}
        <Icon name="back" size={14} className="down" />
      </button>
      {open && <div className={'fpop' + (wide ? ' wide' : '')}>{children}</div>}
    </div>
  )
}

function AddBar({
  count,
  playlists,
  onAdd,
  onNew,
  onClear,
}: {
  count: number
  playlists: Playlist[]
  onAdd: (p: Playlist) => void
  onNew: () => void
  onClear: () => void
}) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const onDown = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && setOpen(false)
    window.addEventListener('pointerdown', onDown)
    return () => window.removeEventListener('pointerdown', onDown)
  }, [open])
  return (
    <div className="add-bar" ref={ref}>
      <span>
        <strong>{count}</strong> ausgewählt
      </span>
      <button className="link small" onClick={onClear}>
        Aufheben
      </button>
      <button className="btn primary small push" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
        <Icon name="plus" size={14} /> Zur Playlist
      </button>
      {open && (
        <div className="fpop up">
          <button className="fopt btnopt" onClick={() => (setOpen(false), onNew())}>
            <Icon name="plus" size={14} /> Neue Playlist …
          </button>
          {playlists.map((p) => (
            <button key={p.id} className="fopt btnopt" onClick={() => (setOpen(false), onAdd(p))}>
              <span className="grow ellipsis">{p.name}</span>
              <span className="muted small">{p.items.length}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

function PlaylistDetail({
  playlist,
  clips,
  current,
  playerName,
  onBack,
  onRename,
  onItems,
  onPlay,
  onDelete,
}: {
  playlist: Playlist
  clips: (Clip | null)[]
  current: Clip | null
  playerName: (id: string) => string
  onBack: () => void
  onRename: (name: string) => void
  onItems: (items: PlaylistItem[]) => void
  onPlay: (index: number) => void
  onDelete: () => void
}) {
  const [drag, setDrag] = useState<number | null>(null)
  const [over, setOver] = useState<number | null>(null)
  const [confirm, setConfirm] = useState(false)
  const dur = clips.reduce((s, c) => s + (c ? c.end - c.start : 0), 0)

  const move = (from: number, to: number) => {
    const items = [...playlist.items]
    const [it] = items.splice(from, 1)
    items.splice(to > from ? to - 1 : to, 0, it)
    onItems(items)
  }

  return (
    <div className="pl-detail">
      <div className="pl-detail-head">
        <button className="icon-btn" onClick={onBack} aria-label="Zurück zu allen Playlists">
          <Icon name="back" />
        </button>
        <input className="pl-name" value={playlist.name} onChange={(e) => onRename(e.target.value)} aria-label="Name der Playlist" />
      </div>
      <div className="list-tools">
        <span className="muted small">
          {playlist.items.length} {playlist.items.length === 1 ? 'Szene' : 'Szenen'} · {fmtTime(dur)}
        </span>
        <button className="icon-btn push" onClick={() => setConfirm(true)} aria-label="Playlist löschen" title="Playlist löschen">
          <Icon name="trash" size={16} />
        </button>
        <button className="btn primary small" disabled={!clips.some(Boolean)} onClick={() => onPlay(0)}>
          <Icon name="play" size={14} /> Abspielen
        </button>
      </div>
      <div className="scene-scroll">
        {playlist.items.length === 0 && <p className="muted pad">Leer. Wähle unter „Szenen“ Szenen aus und füge sie hier hinzu.</p>}
        <ol
          className={'lib-list numbered' + (over === playlist.items.length ? ' drop-end' : '')}
          onDragOver={(e) => {
            if (drag === null) return
            e.preventDefault()
            if (e.target === e.currentTarget) setOver(playlist.items.length)
          }}
          onDrop={(e) => {
            e.preventDefault()
            if (drag !== null && over !== null && over !== drag && over !== drag + 1) move(drag, over)
            setDrag(null)
            setOver(null)
          }}
        >
          {playlist.items.map((it, i) => {
            const c = clips[i]
            return (
              <li
                key={it.id}
                draggable
                className={(current?.itemId === it.id ? 'playing ' : '') + (over === i && drag !== null ? 'drop-before ' : '') + (c ? '' : 'missing')}
                onDragStart={(e) => {
                  e.dataTransfer.effectAllowed = 'move'
                  e.dataTransfer.setData('text/plain', it.id)
                  setDrag(i)
                }}
                onDragEnd={() => {
                  setDrag(null)
                  setOver(null)
                }}
                onDragOver={(e) => {
                  if (drag === null) return
                  e.preventDefault()
                  e.stopPropagation()
                  const r = e.currentTarget.getBoundingClientRect()
                  setOver(e.clientY > r.top + r.height / 2 ? i + 1 : i)
                }}
              >
                <span className="grip" aria-hidden>
                  ⋮⋮
                </span>
                <span className="num">{i + 1}</span>
                {c ? (
                  <button className="lib-scene" onClick={() => onPlay(i)}>
                    <span className="sw" style={{ background: c.tag.color }} />
                    <span className="scene-main">
                      <span className="scene-name">{c.tag.name}</span>
                      <span className="muted small ellipsis">
                        {matchName(c.project)}
                        {c.tag.players.length > 0 && ` · ${c.tag.players.map(playerName).join(', ')}`}
                      </span>
                    </span>
                    <span className="scene-time">{Math.round(c.end - c.start)} s</span>
                  </button>
                ) : (
                  <span className="lib-scene muted small">Szene wurde gelöscht</span>
                )}
                <button
                  className="icon-btn"
                  aria-label="Aus Playlist entfernen"
                  title="Aus Playlist entfernen"
                  onClick={() => onItems(playlist.items.filter((x) => x.id !== it.id))}
                >
                  <Icon name="close" size={14} />
                </button>
              </li>
            )
          })}
        </ol>
      </div>
      {confirm && (
        <Modal title="Playlist löschen?" onClose={() => setConfirm(false)} width={420}>
          <p className="hint">„{playlist.name}“ wird gelöscht. Die Szenen selbst bleiben in ihren Spielen erhalten.</p>
          <div className="form-actions">
            <button className="btn ghost" onClick={() => setConfirm(false)}>
              Abbrechen
            </button>
            <button className="btn danger" onClick={onDelete}>
              Löschen
            </button>
          </div>
        </Modal>
      )}
    </div>
  )
}

function NameDialog({ title, onClose, onSave }: { title: string; onClose: () => void; onSave: (name: string) => void }) {
  const [name, setName] = useState('')
  return (
    <Modal title={title} onClose={onClose} width={440}>
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault()
          if (name.trim()) onSave(name.trim())
        }}
      >
        <label className="field">
          Name
          <input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="z. B. Spielaufbau gegen FC Gast" />
        </label>
        <div className="form-actions">
          <button type="button" className="btn ghost" onClick={onClose}>
            Abbrechen
          </button>
          <button type="submit" className="btn primary" disabled={!name.trim()}>
            Anlegen
          </button>
        </div>
      </form>
    </Modal>
  )
}
