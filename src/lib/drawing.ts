// Zeichnungen auf Standbildern (Clip-Editor).
// Koordinaten sind normiert (0..1) auf das Videobild, damit Vorschau und Export
// (andere Auflösung) gleich aussehen. Linienstärken skalieren mit der Bildhöhe.

export type Pt = [number, number]

interface Base {
  id: string
  color: string
}
export interface ArrowShape extends Base {
  t: 'arrow'
  a: Pt
  b: Pt
  /** Kontrollpunkt bei gebogenen Pfeilen */
  c?: Pt
  dashed?: boolean
}
export interface LineShape extends Base {
  t: 'line'
  pts: Pt[]
  dashed?: boolean
  /** Laufweg: Pfeilspitze am letzten Punkt, keine Spieler-Punkte */
  arrow?: boolean
}
export interface AreaShape extends Base {
  t: 'area'
  pts: Pt[]
  dashed?: boolean
}
export interface SpotShape extends Base {
  t: 'spot'
  p: Pt
  /** Radius (horizontal) relativ zur Bildbreite */
  r: number
  label?: string
  /** nur Kreis am Boden, ohne Lichtkegel */
  ring?: boolean
}
export interface TextShape extends Base {
  t: 'text'
  p: Pt
  text: string
  /** Schriftgröße als Faktor (1 = normal) */
  size?: number
  /** Hintergrund-Kasten (Standard: an) */
  bg?: boolean
}
export interface FreeShape extends Base {
  t: 'free'
  pts: Pt[]
}
export type Shape = ArrowShape | LineShape | AreaShape | SpotShape | TextShape | FreeShape

export type CaptionPos = 'left' | 'center' | 'right'
export const TEXT_SIZES = [
  { v: 0.75, label: 'S' },
  { v: 1, label: 'M' },
  { v: 1.5, label: 'L' },
  { v: 2.2, label: 'XL' },
]

/** Standbild: Video hält an `time` für `duration` Sekunden an und zeigt die Zeichnung. */
export interface Freeze {
  id: string
  time: number
  duration: number
  shapes: Shape[]
  caption?: string
}

export const DRAW_COLORS = ['#FFFFFF', '#FACC15', '#3DDC84', '#F04438', '#60A5FA', '#F59E0B']
export const DEFAULT_FREEZE = 4

export type Ctx2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D

const FONT = '"Inter", system-ui, -apple-system, sans-serif'

function rgba(hex: string, a: number) {
  const n = parseInt(hex.slice(1), 16)
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`
}

/** Skalierung: 1 bei 720 px Bildhöhe */
export const unit = (h: number) => h / 720

export function drawShapes(ctx: Ctx2D, w: number, h: number, shapes: Shape[], selectedId?: string | null) {
  const s = unit(h)
  for (const sh of shapes) {
    ctx.save()
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    ctx.shadowColor = 'rgba(0,0,0,0.5)'
    ctx.shadowBlur = 6 * s
    switch (sh.t) {
      case 'arrow':
        drawArrow(ctx, sh, w, h, s)
        break
      case 'line':
        drawLine(ctx, sh, w, h, s)
        break
      case 'area':
        drawArea(ctx, sh, w, h, s)
        break
      case 'spot':
        drawSpot(ctx, sh, w, h, s)
        break
      case 'text':
        drawText(ctx, sh, w, h, s)
        break
      case 'free':
        drawFree(ctx, sh, w, h, s)
        break
    }
    ctx.restore()
    if (sh.id === selectedId) drawHandles(ctx, sh, w, h, s)
  }
}

const X = (p: Pt, w: number) => p[0] * w
const Y = (p: Pt, h: number) => p[1] * h

function drawArrow(ctx: Ctx2D, a: ArrowShape, w: number, h: number, s: number) {
  const ax = X(a.a, w), ay = Y(a.a, h), bx = X(a.b, w), by = Y(a.b, h)
  const cx = a.c ? X(a.c, w) : null
  const cy = a.c ? Y(a.c, h) : null
  // Richtung der Spitze: vom Kontrollpunkt bzw. Start zum Ende
  const fromX = cx ?? ax
  const fromY = cy ?? ay
  const ang = Math.atan2(by - fromY, bx - fromX)
  const head = 22 * s
  const endX = bx - Math.cos(ang) * head * 0.7
  const endY = by - Math.sin(ang) * head * 0.7
  ctx.strokeStyle = a.color
  ctx.fillStyle = a.color
  ctx.lineWidth = 6 * s
  if (a.dashed) ctx.setLineDash([14 * s, 11 * s])
  ctx.beginPath()
  ctx.moveTo(ax, ay)
  if (cx !== null && cy !== null) ctx.quadraticCurveTo(cx, cy, endX, endY)
  else ctx.lineTo(endX, endY)
  ctx.stroke()
  ctx.setLineDash([])
  ctx.beginPath()
  ctx.moveTo(bx, by)
  ctx.lineTo(bx - head * Math.cos(ang - 0.42), by - head * Math.sin(ang - 0.42))
  ctx.lineTo(bx - head * Math.cos(ang + 0.42), by - head * Math.sin(ang + 0.42))
  ctx.closePath()
  ctx.fill()
}

function drawLine(ctx: Ctx2D, l: LineShape, w: number, h: number, s: number) {
  if (l.pts.length === 0) return
  if (l.arrow) return drawPath(ctx, l, w, h, s)
  ctx.strokeStyle = l.color
  ctx.lineWidth = 4 * s
  if (l.dashed) ctx.setLineDash([12 * s, 9 * s])
  ctx.beginPath()
  l.pts.forEach((p, i) => (i ? ctx.lineTo(X(p, w), Y(p, h)) : ctx.moveTo(X(p, w), Y(p, h))))
  ctx.stroke()
  ctx.setLineDash([])
  // Spieler-Punkte an den Ecken
  for (const p of l.pts) {
    ctx.beginPath()
    ctx.arc(X(p, w), Y(p, h), 7 * s, 0, Math.PI * 2)
    ctx.fillStyle = rgba('#0F1214', 0.55)
    ctx.fill()
    ctx.lineWidth = 3 * s
    ctx.stroke()
  }
}

/** Laufweg über mehrere Punkte mit Pfeilspitze am Ende */
function drawPath(ctx: Ctx2D, l: LineShape, w: number, h: number, s: number) {
  const pts = l.pts.map((p) => [X(p, w), Y(p, h)] as [number, number])
  if (pts.length < 2) return
  const [bx, by] = pts[pts.length - 1]
  const [px, py] = pts[pts.length - 2]
  const ang = Math.atan2(by - py, bx - px)
  const head = 22 * s
  const endX = bx - Math.cos(ang) * head * 0.7
  const endY = by - Math.sin(ang) * head * 0.7
  ctx.strokeStyle = l.color
  ctx.fillStyle = l.color
  ctx.lineWidth = 6 * s
  if (l.dashed) ctx.setLineDash([14 * s, 11 * s])
  ctx.beginPath()
  ctx.moveTo(pts[0][0], pts[0][1])
  for (let i = 1; i < pts.length - 1; i++) ctx.lineTo(pts[i][0], pts[i][1])
  ctx.lineTo(endX, endY)
  ctx.stroke()
  ctx.setLineDash([])
  ctx.beginPath()
  ctx.moveTo(bx, by)
  ctx.lineTo(bx - head * Math.cos(ang - 0.42), by - head * Math.sin(ang - 0.42))
  ctx.lineTo(bx - head * Math.cos(ang + 0.42), by - head * Math.sin(ang + 0.42))
  ctx.closePath()
  ctx.fill()
}

function drawArea(ctx: Ctx2D, a: AreaShape, w: number, h: number, s: number) {
  if (a.pts.length < 2) return
  ctx.beginPath()
  a.pts.forEach((p, i) => (i ? ctx.lineTo(X(p, w), Y(p, h)) : ctx.moveTo(X(p, w), Y(p, h))))
  ctx.closePath()
  ctx.shadowBlur = 0
  ctx.fillStyle = rgba(a.color, 0.28)
  ctx.fill()
  ctx.strokeStyle = a.color
  ctx.lineWidth = 3 * s
  if (a.dashed) ctx.setLineDash([12 * s, 9 * s])
  ctx.stroke()
  ctx.setLineDash([])
}

function drawSpot(ctx: Ctx2D, sp: SpotShape, w: number, h: number, s: number) {
  const x = X(sp.p, w)
  const y = Y(sp.p, h)
  const rx = sp.r * w
  const ry = rx * 0.36
  const beamH = sp.ring ? rx * 2.4 : rx * 3.2
  ctx.shadowBlur = 0
  if (!sp.ring) {
    // Lichtkegel nach oben
    const g = ctx.createLinearGradient(0, y, 0, y - beamH)
    g.addColorStop(0, rgba(sp.color, 0.32))
    g.addColorStop(1, rgba(sp.color, 0))
    ctx.fillStyle = g
    ctx.beginPath()
    ctx.moveTo(x - rx, y)
    ctx.lineTo(x - rx * 0.55, y - beamH)
    ctx.lineTo(x + rx * 0.55, y - beamH)
    ctx.lineTo(x + rx, y)
    ctx.closePath()
    ctx.fill()
  }
  // Ring am Boden
  ctx.beginPath()
  ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2)
  if (!sp.ring) {
    ctx.fillStyle = rgba(sp.color, 0.25)
    ctx.fill()
  }
  ctx.shadowBlur = 6 * s
  ctx.shadowColor = 'rgba(0,0,0,0.5)'
  ctx.strokeStyle = sp.color
  ctx.lineWidth = 4 * s
  ctx.stroke()
  if (sp.label) {
    ctx.font = `700 ${18 * s}px ${FONT}`
    const tw = ctx.measureText(sp.label).width
    const padX = 9 * s
    const bh = 28 * s
    const bx = x - tw / 2 - padX
    const by = y - beamH - bh - 4 * s
    ctx.shadowBlur = 4 * s
    ctx.fillStyle = sp.color
    roundRect(ctx, bx, by, tw + padX * 2, bh, 7 * s)
    ctx.fill()
    ctx.shadowBlur = 0
    ctx.fillStyle = isLight(sp.color) ? '#0F1214' : '#FFFFFF'
    ctx.textBaseline = 'middle'
    ctx.textAlign = 'center'
    ctx.fillText(sp.label, x, by + bh / 2 + 1 * s)
  }
}

function drawText(ctx: Ctx2D, t: TextShape, w: number, h: number, s: number) {
  const box = textBox(ctx, t, w, h, s)
  const bg = t.bg !== false
  if (bg) {
    ctx.shadowBlur = 6 * s
    ctx.fillStyle = 'rgba(15,18,20,0.82)'
    roundRect(ctx, box.x, box.y, box.w, box.h, 8 * s * box.k)
    ctx.fill()
  }
  ctx.font = `${bg ? 600 : 800} ${box.size}px ${FONT}`
  ctx.textBaseline = 'middle'
  ctx.textAlign = 'left'
  ctx.lineJoin = 'round'
  box.lines.forEach((line, i) => {
    const ty = box.y + box.pad + box.lh * (i + 0.5)
    if (!bg) {
      // ohne Kasten: dunkle Kontur, damit der Text auf jedem Rasen lesbar bleibt
      ctx.shadowBlur = 8 * s
      ctx.shadowColor = 'rgba(0,0,0,0.7)'
      ctx.strokeStyle = isLight(t.color) ? 'rgba(10,12,14,0.85)' : 'rgba(255,255,255,0.9)'
      ctx.lineWidth = Math.max(2, box.size * 0.16)
      ctx.strokeText(line, box.x + box.padX, ty)
      ctx.shadowBlur = 0
    }
    ctx.fillStyle = t.color
    ctx.fillText(line, box.x + box.padX, ty)
  })
}

function textBox(ctx: Ctx2D, t: TextShape, w: number, h: number, s: number) {
  const k = t.size ?? 1
  const size = 22 * s * k
  const lh = size * 1.3
  const bg = t.bg !== false
  const pad = (bg ? 9 : 2) * s * k
  const padX = (bg ? 13 : 2) * s * k
  ctx.font = `${bg ? 600 : 800} ${size}px ${FONT}`
  const lines = (t.text || ' ').split('\n')
  const tw = Math.max(...lines.map((l) => ctx.measureText(l).width))
  return { x: X(t.p, w), y: Y(t.p, h), w: tw + padX * 2, h: lines.length * lh + pad * 2, lines, size, lh, pad, padX, k }
}

function drawFree(ctx: Ctx2D, f: FreeShape, w: number, h: number, s: number) {
  if (f.pts.length < 2) return
  ctx.strokeStyle = f.color
  ctx.lineWidth = 5 * s
  ctx.beginPath()
  ctx.moveTo(X(f.pts[0], w), Y(f.pts[0], h))
  for (let i = 1; i < f.pts.length - 1; i++) {
    const mx = (X(f.pts[i], w) + X(f.pts[i + 1], w)) / 2
    const my = (Y(f.pts[i], h) + Y(f.pts[i + 1], h)) / 2
    ctx.quadraticCurveTo(X(f.pts[i], w), Y(f.pts[i], h), mx, my)
  }
  const last = f.pts[f.pts.length - 1]
  ctx.lineTo(X(last, w), Y(last, h))
  ctx.stroke()
}

/** Kommentar unten im Bild (Bauchbinde). */
export function drawCaption(ctx: Ctx2D, w: number, h: number, text: string, pos: CaptionPos = 'left') {
  if (!text.trim()) return
  const s = unit(h)
  const size = 22 * s
  const lh = size * 1.35
  const maxW = pos === 'center' ? w * 0.8 : w * 0.42
  ctx.save()
  ctx.font = `600 ${size}px ${FONT}`
  const lines: string[] = []
  for (const para of text.split('\n')) {
    let cur = ''
    for (const word of para.split(/\s+/)) {
      const next = cur ? cur + ' ' + word : word
      if (ctx.measureText(next).width > maxW - 40 * s && cur) {
        lines.push(cur)
        cur = word
      } else cur = next
    }
    lines.push(cur)
  }
  const tw = Math.max(...lines.map((l) => ctx.measureText(l).width))
  const bw = tw + 44 * s
  const bh = lines.length * lh + 22 * s
  const margin = 20 * s
  const bx = pos === 'center' ? (w - bw) / 2 : pos === 'left' ? margin : w - bw - margin
  const by = h - bh - margin
  ctx.shadowColor = 'rgba(0,0,0,0.5)'
  ctx.shadowBlur = 10 * s
  ctx.fillStyle = 'rgba(15,18,20,0.86)'
  roundRect(ctx, bx, by, bw, bh, 10 * s)
  ctx.fill()
  ctx.shadowBlur = 0
  ctx.fillStyle = '#3DDC84'
  roundRect(ctx, bx, by, 6 * s, bh, 3 * s)
  ctx.fill()
  ctx.fillStyle = '#FFFFFF'
  ctx.textBaseline = 'middle'
  ctx.textAlign = 'left'
  lines.forEach((l, i) => ctx.fillText(l, bx + 25 * s, by + 11 * s + lh * (i + 0.5)))
  ctx.restore()
}

function roundRect(ctx: Ctx2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.arcTo(x + w, y, x + w, y + h, r)
  ctx.arcTo(x + w, y + h, x, y + h, r)
  ctx.arcTo(x, y + h, x, y, r)
  ctx.arcTo(x, y, x + w, y, r)
  ctx.closePath()
}

function isLight(hex: string) {
  const n = parseInt(hex.slice(1), 16)
  return 0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255) > 160
}

// ---------- Bearbeiten: Griffe, Treffer, Verschieben ----------

export interface Handle {
  key: string
  p: Pt
}

export function handlesOf(sh: Shape): Handle[] {
  switch (sh.t) {
    case 'arrow':
      return [{ key: 'a', p: sh.a }, { key: 'b', p: sh.b }, { key: 'c', p: sh.c ?? mid(sh.a, sh.b) }]
    case 'line':
    case 'area':
      return sh.pts.map((p, i) => ({ key: String(i), p }))
    case 'spot':
      return [{ key: 'p', p: sh.p }, { key: 'r', p: [sh.p[0] + sh.r, sh.p[1]] }]
    case 'text':
      return [{ key: 'p', p: sh.p }]
    case 'free':
      return []
  }
}

export function setHandle(sh: Shape, key: string, p: Pt): Shape {
  switch (sh.t) {
    case 'arrow':
      return { ...sh, [key]: p }
    case 'line':
    case 'area':
      return { ...sh, pts: sh.pts.map((q, i) => (String(i) === key ? p : q)) }
    case 'spot':
      return key === 'r' ? { ...sh, r: Math.max(0.01, Math.abs(p[0] - sh.p[0])) } : { ...sh, p }
    case 'text':
      return { ...sh, p }
    case 'free':
      return sh
  }
}

export function moveShape(sh: Shape, dx: number, dy: number): Shape {
  const m = (p: Pt): Pt => [p[0] + dx, p[1] + dy]
  switch (sh.t) {
    case 'arrow':
      return { ...sh, a: m(sh.a), b: m(sh.b), c: sh.c && m(sh.c) }
    case 'line':
    case 'area':
    case 'free':
      return { ...sh, pts: sh.pts.map(m) }
    case 'spot':
    case 'text':
      return { ...sh, p: m(sh.p) }
  }
}

const mid = (a: Pt, b: Pt): Pt => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]

/** Standard-Biegung für gebogene Pfeile: Kontrollpunkt seitlich der Mitte. */
export function defaultCurve(a: Pt, b: Pt, w: number, h: number): Pt {
  const dx = (b[0] - a[0]) * w
  const dy = (b[1] - a[1]) * h
  const m = mid(a, b)
  return [m[0] + (-dy * 0.25) / w, m[1] + (dx * 0.25) / h]
}

function distSeg(px: number, py: number, ax: number, ay: number, bx: number, by: number) {
  const dx = bx - ax
  const dy = by - ay
  const l2 = dx * dx + dy * dy
  const t = l2 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l2)) : 0
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy))
}

function distPolyline(px: number, py: number, pts: [number, number][]) {
  let d = Infinity
  for (let i = 1; i < pts.length; i++) d = Math.min(d, distSeg(px, py, pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1]))
  return d
}

/** Trifft der Punkt (Pixel) die Form? */
export function hitShape(ctx: Ctx2D, sh: Shape, px: number, py: number, w: number, h: number): boolean {
  const tol = 12
  const P = (p: Pt): [number, number] => [p[0] * w, p[1] * h]
  switch (sh.t) {
    case 'arrow': {
      if (!sh.c) return distPolyline(px, py, [P(sh.a), P(sh.b)]) < tol
      const pts: [number, number][] = []
      for (let i = 0; i <= 20; i++) {
        const t = i / 20
        const x = (1 - t) * (1 - t) * sh.a[0] + 2 * (1 - t) * t * sh.c[0] + t * t * sh.b[0]
        const y = (1 - t) * (1 - t) * sh.a[1] + 2 * (1 - t) * t * sh.c[1] + t * t * sh.b[1]
        pts.push([x * w, y * h])
      }
      return distPolyline(px, py, pts) < tol
    }
    case 'line':
    case 'free':
      return distPolyline(px, py, sh.pts.map(P)) < tol
    case 'area': {
      const pts = sh.pts.map(P)
      let inside = false
      for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
        const [xi, yi] = pts[i]
        const [xj, yj] = pts[j]
        if (yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) inside = !inside
      }
      return inside || distPolyline(px, py, [...pts, pts[0]]) < tol
    }
    case 'spot': {
      const [x, y] = P(sh.p)
      const rx = sh.r * w
      const ry = rx * 0.36
      const inEllipse = ((px - x) / (rx + tol)) ** 2 + ((py - y) / (ry + tol)) ** 2 <= 1
      const inBeam = !sh.ring && px > x - rx && px < x + rx && py < y && py > y - rx * 3.2
      return inEllipse || inBeam
    }
    case 'text': {
      const b = textBox(ctx, sh, w, h, unit(h))
      return px >= b.x && px <= b.x + b.w && py >= b.y && py <= b.y + b.h
    }
  }
}

function drawHandles(ctx: Ctx2D, sh: Shape, w: number, h: number, s: number) {
  ctx.save()
  for (const hd of handlesOf(sh)) {
    ctx.beginPath()
    ctx.arc(hd.p[0] * w, hd.p[1] * h, Math.max(6, 7 * s), 0, Math.PI * 2)
    ctx.fillStyle = '#FFFFFF'
    ctx.fill()
    ctx.lineWidth = 2.5
    ctx.strokeStyle = '#0F1214'
    ctx.stroke()
  }
  ctx.restore()
}
