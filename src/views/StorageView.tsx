import { useCallback, useEffect, useState } from 'react'
import { Icon } from '../components/Icon'
import { fmtBytes } from '../lib/format'
import { deleteLocalVideo, listLocalVideos, localVideosSupported, storageEstimate, type LocalVideo } from '../lib/localVideos'

/** Übersicht der lokal gespeicherten Spielvideos mit Speicherbedarf. */
export function StorageView() {
  const [videos, setVideos] = useState<LocalVideo[] | null>(null)
  const [est, setEst] = useState<{ usage: number; quota: number } | null>(null)

  const load = useCallback(async () => {
    setVideos(await listLocalVideos())
    setEst(await storageEstimate())
  }, [])

  useEffect(() => {
    load()
  }, [load])

  return (
    <div className="page narrow">
      <header className="page-head">
        <div>
          <h1>Lokale Videos</h1>
          <p className="muted">Spielvideos, die auf diesem Mac im Speicher von Matchframe liegen. Deine Originaldateien sind davon nicht betroffen.</p>
        </div>
      </header>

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

      <section className="panel">
        {videos === null && <p className="muted">Lade …</p>}
        {videos?.length === 0 && <p className="muted">Keine lokalen Videos. Füge ein Video beim Anlegen oder Bearbeiten eines Spiels hinzu.</p>}
        <ul className="player-list">
          {videos?.map((v) => (
            <li key={v.id} className="storage-row">
              <Icon name="video" size={16} />
              <span className="ellipsis grow">{v.name}</span>
              <span className="muted">{fmtBytes(v.size)}</span>
              <button
                className="icon-btn"
                aria-label={`${v.name} vom Mac entfernen`}
                onClick={async () => {
                  if (!confirm(`„${v.name}“ aus dem lokalen Speicher entfernen?\n\nProjekte, die dieses Video nutzen, fragen beim nächsten Öffnen nach der Originaldatei.`)) return
                  await deleteLocalVideo(v.id)
                  load()
                }}
              >
                <Icon name="trash" size={16} />
              </button>
            </li>
          ))}
        </ul>
      </section>
    </div>
  )
}
