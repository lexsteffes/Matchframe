import { useEffect, useState, type FormEvent } from 'react'
import { Modal } from '../components/Modal'
import { VideoPicker } from '../components/VideoPicker'
import { todayIso } from '../lib/format'
import { loadSquad, projectFolderId, saveProject, type Project } from '../lib/store'
import { ensureBackups } from '../lib/videoBackup'

export function ProjectDialog({ project, onClose, onSaved }: { project?: Project; onClose: () => void; onSaved: (p: Project) => void }) {
  const [home, setHome] = useState(project?.home ?? '')
  const [away, setAway] = useState(project?.away ?? '')
  const [date, setDate] = useState(project?.date ?? todayIso())
  const [scoreHome, setScoreHome] = useState(project?.score?.home?.toString() ?? '')
  const [scoreAway, setScoreAway] = useState(project?.score?.away?.toString() ?? '')
  const [notes, setNotes] = useState(project?.notes ?? '')
  const [video, setVideo] = useState(project?.video)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // Bei neuen Spielen die eigene Mannschaft als Heimteam vorschlagen
  useEffect(() => {
    if (project) return
    loadSquad()
      .then((s) => s.teamName && setHome((h) => h || s.teamName))
      .catch(() => {})
  }, [project])

  async function submit(e: FormEvent) {
    e.preventDefault()
    setSaving(true)
    setError(null)
    const now = new Date().toISOString()
    const hasScore = scoreHome !== '' && scoreAway !== ''
    const base: Project = project ?? {
      version: 1,
      id: projectFolderId({ date, home, away }),
      home,
      away,
      date,
      notes: '',
      createdAt: now,
      updatedAt: now,
    }
    try {
      const saved = await saveProject({
        ...base,
        home: home.trim(),
        away: away.trim(),
        date,
        score: hasScore ? { home: Number(scoreHome), away: Number(scoreAway) } : undefined,
        notes,
        video,
      })
      onSaved(saved)
      if (saved.video?.source === 'local' && !saved.video.path) void ensureBackups()
    } catch (err) {
      setError((err as Error).message)
      setSaving(false)
    }
  }

  return (
    <Modal title={project ? 'Spiel bearbeiten' : 'Neues Spiel'} onClose={onClose} width={640}>
      <form className="form" onSubmit={submit}>
        <div className="form-row teams">
          <label className="field">
            <span>Heimteam</span>
            <input value={home} onChange={(e) => setHome(e.target.value)} required placeholder="z. B. SV Heimteam" />
          </label>
          <span className="vs" aria-hidden="true">
            –
          </span>
          <label className="field">
            <span>Gastteam</span>
            <input value={away} onChange={(e) => setAway(e.target.value)} required placeholder="z. B. FC Gast" />
          </label>
        </div>
        <div className="form-row">
          <label className="field">
            <span>Datum</span>
            <input type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
          </label>
          <fieldset className="field score">
            <legend>Ergebnis (optional)</legend>
            <div className="row">
              <input aria-label="Tore Heimteam" type="number" min={0} inputMode="numeric" value={scoreHome} onChange={(e) => setScoreHome(e.target.value)} />
              <span>:</span>
              <input aria-label="Tore Gastteam" type="number" min={0} inputMode="numeric" value={scoreAway} onChange={(e) => setScoreAway(e.target.value)} />
            </div>
          </fieldset>
        </div>
        <VideoPicker value={video} onChange={setVideo} />
        <label className="field">
          <span>Notizen</span>
          <textarea rows={4} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Allgemeine Beobachtungen zum Spiel …" />
        </label>
        {error && <div className="alert err">{error}</div>}
        <div className="form-actions">
          <button type="button" className="btn ghost" onClick={onClose}>
            Abbrechen
          </button>
          <button type="submit" className="btn primary" disabled={saving}>
            {saving ? 'Speichere …' : project ? 'Speichern' : 'Spiel anlegen'}
          </button>
        </div>
      </form>
    </Modal>
  )
}
