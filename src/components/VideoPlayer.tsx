import { useCallback, useEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import { fmtTime } from '../lib/format'
import { Icon } from './Icon'

const SPEEDS = [0.25, 0.5, 1, 1.5, 2]
const FRAME = 1 / 25

/** Steuerung des Players von außen (Tagging, Timeline). */
export interface PlayerApi {
  getTime(): number
  getDuration(): number
  isPaused(): boolean
  seek(t: number): void
  /** springen und erst abspielen, wenn das Bild dort bereit ist (ruckelfreier Start) */
  playFrom(t: number): void
  /** Für Ziehen/Scrubben: springt flüssig, ohne Sprünge zu stauen (nächster Sprung erst nach dem vorherigen). */
  scrub(t: number): void
  play(): void
  pause(): void
}

/**
 * Großer Videoplayer mit eigener Steuerung und Tastenkürzeln:
 * Leertaste = Start/Pause, ←/→ = 5 s, Shift+←/→ = 1 s, , / . = Einzelbild, F = Vollbild, M = Ton
 */
export function VideoPlayer({
  src,
  remote = true,
  onSourceError,
  apiRef,
  onDuration,
  below,
  overlay,
  hideBigPlay,
}: {
  src: string
  remote?: boolean
  onSourceError?: (resumeAt: number, detail?: string) => void
  apiRef?: RefObject<PlayerApi | null>
  onDuration?: (d: number) => void
  /** Inhalt unter der Steuerleiste (z. B. Tag-Timeline), bleibt im Vollbild sichtbar */
  below?: ReactNode
  /** Ebene über dem Bild (Zeichnungen) */
  overlay?: ReactNode
  /** Großes Play-Symbol ausblenden (z. B. beim Zeichnen) */
  hideBigPlay?: boolean
}) {
  const wrap = useRef<HTMLDivElement>(null)
  const video = useRef<HTMLVideoElement>(null)
  const [playing, setPlaying] = useState(false)
  const [time, setTime] = useState(0)
  const [duration, setDuration] = useState(0)
  const [buffered, setBuffered] = useState(0)
  const [speed, setSpeed] = useState(1)
  const [muted, setMuted] = useState(false)
  const [waiting, setWaiting] = useState(true)
  const resumeAt = useRef(0)
  const scrubTarget = useRef<number | null>(null)

  // Zeit flüssig aktualisieren (timeupdate feuert nur ~4×/s)
  useEffect(() => {
    let raf = 0
    const tick = () => {
      if (video.current) {
        const t = video.current.currentTime
        // nur neu zeichnen, wenn sich die Anzeige sichtbar ändert (schont Safari)
        setTime((old) => (Math.abs(old - t) >= 0.05 || (t === 0 && old !== 0) ? t : old))
      }
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [])

  const seek = useCallback((t: number) => {
    const v = video.current
    if (!v) return
    v.currentTime = Math.max(0, Math.min(v.duration || 0, t))
  }, [])

  const toggle = useCallback(() => {
    const v = video.current
    if (!v) return
    if (v.paused) v.play().catch(() => {})
    else v.pause()
  }, [])

  const stepFrame = useCallback(
    (dir: 1 | -1) => {
      const v = video.current
      if (!v) return
      v.pause()
      seek(v.currentTime + dir * FRAME)
    },
    [seek],
  )

  useEffect(() => {
    if (!apiRef) return
    apiRef.current = {
      getTime: () => video.current?.currentTime ?? 0,
      getDuration: () => video.current?.duration || 0,
      isPaused: () => video.current?.paused ?? true,
      seek,
      scrub: (t: number) => {
        const v = video.current
        if (!v) return
        scrubTarget.current = t
        if (v.seeking) return
        const go = () => {
          const target = scrubTarget.current
          if (target === null) return
          scrubTarget.current = null
          v.currentTime = Math.max(0, Math.min(v.duration || 0, target))
          v.addEventListener('seeked', go, { once: true })
        }
        go()
      },
      playFrom: (t: number) => {
        const v = video.current
        if (!v) return
        v.pause()
        const target = Math.max(0, Math.min(v.duration || 0, t))
        if (Math.abs(v.currentTime - target) < 0.01 && !v.seeking) {
          v.play().catch(() => {})
          return
        }
        const go = () => {
          v.removeEventListener('seeked', go)
          if (Math.abs(v.currentTime - target) < 0.5) v.play().catch(() => {})
        }
        v.addEventListener('seeked', go)
        v.currentTime = target
      },
      play: () => void video.current?.play().catch(() => {}),
      pause: () => video.current?.pause(),
    }
    return () => {
      apiRef.current = null
    }
  }, [apiRef, seek])

  const fullscreen = useCallback(() => {
    if (document.fullscreenElement) document.exitFullscreen()
    else wrap.current?.requestFullscreen?.()
  }, [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement
      if (t.closest('input, textarea, select, [contenteditable="true"]')) return
      if (e.metaKey || e.ctrlKey || e.altKey) return
      const v = video.current
      if (!v) return
      switch (e.key) {
        case ' ':
          e.preventDefault()
          toggle()
          break
        case 'ArrowLeft':
          e.preventDefault()
          seek(v.currentTime - (e.shiftKey ? 1 : 5))
          break
        case 'ArrowRight':
          e.preventDefault()
          seek(v.currentTime + (e.shiftKey ? 1 : 5))
          break
        case ',':
          stepFrame(-1)
          break
        case '.':
          stepFrame(1)
          break
        case 'f':
        case 'F':
          if (e.shiftKey) break
          fullscreen()
          break
        case 'm':
        case 'M':
          if (e.shiftKey) break
          v.muted = !v.muted
          break
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [toggle, seek, stepFrame, fullscreen])

  const pct = duration ? (time / duration) * 100 : 0

  return (
    <div className="vp" ref={wrap}>
      <div className="vp-stage" onClick={toggle}>
        <video
          ref={video}
          src={src}
          crossOrigin={remote ? 'anonymous' : undefined}
          playsInline
          preload="auto"
          onLoadedMetadata={(e) => {
            setDuration(e.currentTarget.duration)
            onDuration?.(e.currentTarget.duration)
            if (resumeAt.current) e.currentTarget.currentTime = resumeAt.current
          }}
          onPlay={() => setPlaying(true)}
          onPause={() => setPlaying(false)}
          onWaiting={() => setWaiting(true)}
          onCanPlay={() => setWaiting(false)}
          onPlaying={() => setWaiting(false)}
          onVolumeChange={(e) => setMuted(e.currentTarget.muted)}
          onRateChange={(e) => setSpeed(e.currentTarget.playbackRate)}
          onProgress={(e) => {
            const v = e.currentTarget
            for (let i = 0; i < v.buffered.length; i++) {
              if (v.buffered.start(i) <= v.currentTime && v.currentTime <= v.buffered.end(i)) setBuffered(v.buffered.end(i))
            }
          }}
          onError={(e) => {
            // Dropbox-Links laufen nach 4 h ab: neuen Link holen und an gleicher Stelle weitermachen
            resumeAt.current = e.currentTarget.currentTime
            const err = e.currentTarget.error
            onSourceError?.(resumeAt.current, err ? `Fehlercode ${err.code}${err.message ? ': ' + err.message : ''}` : undefined)
          }}
        />
        {waiting && <div className="vp-spinner" aria-label="Lädt" />}
        {overlay}
        {!playing && !waiting && !hideBigPlay && (
          <div className="vp-bigplay" aria-hidden="true">
            <Icon name="play" size={30} />
          </div>
        )}
      </div>

      <div className="vp-bar">
        <div className="vp-track">
          <div className="vp-buffer" style={{ width: `${duration ? (buffered / duration) * 100 : 0}%` }} />
          <div className="vp-progress" style={{ width: `${pct}%` }} />
          <input
            type="range"
            min={0}
            max={duration || 0}
            step={0.04}
            value={time}
            onChange={(e) => seek(Number(e.target.value))}
            aria-label="Position im Video"
          />
        </div>
        <div className="vp-controls">
          <button className="icon-btn" onClick={() => stepFrame(-1)} aria-label="Ein Bild zurück (,)" title="Ein Bild zurück (,)">
            <Icon name="stepBack" />
          </button>
          <button className="icon-btn" onClick={() => seek(time - 5)} aria-label="5 Sekunden zurück (←)" title="5 s zurück (←)">
            <Icon name="rewind" />
          </button>
          <button className="vp-play" onClick={toggle} aria-label={playing ? 'Pause (Leertaste)' : 'Abspielen (Leertaste)'}>
            <Icon name={playing ? 'pause' : 'play'} size={18} />
          </button>
          <button className="icon-btn" onClick={() => seek(time + 5)} aria-label="5 Sekunden vor (→)" title="5 s vor (→)">
            <Icon name="forward" />
          </button>
          <button className="icon-btn" onClick={() => stepFrame(1)} aria-label="Ein Bild vor (.)" title="Ein Bild vor (.)">
            <Icon name="stepFwd" />
          </button>
          <span className="vp-time">
            {fmtTime(time, true)} <span className="muted">/ {fmtTime(duration)}</span>
          </span>
          <div className="vp-right">
            <div className="seg" role="group" aria-label="Geschwindigkeit">
              {SPEEDS.map((s) => (
                <button
                  key={s}
                  className={s === speed ? 'on' : undefined}
                  aria-pressed={s === speed}
                  onClick={() => {
                    if (video.current) video.current.playbackRate = s
                  }}
                >
                  {String(s).replace('.', ',')}×
                </button>
              ))}
            </div>
            <button
              className="icon-btn"
              onClick={() => video.current && (video.current.muted = !muted)}
              aria-label={muted ? 'Ton an (M)' : 'Ton aus (M)'}
              title="Ton (M)"
            >
              <Icon name={muted ? 'mute' : 'volume'} />
            </button>
            <button className="icon-btn" onClick={fullscreen} aria-label="Vollbild (F)" title="Vollbild (F)">
              <Icon name="fullscreen" />
            </button>
          </div>
        </div>
      </div>
      {below}
    </div>
  )
}
