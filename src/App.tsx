import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import * as dbx from './lib/dropbox'
import { detectCapabilities, exportClip } from './lib/exporter'
import { fastExportClip, fastExportSupported } from './lib/fastExporter'
import { drawShapes, type Shape } from './lib/overlay'
import { probeCors } from './lib/probe'

type Level = 'ok' | 'warn' | 'err' | 'info'
interface LogLine {
  t: string
  level: Level
  msg: string
}

const VIDEO_EXT = /\.(mp4|m4v|mov|webm)$/i
const ACCENT = '#3DDC84'

function fmtTime(s: number) {
  if (!isFinite(s)) return '0:00'
  const m = Math.floor(s / 60)
  const sec = Math.floor(s % 60)
  return `${m}:${sec.toString().padStart(2, '0')}`
}

function fmtBytes(n: number) {
  if (n > 1e9) return (n / 1e9).toFixed(2) + ' GB'
  if (n > 1e6) return (n / 1e6).toFixed(1) + ' MB'
  return Math.round(n / 1e3) + ' KB'
}

export default function App() {
  const caps = useMemo(detectCapabilities, [])
  const [log, setLog] = useState<LogLine[]>([])
  const addLog = useCallback((level: Level, msg: string) => {
    setLog((l) => [...l, { t: new Date().toLocaleTimeString('de-DE'), level, msg }])
  }, [])

  // ---------- Dropbox ----------
  const [appKey, setAppKeyState] = useState(dbx.getAppKey())
  const [connected, setConnected] = useState(dbx.isConnected())
  const [account, setAccount] = useState<string | null>(null)
  const [files, setFiles] = useState<dbx.DropboxEntry[] | null>(null)

  const refreshFiles = useCallback(async () => {
    try {
      const all = await dbx.listFolder('')
      const vids = all.filter((e) => e['.tag'] === 'file' && VIDEO_EXT.test(e.name))
      setFiles(vids)
      addLog('ok', `Dropbox-Ordner gelesen: ${vids.length} Video(s) gefunden.`)
    } catch (e) {
      addLog('err', (e as Error).message)
    }
  }, [addLog])

  useEffect(() => {
    ;(async () => {
      try {
        if (await dbx.completeLoginFromUrl()) {
          setConnected(true)
          addLog('ok', 'Dropbox-Login erfolgreich.')
        }
      } catch (e) {
        addLog('err', (e as Error).message)
      }
      if (dbx.isConnected()) {
        try {
          setAccount(await dbx.accountName())
          refreshFiles()
        } catch (e) {
          addLog('err', (e as Error).message)
          setConnected(dbx.isConnected())
        }
      }
    })()
  }, [addLog, refreshFiles])

  // ---------- Video ----------
  const videoRef = useRef<HTMLVideoElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [source, setSource] = useState<{ src: string; name: string; crossOrigin: boolean; file?: File } | null>(null)
  const [playing, setPlaying] = useState(false)
  const [time, setTime] = useState(0)
  const [duration, setDuration] = useState(0)
  const [shapes, setShapes] = useState<Shape[]>([])
  const [draft, setDraft] = useState<Shape | null>(null)
  const [clipStart, setClipStart] = useState(0)
  const [clipLen, setClipLen] = useState(8)

  const opening = useRef(false)
  async function openDropboxFile(f: dbx.DropboxEntry) {
    if (opening.current) return
    opening.current = true
    try {
      addLog('info', `Hole Streaming-Link für „${f.name}“ (${fmtBytes(f.size ?? 0)}) …`)
      const link = await dbx.temporaryLink(f.path_lower)
      const probe = await probeCors(link)
      addLog(probe.ok ? 'ok' : 'err', `CORS-Prüfung Dropbox-Link: ${probe.ok ? 'freigegeben' : 'NICHT freigegeben'} (${probe.detail})`)
      setSource({ src: link, name: f.name, crossOrigin: true })
      setShapes([])
    } catch (e) {
      addLog('err', (e as Error).message)
    } finally {
      opening.current = false
    }
  }

  function openLocalFile(file: File) {
    if (source && !source.crossOrigin) URL.revokeObjectURL(source.src)
    setSource({ src: URL.createObjectURL(file), name: file.name, crossOrigin: false, file })
    setShapes([])
    addLog('info', `Lokale Datei geöffnet: „${file.name}“ (${fmtBytes(file.size)})`)
  }

  // Overlay-Canvas an die Videogröße anpassen und Zeichnungen rendern
  const redraw = useCallback(() => {
    const c = canvasRef.current
    if (!c) return
    const rect = c.getBoundingClientRect()
    const dpr = window.devicePixelRatio || 1
    if (c.width !== Math.round(rect.width * dpr)) {
      c.width = Math.round(rect.width * dpr)
      c.height = Math.round(rect.height * dpr)
    }
    const ctx = c.getContext('2d')!
    ctx.clearRect(0, 0, c.width, c.height)
    drawShapes(ctx, c.width, c.height, draft ? [...shapes, draft] : shapes)
  }, [shapes, draft])

  useEffect(() => {
    redraw()
    const ro = new ResizeObserver(redraw)
    if (canvasRef.current) ro.observe(canvasRef.current)
    return () => ro.disconnect()
  }, [redraw])

  function pointerPos(e: React.PointerEvent) {
    const r = e.currentTarget.getBoundingClientRect()
    return { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height }
  }

  function onPointerDown(e: React.PointerEvent) {
    if (!source) return
    e.currentTarget.setPointerCapture(e.pointerId)
    const p = pointerPos(e)
    setDraft({ kind: 'arrow', x1: p.x, y1: p.y, x2: p.x, y2: p.y, color: '#FACC15' })
  }
  function onPointerMove(e: React.PointerEvent) {
    if (!draft) return
    const p = pointerPos(e)
    setDraft({ ...draft, x2: p.x, y2: p.y })
  }
  function onPointerUp() {
    if (!draft) return
    const long = Math.hypot(draft.x2 - draft.x1, draft.y2 - draft.y1) > 0.02
    if (long) setShapes((s) => [...s, draft])
    setDraft(null)
  }

  function togglePlay() {
    const v = videoRef.current
    if (!v) return
    if (v.paused) v.play()
    else v.pause()
  }

  // ---------- Export ----------
  const [exporting, setExporting] = useState(false)
  const [progress, setProgress] = useState(0)
  const [result, setResult] = useState<{ blob: Blob; url: string; method: string } | null>(null)
  const [uploading, setUploading] = useState(false)

  async function runExport(method: 'alt' | 'neu') {
    if (!source) return
    videoRef.current?.pause()
    setExporting(true)
    setProgress(0)
    if (result) URL.revokeObjectURL(result.url)
    setResult(null)
    const start = clipStart
    const end = Math.min(duration || Infinity, start + clipLen)
    const label = method === 'neu' ? 'Neuer Export' : 'Alter Export'
    addLog('info', `${label} gestartet: ${fmtTime(start)}–${fmtTime(end)}, ${shapes.length} Zeichnung(en).`)
    const t0 = performance.now()
    try {
      let blob: Blob
      let detail: string
      if (method === 'neu') {
        const r = await fastExportClip({
          source: source.file ?? source.src,
          start,
          end,
          shapes,
          onProgress: setProgress,
          onInfo: (m) => addLog('info', m),
        })
        blob = r.blob
        detail = `${r.width}×${r.height}, ${fmtBytes(r.blob.size)}` + (r.bytesFetched !== null ? `, aus Dropbox geladen: ${fmtBytes(r.bytesFetched)}` : '')
      } else {
        const r = await exportClip({ src: source.src, crossOrigin: source.crossOrigin, start, end, shapes, onProgress: setProgress })
        blob = r.blob
        detail = `${r.width}×${r.height}, ${fmtBytes(r.blob.size)}, Format ${r.mimeType}`
      }
      const secs = ((performance.now() - t0) / 1000).toFixed(1)
      addLog('ok', `${label} fertig in ${secs} s (Clip ${(end - start).toFixed(1)} s): ${detail}`)
      setResult({ blob, url: URL.createObjectURL(blob), method })
    } catch (e) {
      addLog('err', `${label} fehlgeschlagen: ` + (e as Error).message)
    } finally {
      setExporting(false)
    }
  }

  function fileExt() {
    return result?.blob.type.startsWith('video/mp4') ? 'mp4' : 'webm'
  }

  function exportName() {
    const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')
    return `matchframe-test-${result?.method ?? ''}-${stamp}.${fileExt()}`
  }

  async function uploadResult() {
    if (!result) return
    setUploading(true)
    try {
      const entry = await dbx.upload('/exporte/' + exportName(), result.blob)
      addLog('ok', `In Dropbox gespeichert: ${entry.path_display}`)
    } catch (e) {
      addLog('err', (e as Error).message)
    } finally {
      setUploading(false)
    }
  }

  function copyLog() {
    const text = [
      'Matchframe Technik-Test',
      `Browser: ${caps.browser}`,
      `MediaRecorder: ${caps.mediaRecorder} (${caps.mimeType ?? 'kein Format'}), WebCodecs: ${caps.webCodecs}`,
      ...log.map((l) => `[${l.t}] ${l.level.toUpperCase()} ${l.msg}`),
    ].join('\n')
    navigator.clipboard.writeText(text).then(() => addLog('info', 'Protokoll in die Zwischenablage kopiert.'))
  }

  const isSafari = /^((?!chrome|android|crios|fxios|edg).)*safari/i.test(caps.browser)

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <svg width="28" height="28" viewBox="0 0 28 28" aria-hidden="true">
            <rect x="2" y="5" width="24" height="18" rx="4" fill="none" stroke={ACCENT} strokeWidth="2.2" />
            <path d="M11 10l7 4-7 4z" fill={ACCENT} />
          </svg>
          <span>Matchframe</span>
        </div>
        <div className="crumb">Meilenstein 0 · Technik-Test</div>
      </header>

      <main className="grid">
        {/* Schritt 1: Browser */}
        <section className="card">
          <h2>
            <span className="step">1</span>Browser-Check
          </h2>
          <ul className="checks">
            <Check ok={isSafari} warn label="Browser" value={isSafari ? 'Safari' : 'Nicht Safari (Test ist für Safari gedacht)'} />
            <Check ok={caps.mediaRecorder && !!caps.mimeType} label="Video-Aufnahme" value={caps.mimeType ?? 'nicht unterstützt'} />
            <Check ok={caps.canvasCaptureStream} label="Canvas-Stream" value={caps.canvasCaptureStream ? 'ja' : 'nein'} />
            <Check ok={caps.webCodecs} warn label="WebCodecs (schneller Export später)" value={caps.webCodecs ? 'ja' : 'nein'} />
          </ul>
        </section>

        {/* Schritt 2: Dropbox */}
        <section className="card">
          <h2>
            <span className="step">2</span>Dropbox
          </h2>
          {!connected ? (
            <div className="stack">
              {!dbx.BUILT_IN_APP_KEY && (
                <label className="field">
                  <span>Dropbox App-Key</span>
                  <input
                    value={appKey}
                    onChange={(e) => setAppKeyState(e.target.value)}
                    onBlur={() => dbx.setAppKey(appKey)}
                    placeholder="z. B. a1b2c3d4e5f6g7h"
                    autoComplete="off"
                    spellCheck={false}
                  />
                </label>
              )}
              <p className="hint">
                Redirect-URI für die Dropbox-App: <code>{dbx.redirectUri()}</code>
              </p>
              <button
                className="btn primary"
                disabled={!appKey.trim()}
                onClick={() => {
                  dbx.setAppKey(appKey)
                  dbx.startLogin().catch((e) => addLog('err', e.message))
                }}
              >
                Mit Dropbox verbinden
              </button>
            </div>
          ) : (
            <div className="stack">
              <div className="row">
                <span className="dot" /> Verbunden{account ? ` als ${account}` : ''}
                <button
                  className="btn ghost small push"
                  onClick={() => {
                    dbx.disconnect()
                    setConnected(false)
                    setFiles(null)
                    addLog('info', 'Dropbox getrennt.')
                  }}
                >
                  Trennen
                </button>
              </div>
              <div className="row between">
                <span className="muted">Videos im App-Ordner</span>
                <button className="btn ghost small" onClick={refreshFiles}>
                  Aktualisieren
                </button>
              </div>
              <ul className="files">
                {files === null && <li className="muted">Lade …</li>}
                {files?.length === 0 && (
                  <li className="muted">Keine Videos gefunden. Lege ein Video in „Dropbox/Apps/Matchframe/“.</li>
                )}
                {files?.map((f) => (
                  <li key={f.path_lower}>
                    <button className={'file' + (source?.name === f.name ? ' active' : '')} onClick={() => openDropboxFile(f)}>
                      <span>{f.path_display.replace(/^\//, '')}</span>
                      <span className="muted">{fmtBytes(f.size ?? 0)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <label className="btn ghost file-input">
            Oder lokale Datei öffnen …
            <input type="file" accept="video/*" onChange={(e) => e.target.files?.[0] && openLocalFile(e.target.files[0])} />
          </label>
        </section>

        {/* Schritt 3: Video & Zeichnen */}
        <section className="card wide">
          <h2>
            <span className="step">3</span>Video &amp; Pfeil zeichnen
            {source && <span className="muted name">{source.name}</span>}
          </h2>
          <div className="player">
            {source ? (
              <>
                <video
                  key={source.src}
                  ref={videoRef}
                  src={source.src}
                  crossOrigin={source.crossOrigin ? 'anonymous' : undefined}
                  playsInline
                  preload="metadata"
                  onLoadedMetadata={(e) => {
                    setDuration(e.currentTarget.duration)
                    addLog('ok', `Video geladen: ${e.currentTarget.videoWidth}×${e.currentTarget.videoHeight}, ${fmtTime(e.currentTarget.duration)} min`)
                  }}
                  onError={() => addLog('err', 'Video kann nicht abgespielt werden (Format oder Freigabe).')}
                  onTimeUpdate={(e) => setTime(e.currentTarget.currentTime)}
                  onPlay={() => setPlaying(true)}
                  onPause={(e) => {
                    setPlaying(false)
                    setClipStart(e.currentTarget.currentTime)
                  }}
                  onSeeked={(e) => {
                    if (e.currentTarget.paused) setClipStart(e.currentTarget.currentTime)
                  }}
                />
                <canvas
                  ref={canvasRef}
                  className="overlay"
                  onPointerDown={onPointerDown}
                  onPointerMove={onPointerMove}
                  onPointerUp={onPointerUp}
                  aria-label="Zeichenfläche: Pfeil mit gedrückter Maus ziehen"
                />
              </>
            ) : (
              <div className="empty">Wähle links ein Video aus Dropbox oder eine lokale Datei.</div>
            )}
          </div>
          <div className="controls">
            <button className="btn round" onClick={togglePlay} disabled={!source} aria-label={playing ? 'Pause' : 'Abspielen'}>
              {playing ? (
                <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                  <rect x="6" y="4" width="4" height="16" rx="1" />
                  <rect x="14" y="4" width="4" height="16" rx="1" />
                </svg>
              ) : (
                <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                  <path d="M7 4l13 8-13 8z" />
                </svg>
              )}
            </button>
            <span className="time">
              {fmtTime(time)} <span className="muted">/ {fmtTime(duration)}</span>
            </span>
            <input
              className="seek"
              type="range"
              min={0}
              max={duration || 0}
              step={0.04}
              value={time}
              disabled={!source}
              aria-label="Position im Video"
              onChange={(e) => {
                const v = videoRef.current
                if (v) v.currentTime = Number(e.target.value)
              }}
            />
            <button className="btn ghost small" disabled={!shapes.length} onClick={() => setShapes([])}>
              Zeichnungen löschen
            </button>
          </div>
          <p className="hint">Tipp: Video anhalten und mit gedrückter Maustaste einen Pfeil ziehen. Der Export beginnt automatisch an der Stelle, an der du das Video angehalten hast.</p>
        </section>

        {/* Schritt 4: Export */}
        <section className="card">
          <h2>
            <span className="step">4</span>Clip exportieren
          </h2>
          <div className="stack">
            <div className="row">
              <label className="field grow">
                <span>Start</span>
                <div className="row">
                  <output className="time">{fmtTime(clipStart)}</output>
                  <button className="btn ghost small" disabled={!source} onClick={() => setClipStart(time)}>
                    = aktuelle Position
                  </button>
                </div>
              </label>
              <label className="field">
                <span>Länge (s)</span>
                <input type="number" min={2} max={60} value={clipLen} onChange={(e) => setClipLen(Math.max(1, Number(e.target.value)))} />
              </label>
            </div>
            <button className="btn primary" disabled={!source || exporting || !fastExportSupported()} onClick={() => runExport('neu')}>
              {exporting ? `Exportiere … ${Math.round(progress * 100)} %` : 'Neuer Export (Test)'}
            </button>
            <button className="btn ghost" disabled={!source || exporting} onClick={() => runExport('alt')}>
              Alter Export (zum Vergleich)
            </button>
            {exporting && (
              <div className="bar">
                <div style={{ width: `${progress * 100}%` }} />
              </div>
            )}
            {result && (
              <div className="stack">
                <video className="result" src={result.url} controls playsInline />
                <div className="row wrap">
                  <a className="btn ghost" href={result.url} download={exportName()}>
                    Herunterladen
                  </a>
                  <button className="btn primary" disabled={!connected || uploading} onClick={uploadResult}>
                    {uploading ? 'Speichere …' : 'In Dropbox speichern'}
                  </button>
                </div>
              </div>
            )}
          </div>
        </section>

        {/* Protokoll */}
        <section className="card">
          <h2>
            Testprotokoll
            <button className="btn ghost small push" onClick={copyLog} disabled={!log.length}>
              Kopieren
            </button>
          </h2>
          <ol className="log">
            {log.length === 0 && <li className="muted">Noch keine Einträge.</li>}
            {log.map((l, i) => (
              <li key={i} className={l.level}>
                <time>{l.t}</time>
                {l.msg}
              </li>
            ))}
          </ol>
        </section>
      </main>
    </div>
  )
}

function Check({ ok, warn, label, value }: { ok: boolean; warn?: boolean; label: string; value: string }) {
  const cls = ok ? 'ok' : warn ? 'warn' : 'err'
  return (
    <li className={cls}>
      <span className="badge" aria-hidden="true">
        {ok ? '✓' : warn ? '!' : '✕'}
      </span>
      <span>{label}</span>
      <span className="muted value">{value}</span>
    </li>
  )
}
