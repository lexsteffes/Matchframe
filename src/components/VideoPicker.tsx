import { useCallback, useEffect, useRef, useState } from 'react'
import * as dbx from '../lib/dropbox'
import { fmtBytes } from '../lib/format'
import { listVideos, type ProjectVideo } from '../lib/store'
import { Icon } from './Icon'

/** Video aus dem Dropbox-App-Ordner wählen oder vom Mac hochladen. */
export function VideoPicker({ value, onChange }: { value?: ProjectVideo; onChange: (v: ProjectVideo | undefined) => void }) {
  const [videos, setVideos] = useState<dbx.DropboxEntry[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [upload, setUpload] = useState<{ name: string; progress: number } | null>(null)
  const abort = useRef<AbortController | null>(null)

  const refresh = useCallback(async () => {
    setError(null)
    try {
      setVideos(await listVideos())
    } catch (e) {
      setError((e as Error).message)
    }
  }, [])

  useEffect(() => {
    refresh()
    return () => abort.current?.abort()
  }, [refresh])

  async function startUpload(file: File) {
    setError(null)
    abort.current = new AbortController()
    setUpload({ name: file.name, progress: 0 })
    try {
      const entry = await dbx.uploadLarge('/videos/' + file.name, file, (p) => setUpload({ name: file.name, progress: p }), abort.current.signal)
      onChange({ path: entry.path_display, name: entry.name, size: entry.size ?? file.size })
      await refresh()
    } catch (e) {
      if ((e as Error).name !== 'AbortError') setError((e as Error).message)
    } finally {
      setUpload(null)
    }
  }

  return (
    <div className="video-picker">
      <div className="row between">
        <span className="label">Spielvideo</span>
        <button type="button" className="btn ghost small" onClick={refresh}>
          <Icon name="refresh" size={14} /> Aktualisieren
        </button>
      </div>
      {error && <div className="alert err">{error}</div>}
      <ul className="pick-list" role="listbox" aria-label="Videos in Dropbox">
        {videos === null && <li className="muted pad">Lade Videos aus Dropbox …</li>}
        {videos?.length === 0 && <li className="muted pad">Noch keine Videos im Ordner Apps/Matchframe. Lade eines hoch.</li>}
        {videos?.map((v) => {
          const selected = value?.path.toLowerCase() === v.path_lower
          return (
            <li key={v.path_lower}>
              <button
                type="button"
                role="option"
                aria-selected={selected}
                className={'pick' + (selected ? ' selected' : '')}
                onClick={() => onChange(selected ? undefined : { path: v.path_display, name: v.name, size: v.size ?? 0 })}
              >
                <Icon name={selected ? 'check' : 'video'} size={16} />
                <span className="pick-name">{v.path_display.replace(/^\//, '')}</span>
                <span className="muted">{fmtBytes(v.size ?? 0)}</span>
              </button>
            </li>
          )
        })}
      </ul>
      {upload ? (
        <div className="upload">
          <div className="row between">
            <span className="ellipsis">Lade „{upload.name}“ hoch …</span>
            <span className="muted">{Math.round(upload.progress * 100)} %</span>
          </div>
          <div className="bar">
            <div style={{ width: `${upload.progress * 100}%` }} />
          </div>
          <button type="button" className="btn ghost small" onClick={() => abort.current?.abort()}>
            Abbrechen
          </button>
        </div>
      ) : (
        <label className="btn ghost file-input">
          <Icon name="upload" size={16} /> Video vom Mac hochladen …
          <input type="file" accept="video/*" onChange={(e) => e.target.files?.[0] && startUpload(e.target.files[0])} />
        </label>
      )}
    </div>
  )
}
