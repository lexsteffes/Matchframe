import { useState } from 'react'
import { Icon, Logo } from '../components/Icon'
import * as dbx from '../lib/dropbox'

export function ConnectView({ error }: { error: string | null }) {
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState(error)
  return (
    <div className="center-screen">
      <div className="connect-card">
        <div className="brand big">
          <Logo size={40} />
          <span>Matchframe</span>
        </div>
        <p className="lead">Videoanalyse für dein Team: Szenen taggen, filtern, zeichnen und als Clips exportieren.</p>
        <p className="muted">
          Matchframe speichert Projekte und Exporte in deiner Dropbox im Ordner <strong>Apps/Matchframe</strong>. Deine Videos verlassen
          deine Dropbox nicht.
        </p>
        {err && <div className="alert err">{err}</div>}
        <button
          className="btn primary lg"
          disabled={busy}
          onClick={() => {
            setBusy(true)
            dbx.startLogin().catch((e) => {
              setErr(e.message)
              setBusy(false)
            })
          }}
        >
          <Icon name="dropbox" />
          {busy ? 'Weiterleitung …' : 'Mit Dropbox verbinden'}
        </button>
      </div>
    </div>
  )
}
