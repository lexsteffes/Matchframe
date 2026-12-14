import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { defaultCurve, drawCaption, drawShapes, handlesOf, hitShape, moveShape, setHandle, type CaptionPos, type Pt, type Shape } from '../lib/drawing'
import { newId } from '../lib/store'

const SPOT_R = 0.03

export type Tool = 'select' | 'arrow' | 'path' | 'line' | 'area' | 'spot' | 'ring' | 'text' | 'free'
export type ArrowStyle = 'straight' | 'dashed' | 'curved'

/**
 * Zeichenfläche über dem Videobild. Liegt genau auf dem sichtbaren Bild
 * (ohne schwarze Ränder), damit normierte Koordinaten zum Export passen.
 */
export function DrawingCanvas({
  shapes,
  caption,
  captionPos = 'left',
  editable,
  tool = 'select',
  color = '#FFFFFF',
  arrowStyle = 'straight',
  selectedId = null,
  onSelect,
  onChange,
  hint,
  textStyle,
  dashed = false,
}: {
  shapes: Shape[]
  caption?: string
  captionPos?: CaptionPos
  editable: boolean
  tool?: Tool
  color?: string
  arrowStyle?: ArrowStyle
  selectedId?: string | null
  onSelect?: (id: string | null) => void
  /** commit = Ende einer Geste (für Rückgängig) */
  onChange?: (shapes: Shape[], commit: boolean) => void
  hint?: string
  /** Größe/Hintergrund für neue Texte */
  textStyle?: { size: number; bg: boolean }
  /** neue Linien/Flächen gestrichelt */
  dashed?: boolean
}) {
  const wrap = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const [rect, setRect] = useState({ left: 0, top: 0, w: 0, h: 0 })
  const [draft, setDraft] = useState<Shape | null>(null)
  const [hover, setHover] = useState<Pt | null>(null)
  const spotSized = useRef(false)
  const gesture = useRef<null | { kind: 'move'; start: Pt; orig: Shape } | { kind: 'handle'; key: string } | { kind: 'draw' }>(null)

  // Bildbereich des Videos (object-fit: contain) bestimmen
  useLayoutEffect(() => {
    const stage = wrap.current?.parentElement
    const video = stage?.querySelector('video')
    if (!stage || !video) return
    const measure = () => {
      const sw = stage.clientWidth
      const sh = stage.clientHeight
      const vw = video.videoWidth || 16
      const vh = video.videoHeight || 9
      const k = Math.min(sw / vw, sh / vh)
      const w = vw * k
      const h = vh * k
      setRect({ left: (sw - w) / 2, top: (sh - h) / 2, w, h })
    }
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(stage)
    video.addEventListener('loadedmetadata', measure)
    return () => {
      ro.disconnect()
      video.removeEventListener('loadedmetadata', measure)
    }
  }, [])

  // Zeichnen
  useEffect(() => {
    const c = canvas.current
    if (!c || !rect.w) return
    const dpr = window.devicePixelRatio || 1
    c.width = Math.round(rect.w * dpr)
    c.height = Math.round(rect.h * dpr)
    const ctx = c.getContext('2d')!
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.clearRect(0, 0, rect.w, rect.h)
    let list = draft ? [...shapes, draft] : shapes
    // Gummiband bei Linie/Fläche bis zum Mauszeiger
    if (draft && (draft.t === 'line' || draft.t === 'area') && hover) list = [...shapes, { ...draft, pts: [...draft.pts, hover] }]
    drawShapes(ctx, rect.w, rect.h, list, editable ? selectedId : null)
    if (caption) drawCaption(ctx, rect.w, rect.h, caption, captionPos)
  }, [shapes, draft, hover, rect, selectedId, caption, captionPos, editable])

  const toPt = (e: { clientX: number; clientY: number }): Pt => {
    const r = canvas.current!.getBoundingClientRect()
    return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height]
  }
  const ctx2d = () => canvas.current!.getContext('2d')!

  const finishPoly = useCallback(() => {
    if (!draft || (draft.t !== 'line' && draft.t !== 'area')) return
    // Doppelklick erzeugt doppelte Punkte – zusammenfassen
    const pts = draft.pts.filter((p, i) => i === 0 || Math.hypot((p[0] - draft.pts[i - 1][0]) * rect.w, (p[1] - draft.pts[i - 1][1]) * rect.h) > 4)
    const need = draft.t === 'area' ? 3 : 2
    if (pts.length >= need) {
      const done = { ...draft, pts }
      onChange?.([...shapes, done], true)
      onSelect?.(done.id)
    }
    setDraft(null)
  }, [draft, shapes, onChange, onSelect, rect])

  // Tastatur: Entf löscht, Esc bricht ab, Enter beendet Linie/Fläche
  useEffect(() => {
    if (!editable) return
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement
      if (t.closest('input, textarea, select, [contenteditable="true"]')) return
      if (e.key === 'Escape') {
        if (draft) setDraft(null)
        else onSelect?.(null)
      } else if (e.key === 'Enter' && draft) {
        e.preventDefault()
        finishPoly()
      } else if ((e.key === 'Backspace' || e.key === 'Delete') && selectedId) {
        e.preventDefault()
        onChange?.(
          shapes.filter((s) => s.id !== selectedId),
          true,
        )
        onSelect?.(null)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [editable, draft, selectedId, shapes, onChange, onSelect, finishPoly])

  // Werkzeugwechsel verwirft angefangene Formen
  useEffect(() => setDraft(null), [tool])

  const onPointerDown = (e: React.PointerEvent) => {
    if (!editable || e.button !== 0) return
    e.stopPropagation()
    e.preventDefault() // sonst nimmt der Browser dem Textfeld den Fokus wieder weg
    const p = toPt(e)
    const px = p[0] * rect.w
    const py = p[1] * rect.h
    ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)

    if (tool === 'select') {
      const sel = shapes.find((s) => s.id === selectedId)
      if (sel) {
        const hd = handlesOf(sel).find((h) => Math.hypot(h.p[0] * rect.w - px, h.p[1] * rect.h - py) < 11)
        if (hd) {
          gesture.current = { kind: 'handle', key: hd.key }
          return
        }
      }
      const hit = [...shapes].reverse().find((s) => hitShape(ctx2d(), s, px, py, rect.w, rect.h))
      onSelect?.(hit?.id ?? null)
      if (hit) gesture.current = { kind: 'move', start: p, orig: hit }
      return
    }
    const id = newId()
    switch (tool) {
      case 'arrow':
        setDraft({ id, t: 'arrow', a: p, b: p, color, dashed: arrowStyle === 'dashed' })
        gesture.current = { kind: 'draw' }
        break
      case 'free':
        setDraft({ id, t: 'free', pts: [p], color })
        gesture.current = { kind: 'draw' }
        break
      case 'spot':
      case 'ring':
        spotSized.current = false
        setDraft({ id, t: 'spot', p, r: SPOT_R, color, ring: tool === 'ring' || undefined })
        gesture.current = { kind: 'draw' }
        break
      case 'text': {
        const shape: Shape = { id, t: 'text', p, text: 'Text', color, size: textStyle?.size, bg: textStyle?.bg === false ? false : undefined }
        onChange?.([...shapes, shape], true)
        onSelect?.(id)
        break
      }
      case 'path':
      case 'line':
      case 'area': {
        if (draft && (draft.t === 'line' || draft.t === 'area')) {
          // Fläche schließen, wenn nahe am ersten Punkt geklickt wird
          const first = draft.pts[0]
          if (draft.t === 'area' && draft.pts.length >= 3 && Math.hypot(first[0] * rect.w - px, first[1] * rect.h - py) < 14) {
            finishPoly()
            return
          }
          setDraft({ ...draft, pts: [...draft.pts, p] })
        } else if (tool === 'area') setDraft({ id, t: 'area', pts: [p], color, dashed: dashed || undefined })
        else setDraft({ id, t: 'line', pts: [p], color, dashed: dashed || undefined, arrow: tool === 'path' || undefined })
        break
      }
    }
  }

  const onPointerMove = (e: React.PointerEvent) => {
    if (!editable) return
    const p = toPt(e)
    if (draft && (draft.t === 'line' || draft.t === 'area')) setHover(p)
    const g = gesture.current
    if (!g) return
    if (g.kind === 'draw' && draft) {
      if (draft.t === 'arrow') setDraft({ ...draft, b: p, c: arrowStyle === 'curved' ? defaultCurve(draft.a, p, rect.w, rect.h) : undefined })
      else if (draft.t === 'free') {
        const last = draft.pts[draft.pts.length - 1]
        if (Math.hypot((p[0] - last[0]) * rect.w, (p[1] - last[1]) * rect.h) > 3) setDraft({ ...draft, pts: [...draft.pts, p] })
      } else if (draft.t === 'spot') {
        // Klick = immer gleiche Standardgröße; erst bewusstes Ziehen ändert den Kreis
        const d = Math.abs(p[0] - draft.p[0])
        if (!spotSized.current && d * rect.w < 20) return
        spotSized.current = true
        setDraft({ ...draft, r: Math.max(0.015, d) })
      }
    } else if (g.kind === 'move') {
      const moved = moveShape(g.orig, p[0] - g.start[0], p[1] - g.start[1])
      onChange?.(
        shapes.map((s) => (s.id === moved.id ? moved : s)),
        false,
      )
    } else if (g.kind === 'handle' && selectedId) {
      onChange?.(
        shapes.map((s) => (s.id === selectedId ? setHandle(s, g.key, p) : s)),
        false,
      )
    }
  }

  const onPointerUp = () => {
    const g = gesture.current
    gesture.current = null
    if (!g) return
    if (g.kind === 'draw' && draft) {
      let ok = true
      if (draft.t === 'arrow') ok = Math.hypot((draft.b[0] - draft.a[0]) * rect.w, (draft.b[1] - draft.a[1]) * rect.h) > 12
      if (draft.t === 'free') ok = draft.pts.length > 2
      if (ok) {
        onChange?.([...shapes, draft], true)
        onSelect?.(draft.id)
      }
      setDraft(null)
    } else onChange?.(shapes, true)
  }

  return (
    <div
      ref={wrap}
      className={'draw-layer' + (editable ? ' editable tool-' + tool : '')}
      onClick={(e) => editable && e.stopPropagation()}
      onDoubleClick={(e) => {
        if (!editable) return
        e.stopPropagation()
        finishPoly()
      }}
    >
      <canvas
        ref={canvas}
        style={{ left: rect.left, top: rect.top, width: rect.w, height: rect.h }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerLeave={() => setHover(null)}
      />
      {editable && hint && <div className="draw-hint">{hint}</div>}
    </div>
  )
}
