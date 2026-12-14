import { useEffect, useRef, useState, type PointerEvent } from 'react'
import { Minus, Plus, Eye, EyeOff, ChevronLeft, ChevronRight } from 'lucide-react'
import { Raster } from './Canvas'
import { clamp, type Area, type Sheet } from './model'

export type Hotspot = Area & {
  key: string
  active?: boolean
  badge?: number
  title: string
  choose: () => void
}
type Props = {
  p: Sheet
  session: string
  spots: Hotspot[]
  draw?: string
  finish: (area: Area) => void
  index: number
  count: number
  jump: (index: number) => void
}
function style(area: Area, p: Sheet) {
  return {
    left: (area.x / p.w) * 100 + '%',
    top: (area.y / p.h) * 100 + '%',
    width: (area.w / p.w) * 100 + '%',
    height: (area.h / p.h) * 100 + '%',
  }
}
export function StructureView({ p, session, spots, draw, finish, index, count, jump }: Props) {
  const [zoom, setZoom] = useState(100),
    [visible, setVisible] = useState(true)
  const [box, setBox] = useState<Area>(),
    start = useRef<{ x: number; y: number } | null>(null)
  const [raster, setRaster] = useState(p)
  const frame = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(580)
  useEffect(() => {
    if (raster.uid !== p.uid) {
      setRaster(p)
      frame.current?.scrollTo(0, 0)
      return
    }
    const timer = setTimeout(() => setRaster(p), 260)
    return () => clearTimeout(timer)
  }, [p])
  useEffect(() => {
    const obs = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width))
    obs.observe(frame.current!)
    return () => obs.disconnect()
  }, [])
  useEffect(() => {
    if (draw) setVisible(true)
    setBox(undefined)
    start.current = null
  }, [draw, p.uid])
  const scale = ((width / p.w) * zoom) / 100
  const point = (e: PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect()
    return {
      x: clamp(((e.clientX - rect.left) * p.w) / rect.width, 0, p.w),
      y: clamp(((e.clientY - rect.top) * p.h) / rect.height, 0, p.h),
    }
  }
  const area = (e: PointerEvent<HTMLDivElement>) => {
    const a = start.current!,
      b = point(e)
    const x = Math.min(a.x, b.x),
      y = Math.min(a.y, b.y)
    return { x, y, w: Math.min(Math.abs(a.x - b.x), p.w - x), h: Math.min(Math.abs(a.y - b.y), p.h - y) }
  }
  return (
    <div className="structView">
      <div className="structNav">
        <button title="Hoja anterior" disabled={!index} onClick={() => jump(index - 1)}>
          <ChevronLeft />
        </button>
        <select aria-label="Hoja de trabajo" value={index} onChange={(e) => jump(+e.target.value)}>
          {Array.from({ length: count }, (_, n) => (
            <option key={n} value={n}>
              Página {n + 1} de {count}
            </option>
          ))}
        </select>
        <button title="Hoja siguiente" disabled={index === count - 1} onClick={() => jump(index + 1)}>
          <ChevronRight />
        </button>
        <div style={{ flex: 1 }} />
        <button title="Mostrar u ocultar guías" onClick={() => setVisible(!visible)}>
          {visible ? <Eye /> : <EyeOff />}
        </button>
        <button title="Reducir página" disabled={zoom <= 50} onClick={() => setZoom(zoom - 25)}>
          <Minus />
        </button>
        <button title="Adaptar al ancho" onClick={() => setZoom(100)}>
          {zoom}%
        </button>
        <button title="Ampliar página" disabled={zoom >= 250} onClick={() => setZoom(zoom + 25)}>
          <Plus />
        </button>
      </div>
      <div className="structScroll" ref={frame}>
        <div
          className={'structSheet' + (draw ? ' drawing' : '')}
          style={{ width: (width * zoom) / 100, height: p.h * scale }}
          onPointerDown={(e) => {
            if (!draw || e.button !== 0) return
            e.currentTarget.setPointerCapture(e.pointerId)
            start.current = point(e)
          }}
          onPointerMove={(e) => {
            if (start.current) setBox(area(e))
          }}
          onPointerCancel={() => {
            start.current = null
            setBox(undefined)
          }}
          onPointerUp={(e) => {
            if (!start.current) return
            const r = area(e)
            start.current = null
            setBox(undefined)
            if (r.w >= 8 && r.h >= 8) finish(r)
          }}
        >
          <Raster p={raster} session={session} scale={scale} preview />
          {visible &&
            spots.map((s) => (
              <button
                type="button"
                key={s.key}
                className={'hotspot' + (s.active ? ' active' : '')}
                style={style(s, p)}
                title={s.title}
                aria-label={s.title}
                onClick={s.choose}
              >
                {s.badge !== undefined && <b>{s.badge}</b>}
              </button>
            ))}
          {box && <div className="drawBox" style={style(box, p)} />}
        </div>
      </div>
      {draw && <div className="drawHint">{draw}</div>}
    </div>
  )
}
