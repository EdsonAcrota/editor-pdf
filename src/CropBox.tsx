import { useRef, type PointerEvent } from 'react'
import { Raster } from './Canvas'
import { clamp, type Sheet } from './model'

export function CropBox({
  page,
  session,
  box,
  setBox,
}: {
  page: Sheet
  session: string
  box: number[]
  setBox: (b: number[]) => void
}) {
  const start = useRef<number[]>([])
  const scale = Math.min(420 / page.w, 360 / page.h)
  function point(e: PointerEvent) {
    const r = e.currentTarget.getBoundingClientRect()
    return [clamp((e.clientX - r.left) / r.width, 0, 1), clamp((e.clientY - r.top) / r.height, 0, 1)]
  }
  return (
    <>
      <div
        className="thumb cropFrame"
        style={{ width: page.w * scale, maxWidth: '100%', aspectRatio: page.w / page.h }}
        onPointerDown={(e) => {
          start.current = point(e)
          e.currentTarget.setPointerCapture(e.pointerId)
        }}
        onPointerMove={(e) => {
          if (!e.currentTarget.hasPointerCapture(e.pointerId)) return
          const [x, y] = start.current,
            [u, v] = point(e)
          setBox([Math.min(x, u), Math.min(y, v), Math.max(x, u), Math.max(y, v)])
        }}
      >
        <Raster p={page} scale={scale} session={session} preview />
        <div
          style={{
            position: 'absolute',
            left: box[0] * 100 + '%',
            top: box[1] * 100 + '%',
            width: (box[2] - box[0]) * 100 + '%',
            height: (box[3] - box[1]) * 100 + '%',
            outline: '2px solid var(--blue)',
            boxShadow: '0 0 0 500px #13274788',
          }}
        />
      </div>
      <small>
        Se conserva el mismo porcentaje de cada hoja. Vista previa de{' '}
        {Math.round(((box[2] - box[0]) * page.w * 25.4) / 72)} ×{' '}
        {Math.round(((box[3] - box[1]) * page.h * 25.4) / 72)} mm.
      </small>
    </>
  )
}
