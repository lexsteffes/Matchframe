import { useCallback, useEffect, useRef, useState } from 'react'
import { Icon } from '../components/Icon'
import { VideoPlayer } from '../components/VideoPlayer'
import * as dbx from '../lib/dropbox'
import { fmtDate } from '../lib/format'
import { getLocalVideoFile, importLocalVideo } from '../lib/localVideos'
import { loadProject, saveProject, type Project } from '../lib/store'
import { ProjectDialog } from './ProjectDialog'

export function AnalyseView({ projectId }: { projectId: string }) {
  const [project, setProject] = useState<Project | null>(null)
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

  const fetchLink = useCallback(async () => {
    if (!videoRef) return
    setVideoError(null)
    setMissingLocal(false)
    if (videoRef.startsWith('local:')) {
      const file = await getLocalVideoFile(videoRef.slice(6))
      if (file) setSrc(URL.createObjectURL(file))
      else setMissingLocal(true)
      return
    }
    try {
      setSrc(await dbx.temporaryLink(videoRef.slice(8)))
    } catch (e) {
      const msg = (e as Error).message
      setVideoError(msg.includes('not_found') ? 'Das Video wurde in Dropbox nicht gefunden (verschoben oder gelöscht?).' : msg)
    }
  }, [videoRef])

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
  async function readdLocal(file: File) {
    if (!project) return
    setVideoError(null)
    setReadding(0)
    try {
      const v = await importLocalVideo(file, setReadding)
      setProject(await saveProject({ ...project, video: { source: 'local', localId: v.id, name: v.name, size: v.size } }))
    } catch (e) {
      setVideoError((e as Error).message)
    } finally {
      setReadding(null)
    }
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
    <div className="analyse">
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
        <button className="btn ghost" onClick={() => setEditing(true)}>
          <Icon name="edit" size={16} /> Spiel bearbeiten
        </button>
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
                Das Video „{project.video.name}“ ist auf diesem Mac nicht (mehr) im Matchframe-Speicher.
                <br />
                Wähle die Originaldatei erneut aus – Tags und Notizen bleiben erhalten.
              </p>
              {readding !== null ? (
                <div className="bar" style={{ width: 240 }}>
                  <div style={{ width: `${readding * 100}%` }} />
                </div>
              ) : (
                <label className="btn primary file-input">
                  Video vom Mac auswählen …
                  <input type="file" accept="video/*" onChange={(e) => e.target.files?.[0] && readdLocal(e.target.files[0])} />
                </label>
              )}
            </div>
          )}
          {project.video && !videoError && !missingLocal && !src && <div className="video-empty muted">Lade Video …</div>}
          {src && (
            <VideoPlayer
              src={src}
              remote={!isLocal}
              onSourceError={() => {
                // Abgelaufener Link: einmal neu holen, danach Fehler anzeigen
                if (!isLocal && linkRetries.current++ < 1) fetchLink()
                else setVideoError('Das Video kann nicht abgespielt werden (Format oder Verbindung).')
              }}
            />
          )}
          <p className="shortcuts muted">
            <kbd>Leertaste</kbd> Start/Pause · <kbd>←</kbd> <kbd>→</kbd> 5 s · <kbd>Shift</kbd>+<kbd>←</kbd> <kbd>→</kbd> 1 s · <kbd>,</kbd> <kbd>.</kbd> Einzelbild ·{' '}
            <kbd>F</kbd> Vollbild · <kbd>M</kbd> Ton
          </p>
        </section>

        <aside className="analyse-side">
          <section className="side-card soon-card">
            <div className="side-head">
              <h2>Tagging-Board</h2>
              <span className="pill">Meilenstein 2</span>
            </div>
            <p className="muted">Hier taggst du bald Aktionen per Klick oder Tastenkürzel, z. B. Spielaufbau, Pressing, Ecke, und ordnest Spieler zu.</p>
            <div className="ghost-tags" aria-hidden="true">
              {['Spielaufbau', 'Konter', 'Pressing', 'Balleroberung', 'Ecke', 'Freistoß'].map((t) => (
                <span key={t}>{t}</span>
              ))}
            </div>
          </section>
          <NotesCard project={project} onSaved={setProject} />
        </aside>
      </div>

      {editing && (
        <ProjectDialog
          project={project}
          onClose={() => setEditing(false)}
          onSaved={(p) => {
            setEditing(false)
            setProject(p)
          }}
        />
      )}
    </div>
  )
}

function NotesCard({ project, onSaved }: { project: Project; onSaved: (p: Project) => void }) {
  const [notes, setNotes] = useState(project.notes)
  const [state, setState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle')
  const latest = useRef(project)
  latest.current = project

  useEffect(() => {
    if (notes === latest.current.notes) return
    setState('saving')
    const t = setTimeout(() => {
      saveProject({ ...latest.current, notes })
        .then((p) => {
          onSaved(p)
          setState('saved')
        })
        .catch(() => setState('error'))
    }, 1000)
    return () => clearTimeout(t)
  }, [notes, onSaved])

  return (
    <section className="side-card">
      <div className="side-head">
        <h2>Notizen</h2>
        <span className={'save-state ' + state} role="status">
          {state === 'saving' && 'Speichere …'}
          {state === 'saved' && 'Gespeichert'}
          {state === 'error' && 'Nicht gespeichert'}
        </span>
      </div>
      <textarea className="notes-input" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Beobachtungen zum Spiel …" rows={8} aria-label="Notizen zum Spiel" />
    </section>
  )
}
