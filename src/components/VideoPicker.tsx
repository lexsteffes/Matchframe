import { useCallback, useEffect, useState } from 'react'
import type * as dbx from '../lib/dropbox'
import { fmtBytes } from '../lib/format'
import { importLocalVideo, listLocalVideos, localVideosSupported, type LocalVideo } from '../lib/localVideos'
import { listVideos, videoKey, type ProjectVideo } from '../lib/store'
import { Icon } from './Icon'

/**
 * Spielvideo wählen:
 * - vom Mac hinzufügen → wird lokal in Matchframe kopiert (schnell, kein Upload)
 * - oder ein Video nehmen, das schon in Dropbox (Apps/Matchframe) liegt
 */
export function VideoPicker({ value, onChange }: { value?: ProjectVideo; onChange: (v: ProjectVideo | undefined) => void }) {
  const [local, setLocal] = useState<LocalVideo[] | null>(null)
  const [remote, setRemote] = useState<dbx.DropboxEntry[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [importing, setImporting] = useState<{ name: string; progress: number } | null>(null)

  const refresh = useCallback(async () => {
    setError(null)
    listLocalVideos()
      .then(setLocal)
      .catch(() => setLocal([]))
    listVideos()
      .then(setRemote)
      .catch((e) => {
        setRemote([])
        setError('Dropbox-Videos konnten nicht geladen werden: ' + (e as Error).message)
      })
  }, [])

  useEffect(() => {
    refresh()
  }, [refresh])

  async function addFromMac(file: File) {
    setError(null)
    setImporting({ name: file.name, progress: 0 })
    try {
      const v = await importLocalVideo(file, (p) => setImporting({ name: file.name, progress: p }))
      onChange({ source: 'local', localId: v.id, name: v.name, size: v.size })
      setLocal(await listLocalVideos())
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setImporting(null)
    }
  }

  const selectedKey = value ? videoKey(value) : null
  const option = (key: string, label: string, size: number, icon: string, pick: () => ProjectVideo) => {
    const selected = key === selectedKey
    return (
      <li key={key}>
        <button
          type="button"
          role="option"
          aria-selected={selected}
          className={'pick' + (selected ? ' selected' : '')}
          onClick={() => onChange(selected ? undefined : pick())}
        >
          <Icon name={selected ? 'check' : icon} size={16} />
          <span className="pick-name">{label}</span>
          <span className="muted">{fmtBytes(size)}</span>
        </button>
      </li>
    )
  }

  return (
    <div className="video-picker">
      <div className="row between">
        <span className="label">Spielvideo</span>
        <button type="button" className="btn ghost small" onClick={refresh}>
          <Icon name="refresh" size={14} /> Aktualisieren
        </button>
      </div>

      {importing ? (
        <div className="upload">
          <div className="row between">
            <span className="ellipsis">Füge „{importing.name}“ hinzu …</span>
            <span className="muted">{Math.round(importing.progress * 100)} %</span>
          </div>
          <div className="bar">
            <div style={{ width: `${importing.progress * 100}%` }} />
          </div>
          <span className="muted small">Das Video wird lokal kopiert – kein Upload, dauert meist unter einer Minute.</span>
        </div>
      ) : (
        <label className={'btn primary-soft file-input' + (localVideosSupported() ? '' : ' disabled')}>
          <Icon name="plus" size={16} /> Video von diesem Gerät hinzufügen …
          <input type="file" accept="video/*" disabled={!localVideosSupported()} onChange={(e) => e.target.files?.[0] && addFromMac(e.target.files[0])} />
        </label>
      )}
      {error && <div className="alert err">{error}</div>}

      <ul className="pick-list" role="listbox" aria-label="Verfügbare Videos">
        {local && local.length > 0 && <li className="pick-group">Auf diesem Gerät</li>}
        {local?.map((v) =>
          option('local:' + v.id, v.name, v.size, 'video', () => ({ source: 'local', localId: v.id, name: v.name, size: v.size })),
        )}
        {remote && remote.length > 0 && <li className="pick-group">In Dropbox</li>}
        {remote?.map((v) =>
          option('dropbox:' + v.path_lower, v.path_display.replace(/^\//, ''), v.size ?? 0, 'dropbox', () => ({
            source: 'dropbox',
            path: v.path_display,
            name: v.name,
            size: v.size ?? 0,
          })),
        )}
        {local?.length === 0 && remote?.length === 0 && <li className="muted pad">Noch keine Videos. Füge oben ein Video hinzu.</li>}
        {(local === null || remote === null) && <li className="muted pad">Lade …</li>}
      </ul>
    </div>
  )
}
