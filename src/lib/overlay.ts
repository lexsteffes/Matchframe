// Zeichnungen über dem Video. Koordinaten sind normiert (0..1),
// damit sie in Vorschau und Export (andere Auflösung) gleich aussehen.

export interface ArrowShape {
  kind: 'arrow'
  x1: number
  y1: number
  x2: number
  y2: number
  color: string
}

export type Shape = ArrowShape

export type Ctx2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D

export function drawShapes(ctx: Ctx2D, w: number, h: number, shapes: Shape[]) {
  const scale = w / 1280 // Linienstärke relativ zur Bildbreite
  for (const s of shapes) {
    if (s.kind === 'arrow') drawArrow(ctx, s, w, h, scale)
  }
}

function drawArrow(ctx: Ctx2D, a: ArrowShape, w: number, h: number, scale: number) {
  const x1 = a.x1 * w
  const y1 = a.y1 * h
  const x2 = a.x2 * w
  const y2 = a.y2 * h
  const angle = Math.atan2(y2 - y1, x2 - x1)
  const head = 22 * scale
  ctx.save()
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  ctx.shadowColor = 'rgba(0,0,0,0.45)'
  ctx.shadowBlur = 6 * scale
  ctx.strokeStyle = a.color
  ctx.fillStyle = a.color
  ctx.lineWidth = 6 * scale
  ctx.beginPath()
  ctx.moveTo(x1, y1)
  ctx.lineTo(x2 - Math.cos(angle) * head * 0.6, y2 - Math.sin(angle) * head * 0.6)
  ctx.stroke()
  ctx.beginPath()
  ctx.moveTo(x2, y2)
  ctx.lineTo(x2 - head * Math.cos(angle - 0.45), y2 - head * Math.sin(angle - 0.45))
  ctx.lineTo(x2 - head * Math.cos(angle + 0.45), y2 - head * Math.sin(angle + 0.45))
  ctx.closePath()
  ctx.fill()
  ctx.restore()
}
