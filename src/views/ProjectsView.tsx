import { useCallback, useEffect, useState } from 'react'
import { Icon } from '../components/Icon'
import { Modal } from '../components/Modal'
import { fmtDate } from '../lib/format'
import { navigate } from '../lib/router'
import { deleteProject, listProjects, type Project } from '../lib/store'
import { ProjectDialog } from './ProjectDialog'

export function ProjectsView() {
  const [projects, setProjects] = useState<Project[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [editing, setEditing] = useState<Project | 'new' | null>(null)
  const [deleting, setDeleting] = useState<Project | null>(null)
  const [query, setQuery] = useState('')

  const load = useCallback(async () => {
    setError(null)
    try {
      setProjects(await listProjects())
    } catch (e) {
      setError((e as Error).message)
    }
  }, [])

  useEffect(() => {
    load()
  }, [load])

  const q = query.trim().toLowerCase()
  const visible = projects?.filter((p) => !q || `${p.home} ${p.away} ${p.notes}`.toLowerCase().includes(q))

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1>Projekte</h1>
          <p className="muted">{projects ? `${projects.length} ${projects.length === 1 ? 'Spiel' : 'Spiele'}` : 'Lade …'}</p>
        </div>
        <div className="row wrap">
          <input className="search" type="search" placeholder="Suchen …" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Projekte durchsuchen" />
          <button className="btn primary" onClick={() => setEditing('new')}>
            <Icon name="plus" size={16} /> Neues Spiel
          </button>
        </div>
      </header>

      {error && (
        <div className="alert err">
          {error}{' '}
          <button className="link" onClick={load}>
            Erneut versuchen
          </button>
        </div>
      )}

      {projects === null && !error && (
        <div className="project-grid">
          {[0, 1, 2].map((i) => (
            <div key={i} className="project-card skeleton" />
          ))}
        </div>
      )}

      {projects?.length === 0 && (
        <div className="empty-state">
          <div className="empty-icon">
            <Icon name="video" size={28} />
          </div>
          <h2>Noch keine Spiele</h2>
          <p className="muted">Lege dein erstes Spiel an und ordne ihm ein Video aus Dropbox zu.</p>
          <button className="btn primary" onClick={() => setEditing('new')}>
            <Icon name="plus" size={16} /> Erstes Spiel anlegen
          </button>
        </div>
      )}

      {visible && visible.length > 0 && (
        <div className="project-grid">
          {visible.map((p) => (
            <article key={p.id} className="project-card">
              <a className="card-link" href={`#/projekt/${encodeURIComponent(p.id)}`} aria-label={`${p.home} gegen ${p.away} öffnen`} />
              <div className="card-top">
                <span className="muted small">
                  <Icon name="calendar" size={14} /> {fmtDate(p.date)}
                </span>
                <div className="card-actions">
                  <button className="icon-btn" onClick={() => setEditing(p)} aria-label="Bearbeiten">
                    <Icon name="edit" size={16} />
                  </button>
                  <button className="icon-btn" onClick={() => setDeleting(p)} aria-label="Löschen">
                    <Icon name="trash" size={16} />
                  </button>
                </div>
              </div>
              <div className="matchup">
                <span className="team">{p.home}</span>
                <span className="score">{p.score ? `${p.score.home} : ${p.score.away}` : '– : –'}</span>
                <span className="team right">{p.away}</span>
              </div>
              {p.notes && <p className="notes muted">{p.notes}</p>}
              <div className="card-foot">
                {p.video ? (
                  <span className="chip">
                    <Icon name={p.video.source === 'local' ? 'video' : 'dropbox'} size={14} /> <span className="ellipsis">{p.video.name}</span>
                  </span>
                ) : (
                  <span className="chip warn">Kein Video zugeordnet</span>
                )}
              </div>
            </article>
          ))}
        </div>
      )}

      {visible?.length === 0 && projects && projects.length > 0 && <p className="muted">Keine Spiele zu „{query}“ gefunden.</p>}

      {editing && (
        <ProjectDialog
          project={editing === 'new' ? undefined : editing}
          onClose={() => setEditing(null)}
          onSaved={(p) => {
            const isNew = editing === 'new'
            setEditing(null)
            if (isNew) navigate(`/projekt/${encodeURIComponent(p.id)}`)
            else load()
          }}
        />
      )}

      {deleting && (
        <ConfirmDelete
          project={deleting}
          onClose={() => setDeleting(null)}
          onDone={() => {
            setDeleting(null)
            load()
          }}
        />
      )}
    </div>
  )
}

function ConfirmDelete({ project, onClose, onDone }: { project: Project; onClose: () => void; onDone: () => void }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  return (
    <Modal title="Spiel löschen?" onClose={onClose} width={460}>
      <p>
        <strong>
          {project.home} – {project.away}
        </strong>{' '}
        ({fmtDate(project.date)}) wird mit allen Tags und Notizen gelöscht.
      </p>
      <p className="muted">Das Video selbst bleibt in deiner Dropbox erhalten.</p>
      {error && <div className="alert err">{error}</div>}
      <div className="form-actions">
        <button className="btn ghost" onClick={onClose}>
          Abbrechen
        </button>
        <button
          className="btn danger"
          disabled={busy}
          onClick={async () => {
            setBusy(true)
            try {
              await deleteProject(project.id)
              onDone()
            } catch (e) {
              setError((e as Error).message)
              setBusy(false)
            }
          }}
        >
          {busy ? 'Lösche …' : 'Löschen'}
        </button>
      </div>
    </Modal>
  )
}
