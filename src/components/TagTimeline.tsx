import { useEffect, useMemo, useRef, type RefObject } from 'react'
import { fmtTime } from '../lib/format'
import type { Tag } from '../lib/store'
import type { PlayerApi } from './VideoPlayer'

/** Timeline unter dem Video: eine Zeile pro Kategorie, jede Szene als farbiger Balken. */
export function TagTimeline({
  tags,
  categoryOrder,
  duration,
  apiRef,
  selectedId,
  onSelect,
}: {
  tags: Tag[]
  categoryOrder: { name: string; color: string }[]
  duration: number
  apiRef: RefObject<PlayerApi | null>
  selectedId: string | null
  onSelect: (t: Tag) => void
}) {
  const playhead = useRef<HTMLDivElement>(null)

  // Abspielposition flüssig nachführen, ohne React neu zu rendern
  useEffect(() => {
    let raf = 0
    const tick = () => {
      const api = apiRef.current
      if (playhead.current && api && duration) playhead.current.style.left = `${(api.getTime() / duration) * 100}%`
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [apiRef, duration])

  const rows = useMemo(() => {
    const order = [...categoryOrder]
    for (const t of tags) if (!order.some((c) => c.name === t.category)) order.push({ name: t.category, color: t.color })
    return order
      .map((c) => ({ ...c, tags: tags.filter((t) => t.category === c.name) }))
      .filter((r) => r.tags.length > 0 || categoryOrder.some((c) => c.name === r.name))
  }, [tags, categoryOrder])

  const marks = useMemo(() => {
    if (!duration) return []
    const step = duration > 3600 ? 900 : duration > 1200 ? 300 : duration > 300 ? 60 : 15
    const out: number[] = []
    for (let t = 0; t <= duration; t += step) out.push(t)
    return out
  }, [duration])

  if (!duration) return null

  function seekFromEvent(e: React.MouseEvent<HTMLDivElement>) {
    const r = e.currentTarget.getBoundingClientRect()
    apiRef.current?.seek(((e.clientX - r.left) / r.width) * duration)
  }

  return (
    <div className="tl" aria-label="Timeline der getaggten Szenen">
      <div className="tl-grid">
        <div className="tl-labels">
          <div className="tl-scale-label" />
          {rows.map((r) => (
            <div key={r.name} className="tl-label">
              <span className="sw" style={{ background: r.color }} />
              <span className="ellipsis">{r.name}</span>
              <span className="muted">{r.tags.length}</span>
            </div>
          ))}
        </div>
        <div className="tl-tracks" onClick={seekFromEvent}>
          <div className="tl-scale">
            {marks.map((m) => (
              <span key={m} style={{ left: `${(m / duration) * 100}%` }}>
                {fmtTime(m)}
              </span>
            ))}
          </div>
          {rows.map((r) => (
            <div key={r.name} className="tl-track">
              {r.tags.map((t) => (
                <button
                  key={t.id}
                  className={'tl-bar' + (t.id === selectedId ? ' sel' : '')}
                  style={{
                    left: `${(Math.max(0, t.start) / duration) * 100}%`,
                    width: `max(4px, ${((t.end - Math.max(0, t.start)) / duration) * 100}%)`,
                    background: t.color,
                  }}
                  title={`${t.name} · ${fmtTime(t.time)}`}
                  aria-label={`${t.name} bei ${fmtTime(t.time)}`}
                  onClick={(e) => {
                    e.stopPropagation()
                    onSelect(t)
                  }}
                />
              ))}
            </div>
          ))}
          <div className="tl-playhead" ref={playhead} />
        </div>
      </div>
    </div>
  )
}
