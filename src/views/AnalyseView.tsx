import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Icon } from '../components/Icon'
import { TaggingPanel } from '../components/TaggingPanel'
import { TagTimeline } from '../components/TagTimeline'
import { VideoPlayer, type PlayerApi } from '../components/VideoPlayer'
import { listBoards, type Board, type BoardAction, type BoardCategory } from '../lib/boards'
import * as dbx from '../lib/dropbox'
import { fmtDate } from '../lib/format'
import { getVideoFileFor, importLocalVideo, importLocalVideoFromUrl, localVideosSupported } from '../lib/localVideos'
import { findDropboxCopy, loadProject, loadSquad, newId, saveProject, type Player, type Project, type Tag } from '../lib/store'
import { backupVideo } from '../lib/videoSource'
import { ProjectDialog } from './ProjectDialog'

export function AnalyseView({ projectId }: { projectId: string }) {
  const [project, setProject] = useState<Project | null>(null)
  // Tagging-Modus: nur Video + Board, Menü ausgeblendet (Einstellung bleibt gespeichert)
  const [focus, setFocus] = useState(() => localStorage.getItem('mf.focus') !== '0')
  useEffect(() => {
    localStorage.setItem('mf.focus', focus ? '1' : '0')
    document.body.classList.toggle('mf-focus', focus)
    return () => document.body.classList.remove('mf-focus')
  }, [focus])
  const [error, setError] = useState<string | null>(null)
  const [src, setSrc] = useState<string | null>(null)
  const [videoError, setVideoError] = useState<string | null>(null)
  const [editing, setEditing] = useState(false)
  const linkRetries = useRef(0)

  useEffect(() => {
    loadProject(projectId)
      .then((p) => (p ? setProject(p) : setError('Projekt nicht gefunden.')))
      .catch((e) => setError(e.message))
  }, [projectId])

  const video = project?.video
  const isLocal = video?.source === 'local'
  const videoRef = video ? (isLocal ? 'local:' + video.localId : 'dropbox:' + video.path) : null
  const [missingLocal, setMissingLocal] = useState(false)
  /** Lokale Kopie fehlt, Video läuft aus dem Dropbox-Backup */
  /** Video liegt nur auf diesem Gerät (nicht in Dropbox) */
  const [noBackup, setNoBackup] = useState(false)
  const [backingUp, setBackingUp] = useState<number | null>(null)
  const [fallback, setFallback] = useState<{ path: string; link: string; kind: 'backup' | 'dropbox' } | null>(null)
  const projectRef = useRef(project)
  projectRef.current = project

  // ---------- Speichern: alle Änderungen laufen über update(), gespeichert wird gebündelt ----------
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle')
  const saveTimer = useRef<number | undefined>(undefined)
  const saveChain = useRef<Promise<unknown>>(Promise.resolve())
  const doSave = useCallback(() => {
    saveTimer.current = undefined
    const snapshot = projectRef.current
    if (!snapshot) return
    saveChain.current = saveChain.current
      .then(() => saveProject(snapshot))
      .then(() => !saveTimer.current && setSaveState('saved'))
      .catch(() => setSaveState('error'))
  }, [])
  const update = useCallback(
    (fn: (p: Project) => Project, immediate = false) => {
      const cur = projectRef.current
      if (!cur) return
      const next = fn(cur)
      projectRef.current = next
      setProject(next)
      setSaveState('saving')
      clearTimeout(saveTimer.current)
      saveTimer.current = window.setTimeout(doSave, immediate ? 0 : 800)
    },
    [doSave],
  )
  // ausstehende Änderungen beim Verlassen sofort speichern
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (saveTimer.current) {
        doSave()
        e.preventDefault()
      }
    }
    window.addEventListener('beforeunload', warn)
    return () => {
      window.removeEventListener('beforeunload', warn)
      if (saveTimer.current) {
        clearTimeout(saveTimer.current)
        doSave()
      }
    }
  }, [doSave])

  /** Dropbox-Pfad des Originals merken (z. B. nachdem die Dropbox-App es im Hintergrund hochgeladen hat). */
  const rememberBackup = useCallback(
    (path: string) => {
      if (!projectRef.current?.video || projectRef.current.video.path === path) return
      update((p) => ({ ...p, video: { ...p.video!, path } }), true)
    },
    [update],
  )

  const fetchLink = useCallback(async () => {
    const v = projectRef.current?.video
    if (!videoRef || !v) return
    setVideoError(null)
    setMissingLocal(false)
    setFallback(null)
    setNoBackup(false)
    const offlineMsg = `Das Video „${v.name}“ liegt nicht auf diesem Gerät und ist ohne Internet nicht verfügbar. Sobald wieder Internet da ist, kannst du es hier auf dem Gerät speichern.`
    // Liegt das Video schon auf diesem Gerät (egal ob als lokales Video oder als Kopie aus Dropbox)?
    const local = await getVideoFileFor(v)
    if (local && !videoRef.startsWith('local:')) {
      setSrc(URL.createObjectURL(local))
      return
    }
    if (videoRef.startsWith('local:')) {
      const file = local
      if (file) {
        setSrc(URL.createObjectURL(file))
        // im Hintergrund prüfen, ob das Original auch in Dropbox liegt
        if (!v.path)
          findDropboxCopy(v.name, v.size)
            .then((c) => (c ? rememberBackup(c.path_display) : setNoBackup(true)))
            .catch(() => {})
        return
      }
      // lokale Kopie fehlt → Backup in Dropbox suchen
      try {
        const copy = v.path ? { path_display: v.path } : await findDropboxCopy(v.name, v.size)
        if (copy) {
          const link = await dbx.temporaryLink(copy.path_display)
          setFallback({ path: copy.path_display, link, kind: 'backup' })
          setSrc(link)
          rememberBackup(copy.path_display)
          return
        }
      } catch (e) {
        if (e instanceof dbx.OfflineError) {
          setVideoError(offlineMsg)
          return
        }
        /* kein Backup erreichbar */
      }
      setMissingLocal(true)
      return
    }
    try {
      const link = await dbx.temporaryLink(videoRef.slice(8))
      setSrc(link)
      if (localVideosSupported()) setFallback({ path: videoRef.slice(8), link, kind: 'dropbox' })
    } catch (e) {
      if (e instanceof dbx.OfflineError) return setVideoError(offlineMsg)
      const msg = (e as Error).message
      setVideoError(msg.includes('not_found') ? 'Das Video wurde in Dropbox nicht gefunden (verschoben oder gelöscht?).' : msg)
    }
  }, [videoRef, rememberBackup])

  useEffect(() => {
    linkRetries.current = 0
    setSrc(null)
    fetchLink()
  }, [fetchLink])

  // Objekt-URLs lokaler Videos wieder freigeben
  useEffect(() => () => {
    if (src?.startsWith('blob:')) URL.revokeObjectURL(src)
  }, [src])

  const [readding, setReadding] = useState<number | null>(null)
  async function storeLocally(source: File | { link: string; path: string }) {
    const p = projectRef.current
    if (!p?.video) return
    setVideoError(null)
    setReadding(0)
    try {
      const v =
        source instanceof File
          ? await importLocalVideo(source, setReadding)
          : await importLocalVideoFromUrl(source.link, p.video.name, p.video.size, setReadding)
      const path = source instanceof File ? p.video.path : source.path
      update((cur) => ({ ...cur, video: { source: 'local', localId: v.id, name: v.name, size: v.size, path } }), true)
      if (!(source instanceof File)) setFallback(null)
    } catch (e) {
      setVideoError((e as Error).message)
    } finally {
      setReadding(null)
    }
  }

  // ---------- Tagging ----------
  const apiRef = useRef<PlayerApi | null>(null)
  const [duration, setDuration] = useState(0)
  const [boards, setBoards] = useState<Board[]>([])
  const [players, setPlayers] = useState<Player[]>([])
  const [activeTagId, setActiveTagId] = useState<string | null>(null)
  const assignTimer = useRef<number | undefined>(undefined)

  useEffect(() => {
    listBoards()
      .then(setBoards)
      .catch(() => setBoards([]))
    loadSquad()
      .then((s) => setPlayers([...s.players].sort((a, b) => (a.number ?? 999) - (b.number ?? 999))))
      .catch(() => setPlayers([]))
  }, [])

  const board = useMemo(() => boards.find((b) => b.id === project?.boardId) ?? boards[0] ?? null, [boards, project?.boardId])
  const tags = useMemo(() => project?.tags ?? [], [project?.tags])
  const activeTag = tags.find((t) => t.id === activeTagId) ?? null
  const categoryOrder = useMemo(() => board?.categories.map((c) => ({ name: c.name, color: c.color })) ?? [], [board])

  /** Spielerauswahl nach einem neuen Tag schließt sich nach 8 s Inaktivität von selbst. */
  const armAssignTimeout = useCallback(() => {
    clearTimeout(assignTimer.current)
    assignTimer.current = window.setTimeout(() => setActiveTagId(null), 8000)
  }, [])

  const onTag = useCallback(
    (a: BoardAction, c: BoardCategory) => {
      const api = apiRef.current
      if (!api) return
      const t = api.getTime()
      const dur = api.getDuration() || Infinity
      const tag: Tag = {
        id: newId(),
        actionId: a.id,
        name: a.name,
        category: c.name,
        color: c.color,
        time: t,
        start: Math.max(0, t - a.pre),
        end: Math.min(dur, t + a.post),
        players: [],
        createdAt: new Date().toISOString(),
      }
      update((p) => ({ ...p, tags: [...(p.tags ?? []), tag] }))
      setActiveTagId(tag.id)
      armAssignTimeout()
    },
    [update, armAssignTimeout],
  )

  const togglePlayer = (playerId: string) => {
    if (!activeTagId) return
    update((p) => ({
      ...p,
      tags: (p.tags ?? []).map((t) =>
        t.id === activeTagId ? { ...t, players: t.players.includes(playerId) ? t.players.filter((x) => x !== playerId) : [...t.players, playerId] } : t,
      ),
    }))
    if (assignTimer.current) armAssignTimeout()
  }

  const selectTag = (t: Tag) => {
    clearTimeout(assignTimer.current)
    assignTimer.current = undefined
    setActiveTagId(t.id)
    apiRef.current?.seek(t.start)
  }

  const deleteTag = (id: string) => {
    if (activeTagId === id) setActiveTagId(null)
    update((p) => ({ ...p, tags: (p.tags ?? []).filter((t) => t.id !== id) }))
  }

  if (error)
    return (
      <div className="page">
        <a href="#/projekte" className="back">
          <Icon name="back" size={16} /> Projekte
        </a>
        <div className="alert err">{error}</div>
      </div>
    )
  if (!project) return <div className="page muted">Lade Projekt …</div>

  return (
    <div className={'analyse' + (focus ? ' focus' : '')}>
      <header className="analyse-head">
        <a href="#/projekte" className="icon-btn" aria-label="Zurück zu den Projekten">
          <Icon name="back" />
        </a>
        <div className="analyse-title">
          <div className="eyebrow">{fmtDate(project.date)}</div>
          <h1>
            {project.home} <span className="score">{project.score ? `${project.score.home} : ${project.score.away}` : '–'}</span> {project.away}
          </h1>
        </div>
        <span className={'save-state ' + saveState} role="status">
          {saveState === 'saving' && 'Speichere …'}
          {saveState === 'saved' && (
            <>
              <Icon name="check" size={14} /> Gespeichert
            </>
          )}
          {saveState === 'error' && 'Speichern fehlgeschlagen'}
        </span>
        <a className={'btn ghost' + (focus ? ' small' : '')} href={`#/szenen/${encodeURIComponent(projectId)}`} title="Szenen dieses Spiels in der Bibliothek ansehen">
          <Icon name="scenes" size={16} /> Szenen
        </a>
        <button
          className={'btn ghost' + (focus ? ' small' : '')}
          onClick={() => setFocus((f) => !f)}
          title={focus ? 'Menü, Szenenliste und Notizen wieder einblenden' : 'Nur Video und Tagging-Board zeigen'}
        >
          <Icon name={focus ? 'sidebar' : 'focus'} size={16} /> {focus ? 'Normale Ansicht' : 'Tagging-Modus'}
        </button>
        {!focus && (
          <button className="btn ghost" onClick={() => setEditing(true)}>
            <Icon name="edit" size={16} /> Spiel bearbeiten
          </button>
        )}
      </header>

      <div className="analyse-body">
        <section className="analyse-video" aria-label="Video">
          {!project.video && (
            <div className="video-empty">
              <Icon name="video" size={32} />
              <p>Diesem Spiel ist noch kein Video zugeordnet.</p>
              <button className="btn primary" onClick={() => setEditing(true)}>
                Video zuordnen
              </button>
            </div>
          )}
          {project.video && videoError && (
            <div className="video-empty">
              <p className="err-text">{videoError}</p>
              <div className="row">
                <button className="btn ghost" onClick={fetchLink}>
                  Erneut versuchen
                </button>
                <button className="btn primary" onClick={() => setEditing(true)}>
                  Anderes Video wählen
                </button>
              </div>
            </div>
          )}
          {project.video && missingLocal && (
            <div className="video-empty">
              <Icon name="video" size={32} />
              <p>
                Das Video „{project.video.name}“ liegt nicht auf diesem Gerät und ist (noch) nicht in Dropbox gesichert.
                <br />
                Am einfachsten: Auf dem Gerät, auf dem du das Video hinzugefügt hast, unter „Lokale Videos“ auf „In Dropbox sichern“ klicken – danach ist es hier automatisch da.
                <br />
                Oder hier die Originaldatei auswählen – Tags und Zeichnungen bleiben erhalten.
              </p>
              {readding !== null ? (
                <div className="bar" style={{ width: 240 }}>
                  <div style={{ width: `${readding * 100}%` }} />
                </div>
              ) : (
                <label className="btn primary file-input">
                  Video auswählen …
                  <input type="file" accept="video/*" onChange={(e) => e.target.files?.[0] && storeLocally(e.target.files[0])} />
                </label>
              )}
            </div>
          )}
          {project.video && !videoError && !missingLocal && !src && <div className="video-empty muted">Lade Video …</div>}
          {noBackup && !project.video?.path && (
            <div className="banner">
              <Icon name="dropbox" size={18} />
              <span className="grow">
                {backingUp !== null
                  ? `Sichere das Video in Dropbox … ${Math.round(backingUp * 100)} % – bitte dieses Fenster offen lassen.`
                  : 'Dieses Video liegt nur auf diesem Gerät. Damit du es auch auf anderen Geräten (z. B. Arbeits-PC oder iPad) nutzen kannst, sichere es in Dropbox.'}
              </span>
              {backingUp === null && (
                <>
                  <button
                    className="btn primary small"
                    onClick={async () => {
                      const v = projectRef.current?.video
                      if (!v) return
                      setBackingUp(0)
                      const warn = (e: BeforeUnloadEvent) => e.preventDefault()
                      window.addEventListener('beforeunload', warn)
                      try {
                        const path = await backupVideo(v, setBackingUp)
                        rememberBackup(path)
                        setNoBackup(false)
                      } catch (e) {
                        setVideoError('Sichern in Dropbox fehlgeschlagen: ' + (e as Error).message)
                      } finally {
                        window.removeEventListener('beforeunload', warn)
                        setBackingUp(null)
                      }
                    }}
                  >
                    In Dropbox sichern
                  </button>
                  <button className="icon-btn" onClick={() => setNoBackup(false)} aria-label="Hinweis ausblenden" title="Hinweis ausblenden">
                    <Icon name="close" size={16} />
                  </button>
                </>
              )}
            </div>
          )}
          {fallback && (
            <div className="banner">
              <Icon name="dropbox" size={18} />
              <span className="grow">
                {fallback.kind === 'backup'
                  ? 'Das Video liegt nicht auf diesem Gerät – es läuft gerade aus deinem Dropbox-Backup.'
                  : 'Das Video läuft gerade aus Dropbox. Auf dem Gerät gespeichert geht alles schneller und auch ohne Internet.'}
                {readding !== null && ` Speichere auf dem Gerät … ${Math.round(readding * 100)} %`}
              </span>
              {readding === null && (
                <button className="btn primary small" onClick={() => storeLocally(fallback)}>
                  Auf diesem Gerät speichern
                </button>
              )}
              {readding === null && fallback.kind === 'dropbox' && (
                <button className="icon-btn" onClick={() => setFallback(null)} aria-label="Hinweis ausblenden" title="Hinweis ausblenden">
                  <Icon name="close" size={16} />
                </button>
              )}
            </div>
          )}
          {src && (
            <VideoPlayer
              src={src}
              remote={!src.startsWith('blob:')}
              apiRef={apiRef}
              onDuration={setDuration}
              below={
                <TagTimeline
                  tags={tags}
                  categoryOrder={categoryOrder}
                  duration={duration}
                  apiRef={apiRef}
                  selectedId={activeTagId}
                  onSelect={selectTag}
                />
              }
              onSourceError={() => {
                // Abgelaufener Link: einmal neu holen, danach Fehler anzeigen
                if (!src.startsWith('blob:') && linkRetries.current++ < 1) fetchLink()
                else setVideoError('Das Video kann nicht abgespielt werden (Format oder Verbindung).')
              }}
            />
          )}
          {!focus && <p className="shortcuts muted">
            <kbd>Leertaste</kbd> Start/Pause · <kbd>←</kbd> <kbd>→</kbd> 5 s · <kbd>Shift</kbd>+<kbd>←</kbd> <kbd>→</kbd> 1 s · <kbd>,</kbd> <kbd>.</kbd> Einzelbild ·{' '}
            <kbd>F</kbd> Vollbild · <kbd>M</kbd> Ton
          </p>}
        </section>

        <aside className="analyse-side">
          <TaggingPanel
            boards={boards}
            board={board}
            onBoardChange={(id) => update((p) => ({ ...p, boardId: id }), true)}
            players={players}
            tags={tags}
            activeTag={activeTag}
            onTag={onTag}
            onTogglePlayer={togglePlayer}
            onSelectTag={selectTag}
            onDeleteTag={deleteTag}
            onCloseAssign={() => {
              clearTimeout(assignTimer.current)
              setActiveTagId(null)
            }}
          />
          {!focus && <NotesCard notes={project.notes} onChange={(notes) => update((p) => ({ ...p, notes }))} />}
        </aside>
      </div>

      {editing && (
        <ProjectDialog
          project={project}
          onClose={() => setEditing(false)}
          onSaved={(p) => {
            setEditing(false)
            // Dialog hat gespeichert; aktuelle Tags behalten
            update((cur) => ({ ...p, tags: cur.tags, boardId: cur.boardId, notes: cur.notes }), true)
          }}
        />
      )}
    </div>
  )
}

function NotesCard({ notes, onChange }: { notes: string; onChange: (n: string) => void }) {
  return (
    <section className="side-card">
      <div className="side-head">
        <h2>Notizen</h2>
      </div>
      <textarea className="notes-input" value={notes} onChange={(e) => onChange(e.target.value)} placeholder="Beobachtungen zum Spiel …" rows={6} aria-label="Notizen zum Spiel" />
    </section>
  )
}
