import { useState, type FormEvent } from 'react'
import { Icon, Logo } from '../components/Icon'
import * as dbx from '../lib/dropbox'

export function ConnectView({ error, onConnected }: { error: string | null; onConnected: () => void }) {
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState(error)
  const isDockApp = window.matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true
  const [codeMode, setCodeMode] = useState(isDockApp)
  const [opened, setOpened] = useState(false)
  const [code, setCode] = useState('')

  async function submitCode(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setErr(null)
    try {
      await dbx.completeCodeLogin(code)
      onConnected()
    } catch (e2) {
      setErr((e2 as Error).message)
      setBusy(false)
    }
  }

  return (
    <div className="center-screen">
      <div className="connect-card">
        <div className="brand big">
          <Logo size={40} />
          <span>Matchframe</span>
        </div>
        <p className="lead">Videoanalyse für dein Team: Szenen taggen, filtern, zeichnen und als Clips exportieren.</p>
        <p className="muted">
          Matchframe speichert Projekte und Exporte in deiner Dropbox im Ordner <strong>Apps/Matchframe</strong>.
        </p>
        {err && <div className="alert err">{err}</div>}

        {!codeMode ? (
          <>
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
            <button className="link center" onClick={() => setCodeMode(true)}>
              Anmeldung klappt nicht? Mit Code anmelden
            </button>
          </>
        ) : (
          <form className="code-login" onSubmit={submitCode}>
            <ol>
              <li>
                <button
                  type="button"
                  className="btn primary"
                  onClick={() => {
                    dbx.startCodeLogin()
                    setOpened(true)
                  }}
                >
                  <Icon name="dropbox" /> Dropbox-Seite öffnen
                </button>
              </li>
              <li>Dort „Zulassen“ klicken und den angezeigten Code kopieren.</li>
              <li>
                <label className="field">
                  <span>Code hier einfügen</span>
                  <input value={code} onChange={(e) => setCode(e.target.value)} placeholder="Code von Dropbox" autoComplete="off" spellCheck={false} disabled={!opened} />
                </label>
              </li>
            </ol>
            <button className="btn primary lg" type="submit" disabled={!code.trim() || busy}>
              {busy ? 'Verbinde …' : 'Verbinden'}
            </button>
            {!isDockApp && (
              <button type="button" className="link center" onClick={() => setCodeMode(false)}>
                Zurück zur normalen Anmeldung
              </button>
            )}
          </form>
        )}
      </div>
    </div>
  )
}
