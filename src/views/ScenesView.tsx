import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Icon } from '../components/Icon'
import { Modal } from '../components/Modal'
import { DrawingCanvas, type ArrowStyle, type Tool } from '../components/DrawingCanvas'
import { DEFAULT_FREEZE, DRAW_COLORS, TEXT_SIZES, type CaptionPos, type Freeze, type Shape } from '../lib/drawing'
import { VideoPlayer, type PlayerApi } from '../components/VideoPlayer'
import { fastExportSupported } from '../lib/fastExporter'
import { ExportCancelled, exportVideo } from '../lib/compile'
import { fmtDate, fmtTime } from '../lib/format'
import { diagnoseVideo } from '../lib/probe'
import { deletePlaylist, listPlaylists, newPlaylist, savePlaylist, type Playlist, type PlaylistItem } from '../lib/playlists'
import { listProjects, loadSquad, newId, saveProject, type Player, type Project, type Tag } from '../lib/store'
import { forgetVideo, resolveExportSource, resolveVideo, type VideoSource } from '../lib/videoSource'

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

const TOOLS: { id: Tool; icon: string; title: string }[] = [
  { id: 'select', icon: 'cursor', title: 'Auswählen & verschieben' },
  { id: 'arrow', icon: 'arrowTool', title: 'Pfeil (ziehen)' },
  { id: 'path', icon: 'path', title: 'Laufweg mit Ecken (Punkte klicken, Doppelklick oder Enter beendet – Pfeilspitze am Ende)' },
  { id: 'line', icon: 'lineTool', title: 'Linie/Kette zwischen Spielern (klicken, Doppelklick beendet)' },
  { id: 'area', icon: 'area', title: 'Fläche (Punkte klicken, am Startpunkt schließen)' },
  { id: 'spot', icon: 'spot', title: 'Spieler hervorheben – Lichtkegel (auf die Füße klicken, ziehen = Größe)' },
  { id: 'ring', icon: 'ring', title: 'Kreis unter Spieler (auf die Füße klicken, ziehen = Größe)' },
  { id: 'text', icon: 'text', title: 'Text (klicken)' },
  { id: 'free', icon: 'free', title: 'Freihand' },
]
const ARROW_STYLES: { id: ArrowStyle; label: string }[] = [
  { id: 'straight', label: 'Gerade' },
  { id: 'dashed', label: 'Gestrichelt' },
  { id: 'curved', label: 'Gebogen' },
]

const NO_FREEZES: Freeze[] = []
const CAPTION_POS: { id: CaptionPos; label: string }[] = [
  { id: 'left', label: 'Links' },
  { id: 'center', label: 'Mitte' },
  { id: 'right', label: 'Rechts' },
]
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
  const [groupBy, setGroupBy] = useState<'aktion' | 'spiel'>(() => (localStorage.getItem('mf.sceneGroup') === 'spiel' ? 'spiel' : 'aktion'))
  useEffect(() => localStorage.setItem('mf.sceneGroup', groupBy), [groupBy])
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

  // ---------- Szenen bearbeiten (Länge) – gespeichert wird gebündelt pro Spiel ----------
  const projectsRef = useRef(projects)
  useEffect(() => {
    projectsRef.current = projects
  })
  const projectTimers = useRef(new Map<string, number>())
  const flushProject = useCallback((id: string) => {
    projectTimers.current.delete(id)
    const p = projectsRef.current?.find((x) => x.id === id)
    if (p) saveProject(p).catch(() => setNotice('Änderung konnte nicht gespeichert werden.'))
  }, [])
  const updateTag = useCallback(
    (projectId: string, tagId: string, patch: Partial<Tag>) => {
      setProjects((ps) =>
        ps ? ps.map((p) => (p.id !== projectId ? p : { ...p, tags: p.tags?.map((t) => (t.id === tagId ? { ...t, ...patch } : t)) })) : ps,
      )
      clearTimeout(projectTimers.current.get(projectId))
      projectTimers.current.set(projectId, window.setTimeout(() => flushProject(projectId), 800))
    },
    [flushProject],
  )
  useEffect(() => {
    const timers = projectTimers.current
    const flushAll = () => {
      for (const [id, t] of timers) {
        clearTimeout(t)
        flushProject(id)
      }
    }
    window.addEventListener('beforeunload', flushAll)
    return () => {
      window.removeEventListener('beforeunload', flushAll)
      flushAll()
    }
  }, [flushProject])

  /** Länge einer Szene ändern (gilt überall, auch in Playlists). */
  const setBounds = useCallback(
    (c: Clip, start: number, end: number) => {
      start = Math.max(0, Math.round(start * 10) / 10)
      end = Math.round(end * 10) / 10
      if (end - start < 1) return
      updateTag(c.project.id, c.tag.id, { start, end })
    },
    [updateTag],
  )

  const toggleIn = (key: keyof Filters, value: string) =>
    setFilters((f) => ({ ...f, [key]: f[key].includes(value) ? f[key].filter((x) => x !== value) : [...f[key], value] }))
  const activeFilterCount = filters.games.length + filters.actions.length + filters.players.length

  // ---------- Wiedergabe ----------
  const [queue, setQueue] = useState<{ key: string; itemId?: string }[]>([])
  const [qi, setQi] = useState<number | null>(null)
  const [playNonce, setPlayNonce] = useState(0)
  const [autoNext, setAutoNext] = useState(true)
  const [src, setSrc] = useState<(VideoSource & { projectId: string }) | null>(null)
  const [videoError, setVideoError] = useState<string | null>(null)
  const apiRef = useRef<PlayerApi | null>(null)
  const pendingStart = useRef<number | null>(null)
  // Anpassungen einzelner Playlist-Einträge (Clip-Editor, M4)
  const itemOverrides = useMemo(() => {
    const m = new Map<string, PlaylistItem>()
    for (const pl of playlists) for (const it of pl.items) if (it.start !== undefined || it.end !== undefined) m.set(it.id, it)
    return m
  }, [playlists])
  const entry = qi !== null ? queue[qi] : undefined
  const baseClip = entry ? clipByKey.get(entry.key) : undefined
  const override = entry?.itemId ? itemOverrides.get(entry.itemId) : undefined
  const current: Clip | null = baseClip
    ? { ...baseClip, start: override?.start ?? baseClip.start, end: override?.end ?? baseClip.end, itemId: entry?.itemId }
    : null

  /** sequence = alle nacheinander (Gruppe/Playlist ▶); einzelne Szene angeklickt → am Ende anhalten */
  const playQueue = useCallback((clips: Clip[], index: number, sequence = true) => {
    setAutoNext(sequence)
    setQueue(clips.map((c) => ({ key: c.key, itemId: c.itemId })))
    setQi(index)
    setPlayNonce((n) => n + 1)
  }, [])

  // Szene laden: gleiches Spiel → nur springen, anderes Spiel → Video wechseln
  const loadToken = useRef(0)
  useEffect(() => {
    if (!current) return
    const token = ++loadToken.current
    setVideoError(null)
    if (src?.projectId === current.project.id && apiRef.current && apiRef.current.getDuration() > 0) {
      apiRef.current.playFrom(current.start)
      return
    }
    pendingStart.current = current.start
    resolveVideo(current.project)
      .then((s) => token === loadToken.current && setSrc({ ...s, projectId: current.project.id }))
      .catch((e) => token === loadToken.current && setVideoError((e as Error).message))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current?.key, current?.itemId, qi, playNonce])

  const onDuration = useCallback(() => {
    const api = apiRef.current
    if (api && pendingStart.current !== null) {
      const t = pendingStart.current
      pendingStart.current = null
      api.playFrom(t)
    }
  }, [])

  // ---------- Zeichnen & Standbilder ----------
  const [drawMode, setDrawMode] = useState(false)
  // Beim Zeichnen: Menü ausblenden, damit das Bild so groß wie möglich wird
  useEffect(() => {
    document.body.classList.toggle('mf-focus', drawMode)
    return () => document.body.classList.remove('mf-focus')
  }, [drawMode])
  const [tool, setTool] = useState<Tool>('arrow')
  const [color, setColor] = useState(DRAW_COLORS[1])
  const [arrowStyle, setArrowStyle] = useState<ArrowStyle>('straight')
  const [textSize, setTextSize] = useState(1)
  const [textBg, setTextBg] = useState(true)
  const [lineDashed, setLineDashed] = useState(false)
  const [selShape, setSelShape] = useState<string | null>(null)
  const [editFreezeId, setEditFreezeId] = useState<string | null>(null)
  /** Standbild, das gerade beim Abspielen gezeigt wird */
  const [activeFreeze, setActiveFreeze] = useState<string | null>(null)
  const freezeTimer = useRef<number | undefined>(undefined)
  const lastT = useRef(0)
  /** zuletzt gezeigtes Standbild (nicht sofort erneut auslösen) */
  const passed = useRef(-1)
  const freezeSince = useRef(0)
  const freezes = current?.tag.freezes ?? NO_FREEZES

  const endFreeze = useCallback((resume: boolean) => {
    clearTimeout(freezeTimer.current)
    setActiveFreeze(null)
    if (resume) apiRef.current?.play()
  }, [])

  // Neue Szene: Zustand zurücksetzen
  useEffect(() => {
    endFreeze(false)
    setSelShape(null)
    setEditFreezeId(null)
    lastT.current = (current?.start ?? 0) - 0.05
    passed.current = -1
    history.current = []
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current?.key, playNonce, qi])

  // Rückgängig: Stände der Standbilder dieser Szene
  const history = useRef<Freeze[][]>([])
  const gestureSnap = useRef<Freeze[] | null>(null)
  const writeFreezes = useCallback(
    (next: Freeze[], commit: boolean) => {
      const c = latest.current.current
      if (!c) return
      if (!gestureSnap.current) gestureSnap.current = c.tag.freezes ?? []
      if (commit) {
        history.current.push(gestureSnap.current)
        if (history.current.length > 50) history.current.shift()
        gestureSnap.current = null
      }
      updateTag(c.project.id, c.tag.id, { freezes: [...next].sort((a, b) => a.time - b.time) })
    },
    [updateTag],
  )
  const undo = useCallback(() => {
    const c = latest.current.current
    const prev = history.current.pop()
    if (!c || !prev) return
    gestureSnap.current = null
    updateTag(c.project.id, c.tag.id, { freezes: prev })
    setSelShape(null)
  }, [updateTag])

  const addFreezeHere = useCallback(
    (shapes: Shape[] = []): Freeze | null => {
      const c = latest.current.current
      const api = apiRef.current
      if (!c || !api) return null
      api.pause()
      const t = Math.round(Math.max(c.start, Math.min(c.end, api.getTime())) * 100) / 100
      const f: Freeze = { id: newId(), time: t, duration: DEFAULT_FREEZE, shapes }
      writeFreezes([...(c.tag.freezes ?? []), f], true)
      setEditFreezeId(f.id)
      api.seek(t)
      return f
    },
    [writeFreezes],
  )

  const onShapes = useCallback(
    (shapes: Shape[], commit: boolean) => {
      const c = latest.current.current
      if (!c) return
      const list = c.tag.freezes ?? []
      const id = latest.current.editFreezeId
      if (id && list.some((f) => f.id === id)) writeFreezes(list.map((f) => (f.id === id ? { ...f, shapes } : f)), commit)
      else if (shapes.length) addFreezeHere(shapes)
    },
    [writeFreezes, addFreezeHere],
  )
  const patchFreeze = (id: string, patch: Partial<Freeze>) => writeFreezes(freezes.map((f) => (f.id === id ? { ...f, ...patch } : f)), true)
  const editFreeze = freezes.find((f) => f.id === editFreezeId) ?? null
  /** nächstes Standbild in der Nähe (±3 s), wenn man gerade knapp daneben steht */
  const [nearFreezeId, setNearFreezeId] = useState<string | null>(null)
  const nearFreeze = drawMode && !editFreeze ? (freezes.find((f) => f.id === nearFreezeId) ?? null) : null
  const selShapeObj = editFreeze?.shapes.find((x) => x.id === selShape) ?? null
  const patchShape = (patch: Partial<Shape>) => {
    if (!editFreeze || !selShapeObj) return
    patchFreeze(editFreeze.id, { shapes: editFreeze.shapes.map((x) => (x.id === selShapeObj.id ? ({ ...x, ...patch } as Shape) : x)) })
  }

  // ⌘Z = Rückgängig (nur im Zeichenmodus)
  useEffect(() => {
    if (!drawMode) return
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest('input, textarea, select')) return
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault()
        undo()
        return
      }
      // Werkzeuge per Zifferntaste 1–9
      const n = /^Digit([1-9])$/.exec(e.code)
      if (n && !e.metaKey && !e.ctrlKey && !e.altKey && TOOLS[Number(n[1]) - 1]) {
        e.preventDefault()
        setTool(TOOLS[Number(n[1]) - 1].id)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [drawMode, undo])

  // Am Szenenende: nächste Szene oder anhalten; Standbilder auslösen
  const latest = useRef({ current, qi, queue, autoNext, drawMode, activeFreeze, editFreezeId })
  useEffect(() => {
    latest.current = { current, qi, queue, autoNext, drawMode, activeFreeze, editFreezeId }
  })
  useEffect(() => {
    let raf = 0
    const tick = () => {
      const { current: c, qi: i, queue: q, autoNext: auto, drawMode: dm, activeFreeze: af, editFreezeId: ef } = latest.current
      const api = apiRef.current
      const t = api?.getTime() ?? 0
      if (c && api && pendingStart.current === null) {
        const list = c.tag.freezes ?? []
        if (af) {
          // Standbild läuft – erst beenden, wenn wirklich jemand auf Abspielen drückt
          if (!api.isPaused() && performance.now() - freezeSince.current > 300) {
            clearTimeout(freezeTimer.current)
            setActiveFreeze(null)
          }
        } else if (!api.isPaused()) {
          const f = list.find(
            (f) =>
              f.time > Math.max(lastT.current, passed.current) + 0.001 && f.time <= t + 0.03 && f.time >= c.start - 0.05 && f.time <= c.end + 0.05,
          )
          if (f) {
            api.pause()
            api.seek(f.time)
            passed.current = f.time
            freezeSince.current = performance.now()
            setActiveFreeze(f.id)
            if (dm) {
              setEditFreezeId(null)
              setSelShape(null)
            }
            clearTimeout(freezeTimer.current)
            freezeTimer.current = window.setTimeout(() => {
              setActiveFreeze(null)
              apiRef.current?.play()
            }, f.duration * 1000)
          } else if (dm && ef) {
            setEditFreezeId(null)
            setSelShape(null)
          }
        } else if (dm) {
          // Im Zeichenmodus (angehalten): Standbild an der aktuellen Position bearbeiten
          const near = list.find((f) => Math.abs(f.time - t) < 0.08)
          if ((near?.id ?? null) !== ef) {
            setEditFreezeId(near?.id ?? null)
            setSelShape(null)
          }
          let close: Freeze | null = null
          if (!near) for (const f of list) if (Math.abs(f.time - t) < 3 && (!close || Math.abs(f.time - t) < Math.abs(close.time - t))) close = f
          setNearFreezeId(close?.id ?? null)
        }
        // zurückgespult: Standbilder dahinter wieder scharf schalten
        if (t < passed.current - 0.2) passed.current = -1
      }
      lastT.current = t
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
    apiRef.current.playFrom(current.start)
  }

  // I / O: Anfang / Ende der laufenden Szene auf die aktuelle Position setzen
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement
      if (t.closest('input, textarea, select, [contenteditable="true"], dialog')) return
      if (e.metaKey || e.ctrlKey || e.altKey) return
      const c = latest.current.current
      const api = apiRef.current
      if (!c || !api) return
      const k = e.key.toLowerCase()
      if (k === 'i') setBounds(c, api.getTime(), c.end)
      else if (k === 'o') {
        api.pause()
        setBounds(c, c.start, api.getTime())
      } else return
      e.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [setBounds])

  // ---------- Herunterladen ----------
  const [download, setDownload] = useState<DownloadJob | null>(null)
  const [dlAsk, setDlAsk] = useState<{ clips: Clip[]; title: string } | null>(null)
  const abortDownload = useRef<AbortController | null>(null)
  const askDownload = (clips: Clip[], title?: string) => {
    if (!clips.length) return
    if (!fastExportSupported()) {
      setNotice('Dieser Browser kann keine Videos erzeugen (WebCodecs fehlt).')
      return
    }
    const names = [...new Set(clips.map((c) => c.tag.name))]
    setDlAsk({ clips, title: title ?? (names.length === 1 ? names[0] : 'Szenen') })
  }
  const startDownload = async (clips: Clip[], o: DownloadOpts, title: string) => {
    setDlAsk(null)
    const ac = new AbortController()
    abortDownload.current = ac
    const toExport = (c: Clip) => ({ start: c.start, end: c.end, freezes: c.tag.freezes, caption: c.tag.comment, captionPos: c.tag.commentPos })
    const together = o.together && clips.length > 1
    const items: DownloadItem[] = together || clips.length === 1
      ? [{ key: 'all', label: `${title} · ${clips.length} Szenen in einem Video`, status: 'wait', progress: 0 }]
      : clips.map((c) => ({ key: c.key + (c.itemId ?? ''), label: `${c.tag.name} · ${matchName(c.project)} · ${fmtTime(c.start)}`, status: 'wait', progress: 0 }))
    setDownload({ items, running: true, together, draw: o.draw })
    const patch = (i: number, p: Partial<DownloadItem>) =>
      setDownload((d) => (d ? { ...d, items: d.items.map((it, j) => (j === i ? { ...it, ...p } : it)) } : d))
    const base = safeName(o.name) || 'Szenen'
    const run = async (i: number, list: Clip[], name: string) => {
      patch(i, { status: 'run' })
      try {
        const sources = new Map<string, string | File>()
        for (const c of list) if (!sources.has(c.project.id)) sources.set(c.project.id, await resolveExportSource(c.project))
        const r = await exportVideo(
          list.map((c) => ({ source: sources.get(c.project.id)!, ...toExport(c) })),
          { draw: o.draw, maxHeight: 1080, signal: ac.signal, onProgress: (f) => patch(i, { progress: f }) },
        )
        saveBlob(r.blob, name)
        patch(i, { status: 'done', progress: 1, error: r.noAudio ? 'Ohne Ton gespeichert (Ton konnte nicht übernommen werden).' : undefined })
      } catch (e) {
        patch(i, e instanceof ExportCancelled ? { status: 'error', error: 'Abgebrochen' } : { status: 'error', error: (e as Error).message })
      }
    }
    if (together || clips.length === 1) await run(0, clips, base + '.mp4')
    else {
      for (let i = 0; i < clips.length; i++) {
        if (ac.signal.aborted) {
          patch(i, { status: 'error', error: 'Abgebrochen' })
          continue
        }
        await run(i, [clips[i]], `${base} ${String(i + 1).padStart(clips.length >= 10 ? 2 : 1, '0')}.mp4`)
      }
    }
    setDownload((d) => (d ? { ...d, running: false } : d))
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

  // gefilterte Szenen gruppieren: nach Aktion (Überschrift z. B. „Torchance“) oder nach Spiel
  const multiGame = new Set(filtered.map((c) => c.project.id)).size > 1
  const groups: SceneGroup[] = []
  if (groupBy === 'spiel') {
    for (const c of filtered) {
      const last = groups[groups.length - 1]
      if (last?.id === c.project.id) last.clips.push(c)
      else groups.push({ id: c.project.id, title: matchName(c.project), sub: fmtDate(c.project.date), clips: [c] })
    }
  } else {
    const byAction = new Map<string, Clip[]>()
    for (const c of filtered) {
      const k = actionKey(c.tag)
      byAction.set(k, [...(byAction.get(k) ?? []), c])
    }
    for (const g of actionGroups)
      for (const [k, a] of g.actions) {
        const clips = byAction.get(k)
        if (clips) groups.push({ id: k, title: a.name, color: a.color, sub: g.category, clips })
      }
  }

  return (
    <div className={'scenes' + (drawMode ? ' drawing' : '')}>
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
          {drawMode && current ? (
            <div className="now-bar draw-bar">
              {TOOLS.map((tl, i) => (
                <button key={tl.id} className={'tool' + (tool === tl.id ? ' on' : '')} onClick={() => setTool(tl.id)} title={`${tl.title} – Taste ${i + 1}`} aria-label={tl.title}>
                  <Icon name={tl.icon} size={18} />
                  <span className="tool-key">{i + 1}</span>
                </button>
              ))}
              {tool === 'arrow' && (
                <div className="seg">
                  {ARROW_STYLES.map((a) => (
                    <button key={a.id} className={arrowStyle === a.id ? 'on' : ''} onClick={() => setArrowStyle(a.id)}>
                      {a.label}
                    </button>
                  ))}
                </div>
              )}
              {(tool === 'line' || tool === 'path' || tool === 'area' || selShapeObj?.t === 'line' || selShapeObj?.t === 'area') && (
                <label className="auto-next" title="Linie bzw. Rand der Fläche gestrichelt">
                  <input
                    type="checkbox"
                    checked={selShapeObj?.t === 'line' || selShapeObj?.t === 'area' ? !!selShapeObj.dashed : lineDashed}
                    onChange={(e) => {
                      setLineDashed(e.target.checked)
                      if (selShapeObj?.t === 'line' || selShapeObj?.t === 'area') patchShape({ dashed: e.target.checked || undefined })
                    }}
                  />{' '}
                  Gestrichelt
                </label>
              )}
              {(tool === 'text' || selShapeObj?.t === 'text') && (
                <>
                  <div className="seg" title="Textgröße">
                    {TEXT_SIZES.map((z) => {
                      const cur = selShapeObj?.t === 'text' ? (selShapeObj.size ?? 1) : textSize
                      return (
                        <button
                          key={z.label}
                          className={cur === z.v ? 'on' : ''}
                          onClick={() => {
                            setTextSize(z.v)
                            if (selShapeObj?.t === 'text') patchShape({ size: z.v })
                          }}
                        >
                          {z.label}
                        </button>
                      )
                    })}
                  </div>
                  <label className="auto-next" title="Text mit dunklem Kasten hinterlegen">
                    <input
                      type="checkbox"
                      checked={selShapeObj?.t === 'text' ? selShapeObj.bg !== false : textBg}
                      onChange={(e) => {
                        setTextBg(e.target.checked)
                        if (selShapeObj?.t === 'text') patchShape({ bg: e.target.checked })
                      }}
                    />{' '}
                    Hintergrund
                  </label>
                </>
              )}
              <span className="bar-sep" />
              {DRAW_COLORS.map((c) => (
                <button
                  key={c}
                  className={'swatch sm' + (color === c ? ' on' : '')}
                  style={{ background: c }}
                  aria-label={`Farbe ${c}`}
                  onClick={() => {
                    setColor(c)
                    if (selShapeObj) patchShape({ color: c })
                  }}
                />
              ))}
              <span className="bar-sep" />
              <button className="tool" onClick={undo} title="Rückgängig (⌘Z)" aria-label="Rückgängig">
                <Icon name="undo" size={18} />
              </button>
              <button
                className="tool"
                disabled={!selShapeObj}
                onClick={() => {
                  if (!editFreeze || !selShapeObj) return
                  patchFreeze(editFreeze.id, { shapes: editFreeze.shapes.filter((x) => x.id !== selShapeObj.id) })
                  setSelShape(null)
                }}
                title="Ausgewählte Zeichnung löschen (Entf)"
                aria-label="Zeichnung löschen"
              >
                <Icon name="trash" size={18} />
              </button>
              <button className="btn primary small push" onClick={() => setDrawMode(false)}>
                Fertig
              </button>
            </div>
          ) : (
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
                <button
                  className="btn primary small"
                  onClick={() => {
                    apiRef.current?.pause()
                    endFreeze(false)
                    setDrawMode(true)
                  }}
                  title="Standbilder mit Zeichnungen und Kommentar zu dieser Szene"
                >
                  <Icon name="edit" size={14} /> Zeichnen
                </button>
              </>
            ) : (
              <span className="muted">Klicke rechts auf eine Szene, um sie abzuspielen – mit ▶ bei einer Überschrift laufen alle Szenen nacheinander.</span>
            )}
          </div>
          )}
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
              hideBigPlay={drawMode || !!activeFreeze}
              overlay={(() => {
                if (!current) return null
                const playing = freezes.find((f) => f.id === activeFreeze)
                const editing = drawMode && !playing
                const shown = editing ? editFreeze : playing
                const caption = current.tag.comment
                if (!editing && !shown && !caption) return null
                return (
                  <>
                    <DrawingCanvas
                      shapes={shown?.shapes ?? []}
                      caption={caption}
                      captionPos={current.tag.commentPos ?? 'left'}
                      editable={editing}
                      textStyle={{ size: textSize, bg: textBg }}
                      dashed={lineDashed}
                      tool={tool}
                      color={color}
                      arrowStyle={arrowStyle}
                      selectedId={selShape}
                      onSelect={setSelShape}
                      onChange={onShapes}
                      hint={editFreeze || nearFreeze ? undefined : 'Zeichne direkt ins Bild – an dieser Stelle entsteht ein Standbild. Die Stelle wählst du mit der Leiste unten oder mit , und . (Bild für Bild).'}
                    />
                    {editing && !editFreeze && nearFreeze && (
                      <div className="draw-jump" onClick={(e) => e.stopPropagation()}>
                        <span>
                          Hier ist kein Standbild. Zeichnest du jetzt, entsteht ein <strong>neues</strong> Standbild.
                        </span>
                        <button
                          className="btn primary small"
                          onClick={() => {
                            apiRef.current?.pause()
                            apiRef.current?.seek(nearFreeze.time)
                          }}
                        >
                          Zu Standbild {freezes.indexOf(nearFreeze) + 1} ({fmtTime(nearFreeze.time, true)})
                        </button>
                      </div>
                    )}
                    {!editing && shown && (
                      <button className="freeze-pill" onClick={() => endFreeze(true)} title="Weiter abspielen">
                        <Icon name="pause" size={12} /> Standbild · weiter
                      </button>
                    )}
                  </>
                )
              })()}
              below={
                current && (
                  <TrimBar
                    clip={current}
                    apiRef={apiRef}
                    onChange={(a, b) => setBounds(current, a, b)}
                    freezes={freezes}
                    editFreezeId={drawMode ? editFreezeId : null}
                    onFreeze={(f) => {
                      apiRef.current?.pause()
                      apiRef.current?.seek(f.time)
                      if (!drawMode) setDrawMode(true)
                    }}
                  />
                )
              }
              onSourceError={(_, detail) => {
                if (current) forgetVideo(current.project)
                const url = src.url
                setSrc(null)
                if (!src.remote) {
                  setVideoError('Video wird geprüft …')
                  diagnoseVideo(url, detail).then(setVideoError)
                } else {
                  setVideoError('Das Video kann nicht abgespielt werden. Bitte Szene erneut anklicken.')
                }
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
          {drawMode && current ? (
            <DrawPanel
              clip={current}
              freezes={freezes}
              editFreeze={editFreeze}
              selected={selShapeObj}
              players={players}
              onComment={(comment) => updateTag(current.project.id, current.tag.id, { comment })}
              onCommentPos={(commentPos) => updateTag(current.project.id, current.tag.id, { commentPos })}
              onAddFreeze={() => addFreezeHere()}
              onGoto={(f) => {
                apiRef.current?.pause()
                apiRef.current?.seek(f.time)
              }}
              onPatchFreeze={patchFreeze}
              onDeleteFreeze={(id) => {
                writeFreezes(
                  freezes.filter((f) => f.id !== id),
                  true,
                )
                setSelShape(null)
              }}
              onPatchShape={patchShape}
              onDone={() => setDrawMode(false)}
            />
          ) : (
          <>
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
                  <input type="checkbox" checked={allFilteredSelected} onChange={toggleAll} disabled={filtered.length === 0} /> Alle
                </label>
                <div className="seg" role="group" aria-label="Ordnen nach">
                  <button className={groupBy === 'aktion' ? 'on' : ''} onClick={() => setGroupBy('aktion')}>
                    Nach Aktion
                  </button>
                  <button className={groupBy === 'spiel' ? 'on' : ''} onClick={() => setGroupBy('spiel')}>
                    Nach Spiel
                  </button>
                </div>
                <button className="btn primary small push" disabled={filtered.length === 0} onClick={() => playQueue(groups.flatMap((g) => g.clips), 0)}>
                  <Icon name="play" size={14} /> Alle
                </button>
              </div>
              <div className="scene-scroll">
                {allClips.length === 0 && (
                  <p className="muted pad">Noch keine Szenen. Öffne ein Spiel unter „Projekte“ und tagge im Tagging-Modus.</p>
                )}
                {allClips.length > 0 && filtered.length === 0 && <p className="muted pad">Keine Szene passt zu den Filtern.</p>}
                {groups.map((g) => {
                  const nSel = g.clips.filter((c) => selected.has(c.key)).length
                  const all = nSel === g.clips.length
                  const order = groups.flatMap((x) => x.clips)
                  return (
                    <div key={g.id} className="scene-group">
                      <div className="scene-group-head" style={{ '--gc': g.color ?? 'var(--accent)' } as React.CSSProperties}>
                        <input
                          type="checkbox"
                          checked={all}
                          ref={(el) => {
                            if (el) el.indeterminate = nSel > 0 && !all
                          }}
                          onChange={() =>
                            setSelected((s) => {
                              const n = new Set(s)
                              g.clips.forEach((c) => (all ? n.delete(c.key) : n.add(c.key)))
                              return n
                            })
                          }
                          aria-label={`Alle Szenen „${g.title}“ auswählen`}
                        />
                        {g.color && <span className="sw" style={{ background: g.color }} />}
                        <span className="grow ellipsis">
                          {g.title} <span className="muted count">{g.clips.length}</span>
                        </span>
                        <span className="muted small nowrap">{g.sub}</span>
                        <button
                          className="icon-btn small-btn"
                          title={`Alle „${g.title}“-Szenen abspielen`}
                          aria-label={`Alle „${g.title}“-Szenen abspielen`}
                          onClick={() => {
                            const clips = g.clips
                            playQueue(clips, 0)
                          }}
                        >
                          <Icon name="play" size={13} />
                        </button>
                      </div>
                      <ul className="lib-list">
                        {g.clips.map((c) => (
                          <li key={c.key} className={(current?.key === c.key && !current.itemId ? 'playing ' : '') + (selected.has(c.key) ? 'checked' : '')}>
                            <input type="checkbox" checked={selected.has(c.key)} onChange={() => toggleSelected(c.key)} aria-label={`${c.tag.name} auswählen`} />
                            <button className="lib-scene" onClick={() => playQueue(order, order.indexOf(c), false)}>
                              {groupBy === 'spiel' && <span className="sw" style={{ background: c.tag.color }} />}
                              <span className="scene-main">
                                <span className="scene-name">
                                  {groupBy === 'spiel' ? c.tag.name : multiGame ? matchName(c.project) : `${g.title} ${g.clips.indexOf(c) + 1}`}
                                  {(c.tag.freezes?.length || c.tag.comment) && (
                                    <span className="drawn" title="Mit Zeichnungen oder Kommentar">
                                      <Icon name="edit" size={11} />
                                    </span>
                                  )}
                                </span>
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
                  )
                })}
              </div>
              {selected.size > 0 && (
                <AddBar
                  count={selected.size}
                  playlists={playlists}
                  onAdd={addSelectionTo}
                  onNew={() => setAskName({ forSelection: true })}
                  onClear={() => setSelected(new Set())}
                  onDownload={() => {
                    const order = groups.flatMap((g) => g.clips)
                    const picked = order.filter((c) => selected.has(c.key))
                    for (const k of selected) if (!picked.some((c) => c.key === k) && clipByKey.has(k)) picked.push(clipByKey.get(k)!)
                    askDownload(picked)
                  }}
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
              onPlay={(index, single) => {
                const clips = listClips(openList)
                const playable = clips.filter((c): c is Clip => !!c)
                const target = clips[index]
                playQueue(playable, target ? playable.indexOf(target) : 0, !single)
              }}
              onDownload={() => askDownload(listClips(openList).filter((c): c is Clip => !!c), openList.name)}
              onDelete={() => {
                deletePlaylist(openList.id).catch(() => setNotice('Playlist konnte nicht gelöscht werden.'))
                clearTimeout(saveTimers.current.get(openList.id))
                saveTimers.current.delete(openList.id)
                setPlaylists((ls) => ls.filter((p) => p.id !== openList.id))
                setOpenListId(null)
              }}
            />
          )}
          </>
          )}
        </aside>
      </div>

      {notice && (
        <div className="toast" role="status">
          <Icon name="check" size={16} /> {notice}
        </div>
      )}

      {dlAsk && (
        <DownloadOptionsDialog
          clips={dlAsk.clips}
          title={dlAsk.title}
          onClose={() => setDlAsk(null)}
          onStart={(o) => startDownload(dlAsk.clips, o, dlAsk.title)}
        />
      )}

      {download && (
        <DownloadDialog
          job={download}
          onCancel={() => abortDownload.current?.abort()}
          onClose={() => {
            abortDownload.current?.abort()
            setDownload(null)
          }}
        />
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

/**
 * Szenenlänge unter dem Video: Ausschnitt um die Szene mit ziehbarem Anfang/Ende,
 * Feinjustierung ±1 s und „auf aktuelle Position setzen“ (Tasten I / O).
 */
function TrimBar({
  clip,
  apiRef,
  onChange,
  freezes = [],
  editFreezeId,
  onFreeze,
}: {
  clip: Clip
  apiRef: React.RefObject<PlayerApi | null>
  onChange: (start: number, end: number) => void
  freezes?: Freeze[]
  editFreezeId?: string | null
  onFreeze?: (f: Freeze) => void
}) {
  const track = useRef<HTMLDivElement>(null)
  const head = useRef<HTMLDivElement>(null)
  const dragging = useRef<null | 'start' | 'end'>(null)
  const latestClip = useRef(clip)
  useEffect(() => {
    latestClip.current = clip
  })
  // Sichtfenster bleibt während des Ziehens stehen
  const calcWin = (c: Clip): [number, number] => {
    const d = apiRef.current?.getDuration() || c.end + 10
    return [Math.max(0, c.start - 10), Math.min(d, c.end + 10)]
  }
  const [win, setWin] = useState<[number, number]>(() => calcWin(clip))
  /** Zeit am gezogenen Griff (für die Anzeige über dem Griff) */
  const [dragT, setDragT] = useState<number | null>(null)
  useEffect(() => {
    if (!dragging.current) setWin(calcWin(clip))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clip.key, clip.start, clip.end])

  const span = Math.max(1, win[1] - win[0])
  const pct = (t: number) => `${((t - win[0]) / span) * 100}%`
  const timeAt = (clientX: number) => {
    const r = track.current!.getBoundingClientRect()
    return win[0] + Math.max(0, Math.min(1, (clientX - r.left) / r.width)) * span
  }

  useEffect(() => {
    let raf = 0
    const tick = () => {
      const t = apiRef.current?.getTime() ?? 0
      if (head.current) {
        head.current.style.left = pct(t)
        head.current.style.display = t >= win[0] && t <= win[1] ? '' : 'none'
      }
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [win, apiRef])

  // Beim Verschieben zeigt das Video immer das Bild an der neuen Grenze
  const nudge = (which: 'start' | 'end', d: number) => {
    const c = latestClip.current
    const api = apiRef.current
    api?.pause()
    if (which === 'start') {
      const t = Math.max(0, Math.min(c.start + d, c.end - 1))
      onChange(t, c.end)
      api?.seek(t)
    } else {
      const t = Math.min(api?.getDuration() || Infinity, Math.max(c.end + d, c.start + 1))
      onChange(c.start, t)
      api?.seek(t)
    }
  }
  const toNow = (which: 'start' | 'end') => {
    const api = apiRef.current
    if (!api) return
    const c = latestClip.current
    if (which === 'start') onChange(api.getTime(), c.end)
    else {
      api.pause()
      onChange(c.start, api.getTime())
    }
  }

  const handle = (which: 'start' | 'end') => ({
    onPointerDown: (e: React.PointerEvent) => {
      e.stopPropagation()
      e.currentTarget.setPointerCapture(e.pointerId)
      dragging.current = which
      apiRef.current?.pause()
    },
    onPointerMove: (e: React.PointerEvent) => {
      if (dragging.current !== which) return
      const c = latestClip.current
      let t = timeAt(e.clientX)
      t = which === 'start' ? Math.min(t, c.end - 1) : Math.max(t, c.start + 1)
      if (which === 'start') onChange(t, c.end)
      else onChange(c.start, t)
      setDragT(t)
      apiRef.current?.scrub(t)
    },
    onPointerUp: () => {
      dragging.current = null
      setDragT(null)
      setWin(calcWin(latestClip.current))
    },
  })

  return (
    <div className="trim">
      <div className="trim-side">
        <span className="trim-label">Anfang</span>
        <span className="trim-time">{fmtTime(clip.start, true)}</span>
        <button className="tbtn" onClick={() => nudge('start', -1)} title="1 s früher beginnen" aria-label="Anfang 1 s früher">−1</button>
        <button className="tbtn" onClick={() => nudge('start', 1)} title="1 s später beginnen" aria-label="Anfang 1 s später">+1</button>
        <button className="tbtn key" onClick={() => toNow('start')} title="Anfang auf aktuelle Position setzen (Taste I)">I</button>
      </div>
      <div
        ref={track}
        className="trim-track"
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId)
          apiRef.current?.seek(timeAt(e.clientX))
        }}
        onPointerMove={(e) => e.buttons === 1 && !dragging.current && apiRef.current?.scrub(timeAt(e.clientX))}
      >
        {dragT !== null && (
          <span className="trim-tip" style={{ left: pct(dragT) }}>
            {fmtTime(dragT, true)}
          </span>
        )}
        <div className="trim-sel" style={{ left: pct(clip.start), width: `${((clip.end - clip.start) / span) * 100}%`, background: clip.tag.color }} />
        <div className="trim-handle" style={{ left: pct(clip.start), borderColor: clip.tag.color }} {...handle('start')} role="slider" aria-label="Anfang der Szene" aria-valuenow={clip.start} />
        <div className="trim-handle" style={{ left: pct(clip.end), borderColor: clip.tag.color }} {...handle('end')} role="slider" aria-label="Ende der Szene" aria-valuenow={clip.end} />
        {freezes.map((f) => (
          <button
            key={f.id}
            className={'freeze-mark' + (f.id === editFreezeId ? ' on' : '')}
            style={{ left: pct(f.time) }}
            title={`Standbild bei ${fmtTime(f.time, true)} (${f.duration} s)`}
            aria-label={`Standbild bei ${fmtTime(f.time, true)}`}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={() => onFreeze?.(f)}
          />
        ))}
        <div ref={head} className="trim-head" />
      </div>
      <div className="trim-side">
        <button className="tbtn key" onClick={() => toNow('end')} title="Ende auf aktuelle Position setzen (Taste O)">O</button>
        <button className="tbtn" onClick={() => nudge('end', -1)} title="1 s früher enden" aria-label="Ende 1 s früher">−1</button>
        <button className="tbtn" onClick={() => nudge('end', 1)} title="1 s später enden" aria-label="Ende 1 s später">+1</button>
        <span className="trim-time">{fmtTime(clip.end, true)}</span>
        <span className="trim-label">Ende</span>
      </div>
      <span className="trim-len">{(clip.end - clip.start).toFixed(1).replace('.', ',')} s</span>
    </div>
  )
}

interface SceneGroup {
  id: string
  title: string
  sub: string
  color?: string
  clips: Clip[]
}

interface DownloadItem {
  key: string
  label: string
  status: 'wait' | 'run' | 'done' | 'error'
  progress: number
  error?: string
}
interface DownloadJob {
  items: DownloadItem[]
  running: boolean
  together: boolean
  draw: boolean
}
interface DownloadOpts {
  together: boolean
  draw: boolean
  /** Dateiname ohne .mp4 (bei einzelnen Dateien mit Nummer dahinter) */
  name: string
}

/** Vorschlag für den Dateinamen (ohne .mp4) */
function defaultName(clips: Clip[], title: string, together: boolean, draw: boolean): string {
  const games = new Set(clips.map((c) => c.project.id))
  const p = clips[0].project
  const head = games.size === 1 ? `${p.date} ${p.home} - ${p.away}` : `${new Date().toISOString().slice(0, 10)}`
  const what = clips.length === 1 ? `${clips[0].tag.name} ${fmtTime(clips[0].start).replace(/:/g, '-')}` : together ? `${title} (${clips.length} Szenen)` : title
  return safeName(`${head} ${what}${draw ? '' : ' ohne Zeichnungen'}`)
}

const safeName = (n: string) => n.replace(/\.mp4$/i, '').replace(/[\\/:*?"<>|]/g, '-').trim()

function DownloadOptionsDialog({ clips, title, onClose, onStart }: { clips: Clip[]; title: string; onClose: () => void; onStart: (o: DownloadOpts) => void }) {
  const [o, setO] = useState<Omit<DownloadOpts, 'name'>>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('mf.exportOpts') ?? '{}')
      return { together: saved.together ?? true, draw: saved.draw ?? true }
    } catch {
      return { together: true, draw: true }
    }
  })
  const together = o.together || clips.length === 1
  const suggested = defaultName(clips, title, together, o.draw)
  // eigener Name bleibt, bis man ihn löscht – sonst folgt er der Auswahl
  const [custom, setCustom] = useState<string | null>(null)
  const name = custom ?? suggested
  const drawn = clips.filter((c) => c.tag.freezes?.length || c.tag.comment?.trim()).length
  const total = clips.reduce((s, c) => s + (c.end - c.start) + (o.draw ? (c.tag.freezes ?? []).filter((f) => f.time >= c.start - 0.05 && f.time < c.end).reduce((a, f) => a + f.duration, 0) : 0), 0)
  const go = () => {
    localStorage.setItem('mf.exportOpts', JSON.stringify(o))
    onStart({ ...o, name })
  }
  return (
    <Modal title={`${clips.length === 1 ? 'Szene' : `${clips.length} Szenen`} herunterladen`} onClose={onClose} width={500}>
      {clips.length > 1 && (
        <div className="choice-group" role="radiogroup" aria-label="Als ein Video oder einzeln">
          <button role="radio" aria-checked={o.together} className={'choice' + (o.together ? ' on' : '')} onClick={() => setO({ ...o, together: true })}>
            <strong>Ein Video</strong>
            <span>Alle {clips.length} Szenen direkt hintereinander in einer Datei</span>
          </button>
          <button role="radio" aria-checked={!o.together} className={'choice' + (!o.together ? ' on' : '')} onClick={() => setO({ ...o, together: false })}>
            <strong>Einzelne Dateien</strong>
            <span>Eine MP4-Datei pro Szene</span>
          </button>
        </div>
      )}
      <div className="choice-group" role="radiogroup" aria-label="Mit oder ohne Zeichnungen">
        <button role="radio" aria-checked={o.draw} className={'choice' + (o.draw ? ' on' : '')} onClick={() => setO({ ...o, draw: true })}>
          <strong>Mit Zeichnungen & Kommentar</strong>
          <span>{drawn ? `Standbilder halten an wie beim Abspielen (${drawn} von ${clips.length} mit Zeichnung/Kommentar)` : 'Keine der Szenen hat bisher Zeichnungen oder Kommentar'}</span>
        </button>
        <button role="radio" aria-checked={!o.draw} className={'choice' + (!o.draw ? ' on' : '')} onClick={() => setO({ ...o, draw: false })}>
          <strong>Ohne</strong>
          <span>Nur das Video, wie aufgenommen</span>
        </button>
      </div>
      <label className="dp-label" htmlFor="dl-name">
        Dateiname
      </label>
      <div className="name-field">
        <input
          id="dl-name"
          value={name}
          onChange={(e) => setCustom(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== 'Enter') return
            e.preventDefault() // sonst „klickt“ Enter danach den ersten Knopf im Fortschritts-Fenster
            if (safeName(name)) go()
          }}
          onFocus={(e) => e.currentTarget.select()}
        />
        <span className="muted">{together ? '.mp4' : '+ Nr. 1, 2 … .mp4'}</span>
      </div>
      {custom !== null && custom !== suggested && (
        <button className="link small restore" onClick={() => setCustom(null)}>
          Vorschlag wiederherstellen
        </button>
      )}
      <p className="hint">
        Länge insgesamt {fmtTime(total)} · wird in deinen Downloads-Ordner gespeichert.
      </p>
      <div className="form-actions">
        <button className="btn ghost" onClick={onClose}>
          Abbrechen
        </button>
        <button className="btn primary" onClick={go} disabled={!safeName(name)}>
          <Icon name="export" size={15} /> Herunterladen
        </button>
      </div>
    </Modal>
  )
}

function saveBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}

function DownloadDialog({ job, onCancel, onClose }: { job: DownloadJob; onCancel: () => void; onClose: () => void }) {
  const done = job.items.filter((i) => i.status === 'done').length
  return (
    <Modal title="Szenen herunterladen" onClose={onClose} width={520}>
      <p className="hint">
        {job.together
          ? 'Die Szenen werden zu einem Video zusammengefügt und in deinen Downloads-Ordner gespeichert. Das dauert etwa so lange wie das Video selbst – bitte das Fenster offen lassen.'
          : `Jede Szene wird als eigene MP4-Datei in deinen Downloads-Ordner gespeichert (${done} von ${job.items.length} fertig). Fragt Safari, ob mehrere Downloads erlaubt sind, bitte „Erlauben“ wählen.`}
        {job.draw ? '' : ' Ohne Zeichnungen und Kommentar.'}
      </p>
      <ul className="dl-list">
        {job.items.map((it) => (
          <li key={it.key} className={it.status}>
            <span className="dl-icon">
              {it.status === 'done' ? <Icon name="check" size={14} /> : it.status === 'error' ? '!' : it.status === 'run' ? <span className="mini-spin" /> : null}
            </span>
            <span className="grow">
              <span className="ellipsis dl-label">{it.label}</span>
              {it.status === 'run' && (
                <span className="bar">
                  <span style={{ width: `${it.progress * 100}%` }} />
                </span>
              )}
              {it.error && <span className="err-text small">{it.error}</span>}
            </span>
          </li>
        ))}
      </ul>
      <div className="form-actions">
        {job.running ? (
          <button className="btn ghost" onClick={onCancel}>
            Abbrechen
          </button>
        ) : (
          <button className="btn primary" onClick={onClose}>
            Fertig
          </button>
        )}
      </div>
    </Modal>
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
  onDownload,
}: {
  count: number
  playlists: Playlist[]
  onAdd: (p: Playlist) => void
  onNew: () => void
  onClear: () => void
  onDownload: () => void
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
      <button className="btn ghost small push" onClick={onDownload} title="Ausgewählte Szenen herunterladen – als ein Video oder einzeln">
        <Icon name="export" size={14} /> Herunterladen
      </button>
      <button className="btn primary small" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
        <Icon name="plus" size={14} /> Playlist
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
  onDownload,
}: {
  playlist: Playlist
  clips: (Clip | null)[]
  current: Clip | null
  playerName: (id: string) => string
  onBack: () => void
  onRename: (name: string) => void
  onItems: (items: PlaylistItem[]) => void
  onPlay: (index: number, single?: boolean) => void
  onDelete: () => void
  onDownload: () => void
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
        <button className="icon-btn" onClick={onDownload} disabled={!clips.some(Boolean)} aria-label="Alle Szenen herunterladen" title="Playlist herunterladen – als ein Video oder einzeln">
          <Icon name="export" size={16} />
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
                  <button className="lib-scene" onClick={() => onPlay(i, true)}>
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

function DrawPanel({
  clip,
  freezes,
  editFreeze,
  selected,
  players,
  onComment,
  onCommentPos,
  onAddFreeze,
  onGoto,
  onPatchFreeze,
  onDeleteFreeze,
  onPatchShape,
  onDone,
}: {
  clip: Clip
  freezes: Freeze[]
  editFreeze: Freeze | null
  selected: Shape | null
  players: Player[]
  onComment: (c: string) => void
  onCommentPos: (p: CaptionPos) => void
  onAddFreeze: () => void
  onGoto: (f: Freeze) => void
  onPatchFreeze: (id: string, patch: Partial<Freeze>) => void
  onDeleteFreeze: (id: string) => void
  onPatchShape: (patch: Partial<Shape>) => void
  onDone: () => void
}) {
  const textRef = useRef<HTMLTextAreaElement>(null)
  // neuer Text: Feld gleich zum Tippen bereit
  useEffect(() => {
    if (selected?.t === 'text' && selected.text === 'Text') {
      textRef.current?.focus()
      textRef.current?.select()
    }
  }, [selected?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="draw-panel">
      <div className="draw-panel-head">
        <span className="sw" style={{ background: clip.tag.color }} />
        <strong className="grow ellipsis">{clip.tag.name}</strong>
        <button className="btn ghost small" onClick={onDone}>
          Fertig
        </button>
      </div>
      <div className="scene-scroll">
        <section className="dp-sec">
          <label className="dp-label" htmlFor="scene-comment">
            Kommentar zur Szene
          </label>
          <textarea
            id="scene-comment"
            className="dp-input"
            rows={2}
            value={clip.tag.comment ?? ''}
            onChange={(e) => onComment(e.target.value)}
            placeholder="Wird unten im Video eingeblendet, z. B. „Achte auf die Abstände in der Viererkette“"
          />
          <div className="dp-row small">
            <span className="grow muted">Position im Bild</span>
            <div className="seg" role="group" aria-label="Position des Kommentars">
              {CAPTION_POS.map((cp) => (
                <button key={cp.id} className={(clip.tag.commentPos ?? 'left') === cp.id ? 'on' : ''} onClick={() => onCommentPos(cp.id)}>
                  {cp.label}
                </button>
              ))}
            </div>
          </div>
        </section>

        <section className="dp-sec">
          <div className="dp-row">
            <span className="dp-label grow">Standbilder</span>
            <button className="btn ghost small" onClick={onAddFreeze} title="Standbild an der aktuellen Stelle einfügen">
              <Icon name="plus" size={14} /> Hier einfügen
            </button>
          </div>
          {freezes.length === 0 && <p className="hint">Noch keins. Wähle eine Stelle und zeichne direkt ins Bild – dort hält das Video beim Abspielen an.</p>}
          <ul className="freeze-list">
            {freezes.map((f, i) => (
              <li key={f.id} className={f.id === editFreeze?.id ? 'on' : ''}>
                <button className="freeze-row" onClick={() => onGoto(f)}>
                  <span className="num">{i + 1}</span>
                  <span className="grow">
                    {fmtTime(f.time, true)} <span className="muted small">· {f.shapes.length} Zeichnung{f.shapes.length === 1 ? '' : 'en'}</span>
                  </span>
                  <span className="muted small">{f.duration} s</span>
                </button>
                {f.id === editFreeze?.id && (
                  <div className="freeze-edit">
                    <label className="dp-row small">
                      <span className="grow muted">Dauer des Standbilds</span>
                      <input
                        type="number"
                        min={1}
                        max={60}
                        className="dp-num"
                        value={f.duration}
                        onChange={(e) => onPatchFreeze(f.id, { duration: Math.max(1, Math.min(60, Number(e.target.value) || 1)) })}
                      />
                      <span className="muted">s</span>
                    </label>
                    <button className="link small danger-link" onClick={() => onDeleteFreeze(f.id)}>
                      Standbild löschen
                    </button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        </section>

        {selected && (
          <section className="dp-sec">
            <span className="dp-label">Ausgewählte Zeichnung</span>
            {selected.t === 'spot' && (
              <>
                <select className="dp-input" value={players.some((p) => p.name === selected.label) ? selected.label : ''} onChange={(e) => onPatchShape({ label: e.target.value || undefined })}>
                  <option value="">Spieler aus dem Kader …</option>
                  {players.map((p) => (
                    <option key={p.id} value={p.name}>
                      {p.number !== undefined ? `${p.number} ` : ''}
                      {p.name}
                    </option>
                  ))}
                </select>
                <input className="dp-input" value={selected.label ?? ''} onChange={(e) => onPatchShape({ label: e.target.value || undefined })} placeholder="oder Name/Text frei eingeben" />
              </>
            )}
            {selected.t === 'text' && (
              <>
                <textarea ref={textRef} className="dp-input" rows={2} value={selected.text} onChange={(e) => onPatchShape({ text: e.target.value })} />
                <div className="dp-row small">
                  <span className="grow muted">Größe</span>
                  <div className="seg" role="group" aria-label="Textgröße">
                    {TEXT_SIZES.map((z) => (
                      <button key={z.label} className={(selected.size ?? 1) === z.v ? 'on' : ''} onClick={() => onPatchShape({ size: z.v })}>
                        {z.label}
                      </button>
                    ))}
                  </div>
                </div>
                <label className="dp-row small">
                  <input type="checkbox" checked={selected.bg !== false} onChange={(e) => onPatchShape({ bg: e.target.checked })} /> Mit Hintergrund
                </label>
                <p className="hint">Farbe oben in der Leiste wählen.</p>
              </>
            )}
            {selected.t === 'spot' && (
              <label className="dp-row small">
                <input type="checkbox" checked={!selected.ring} onChange={(e) => onPatchShape({ ring: e.target.checked ? undefined : true })} /> Mit Lichtkegel
              </label>
            )}
            {selected.t === 'arrow' && (
              <div className="seg">
                {ARROW_STYLES.map((a) => {
                  const cur = selected.c ? 'curved' : selected.dashed ? 'dashed' : 'straight'
                  return (
                    <button
                      key={a.id}
                      className={cur === a.id ? 'on' : ''}
                      onClick={() =>
                        onPatchShape(
                          a.id === 'curved'
                            ? { c: selected.c ?? [(selected.a[0] + selected.b[0]) / 2, (selected.a[1] + selected.b[1]) / 2 - 0.06] }
                            : { c: undefined, dashed: a.id === 'dashed' },
                        )
                      }
                    >
                      {a.label}
                    </button>
                  )
                })}
              </div>
            )}
            {(selected.t === 'line' || selected.t === 'area') && (
              <label className="dp-row small">
                <input type="checkbox" checked={!!selected.dashed} onChange={(e) => onPatchShape({ dashed: e.target.checked })} /> Gestrichelt
              </label>
            )}
            <p className="hint">Ziehen verschiebt, weiße Punkte ändern die Form. Entf löscht.</p>
          </section>
        )}

        <section className="dp-sec">
          <p className="hint">
            Tipps: Mit Auswählen (Pfeil-Cursor) Zeichnungen verschieben. Linie und Fläche: Punkte nacheinander anklicken, Doppelklick oder Enter beendet. Tasten 1–9 wählen das Werkzeug, ⌘Z macht
            rückgängig. Die Standbild-Punkte (◆) in der Leiste unter dem Video springen zum Standbild.
          </p>
        </section>
      </div>
    </div>
  )
}
