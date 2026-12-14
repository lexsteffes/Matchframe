import { useCallback, useEffect, useState } from 'react'
import { Icon } from '../components/Icon'
import { fmtBytes, fmtDate } from '../lib/format'
import { deleteLocalVideo, lastUsed, listLocalVideos, localVideosSupported, storageEstimate, type LocalVideo } from '../lib/localVideos'
import { listProjects, listVideos, saveProject, type Project } from '../lib/store'
import { getBackupStatus, onBackupStatus } from '../lib/videoBackup'
import { backupVideo } from '../lib/videoSource'

const OLD_DAYS = 28
const DAY = 86_400_000

interface Row {
  v: LocalVideo
  games: Project[]
  /** in Dropbox gesichert? null = unbekannt (offline) */
  backed: boolean | null
  used: number
}

/** Übersicht der lokal gespeicherten Spielvideos: Speicherbedarf, Sicherung in Dropbox, Platz freigeben. */
export function StorageView() {
  const [rows, setRows] = useState<Row[] | null>(null)
  const [est, setEst] = useState<{ usage: number; quota: number } | null>(null)
  const [busy, setBusy] = useState(false)
  const [uploading, setUploading] = useState<{ id: string; progress: number } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [bs, setBs] = useState(getBackupStatus)
  useEffect(() => onBackupStatus(setBs), [])

  const backup = async (r: Row) => {
    setError(null)
    setUploading({ id: r.v.id, progress: 0 })
    const warn = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener('beforeunload', warn)
    try {
      const path = await backupVideo({ source: 'local', localId: r.v.id, name: r.v.name, size: r.v.size }, (p) => setUploading({ id: r.v.id, progress: p }))
      for (const g of r.games) if (g.video && !g.video.path) await saveProject({ ...g, video: { ...g.video, path } })
    } catch (e) {
      setError('Sichern in Dropbox fehlgeschlagen: ' + (e as Error).message)
    } finally {
      window.removeEventListener('beforeunload', warn)
      setUploading(null)
      load()
    }
  }

  const load = useCallback(async () => {
    const [videos, projects] = await Promise.all([listLocalVideos(), listProjects().catch(() => [] as Project[])])
    const inDropbox = await listVideos().catch(() => null)
    setRows(
      videos
        .map((v) => {
          const games = projects.filter((p) => p.video && (p.video.localId === v.id || (p.video.name === v.name && p.video.size === v.size)))
          const known = games.some((p) => !!p.video?.path)
          const found = inDropbox ? inDropbox.some((e) => e.name.toLowerCase() === v.name.toLowerCase() && e.size === v.size) : null
          const backed = known ? true : found
          return { v, games, backed, used: lastUsed(v.id) ?? Date.parse(v.importedAt) }
        })
        .sort((a, b) => b.used - a.used),
    )
    setEst(await storageEstimate())
  }, [])

  useEffect(() => {
    load()
  }, [load])
  // automatische Sicherung fertig → Liste aktualisieren
  useEffect(() => {
    if (!bs.current) load()
  }, [bs.current, load])

  const old = (rows ?? []).filter((r) => r.backed === true && Date.now() - r.used > OLD_DAYS * DAY)
  const oldBytes = old.reduce((s, r) => s + r.v.size, 0)

  const remove = async (list: Row[]) => {
    setBusy(true)
    try {
      for (const r of list) await deleteLocalVideo(r.v.id)
    } finally {
      setBusy(false)
      load()
    }
  }

  return (
    <div className="page narrow">
      <header className="page-head">
        <div>
          <h1>Lokale Videos</h1>
          <p className="muted">
            Spielvideos, die auf diesem Gerät im Speicher von Matchframe liegen – damit geht alles schneller und auch ohne Internet. Tags, Zeichnungen und
            Playlists liegen in Dropbox und sind davon nicht betroffen.
          </p>
        </div>
      </header>

      {error && <div className="alert err">{error}</div>}
      {!localVideosSupported() && <div className="alert err">Dieser Browser unterstützt keinen lokalen Videospeicher (z. B. im privaten Fenster).</div>}

      {est && est.quota > 0 && (
        <section className="panel">
          <div className="row between">
            <span>Belegt</span>
            <span className="muted">
              {fmtBytes(est.usage)} von {fmtBytes(est.quota)}
            </span>
          </div>
          <div className="bar">
            <div style={{ width: `${Math.min(100, (est.usage / est.quota) * 100)}%` }} />
          </div>
        </section>
      )}

      {rows && rows.length > 0 && (
        <section className="panel free-space">
          <div className="grow">
            <strong>Platz freigeben</strong>
            <p className="muted small">
              {old.length
                ? `${old.length} Video${old.length === 1 ? '' : 's'} ${old.length === 1 ? 'ist' : 'sind'} in Dropbox gesichert und wurde${old.length === 1 ? '' : 'n'} seit über 4 Wochen nicht benutzt (${fmtBytes(oldBytes)}).`
                : 'Keine gesicherten Videos, die seit über 4 Wochen nicht benutzt wurden.'}{' '}
              Entfernte Videos lassen sich jederzeit aus Dropbox wieder auf das Gerät holen.
            </p>
          </div>
          <button
            className="btn primary"
            disabled={!old.length || busy}
            onClick={() => {
              if (!confirm(`${old.length} Video${old.length === 1 ? '' : 's'} (${fmtBytes(oldBytes)}) von diesem Gerät entfernen?\n\nSie bleiben in Dropbox gesichert. Tags und Zeichnungen bleiben erhalten.`)) return
              remove(old)
            }}
          >
            {busy ? 'Entferne …' : 'Vom Gerät entfernen'}
          </button>
        </section>
      )}

      <section className="panel">
        {rows === null && <p className="muted">Lade …</p>}
        {rows?.length === 0 && <p className="muted">Keine lokalen Videos. Füge ein Video beim Anlegen eines Spiels hinzu oder speichere es in der Analyse auf diesem Gerät.</p>}
        <ul className="player-list">
          {rows?.map((r) => {
            const days = Math.floor((Date.now() - r.used) / DAY)
            return (
              <li key={r.v.id} className="storage-row">
                <Icon name="video" size={16} />
                <span className="grow storage-main">
                  <span className="ellipsis">{r.games.length ? r.games.map((g) => `${g.home} – ${g.away}`).join(', ') : r.v.name}</span>
                  <span className="muted small ellipsis">
                    {r.games.length ? `${fmtDate(r.games[0].date)} · ${r.v.name}` : 'Keinem Spiel zugeordnet'} · {days === 0 ? 'heute benutzt' : `vor ${days} Tag${days === 1 ? '' : 'en'} benutzt`}
                  </span>
                </span>
                <span className={'backup ' + (r.backed === true ? 'ok' : r.backed === false ? 'no' : 'unknown')} title={r.backed === false ? 'Liegt nur auf diesem Gerät – beim Entfernen ginge das Video verloren, wenn du das Original nicht mehr hast.' : undefined}>
                  {r.backed === true ? 'In Dropbox gesichert' : r.backed === false ? 'Nur auf diesem Gerät' : 'Sicherung unbekannt (offline)'}
                </span>
                {r.backed === false &&
                  (uploading?.id === r.v.id || bs.current === r.v.name ? (
                    <span className="up-progress" title="Bitte dieses Fenster offen lassen">
                      <span className="bar">
                        <span style={{ width: `${(uploading?.progress ?? bs.progress) * 100}%` }} />
                      </span>
                      {Math.round((uploading?.progress ?? bs.progress) * 100)} %
                    </span>
                  ) : (
                    <button className="btn ghost small" disabled={!!uploading || !!bs.current} onClick={() => backup(r)} title="Video nach Dropbox hochladen, damit es auf allen Geräten verfügbar ist">
                      <Icon name="upload" size={14} /> In Dropbox sichern
                    </button>
                  ))}
                <span className="muted nowrap">{fmtBytes(r.v.size)}</span>
                <button
                  className="icon-btn"
                  aria-label={`${r.v.name} vom Gerät entfernen`}
                  title="Vom Gerät entfernen"
                  disabled={busy}
                  onClick={async () => {
                    const warn =
                      r.backed === true
                        ? 'Es bleibt in Dropbox gesichert und lässt sich jederzeit wieder auf das Gerät holen.'
                        : 'Achtung: Für dieses Video ist keine Sicherung in Dropbox bekannt. Ohne Originaldatei lässt es sich dann nicht mehr abspielen.'
                    if (!confirm(`„${r.v.name}“ von diesem Gerät entfernen?\n\n${warn}`)) return
                    remove([r])
                  }}
                >
                  <Icon name="trash" size={16} />
                </button>
              </li>
            )
          })}
        </ul>
      </section>
    </div>
  )
}
