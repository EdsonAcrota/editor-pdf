import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as PE,
} from 'react'
import { LoaderCircle } from 'lucide-react'
import { api, clamp, layout, round, spec, turn, keepOnPage, type Block, type Sheet, type Mode } from './model'

export function Raster({
  p,
  session,
  scale,
  active,
  preview = false,
  reading = false,
  thumb = false,
  onPaint,
}: {
  p: Sheet
  session: string
  scale: number
  active?: string
  preview?: boolean
  reading?: boolean
  thumb?: boolean
  onPaint?: (ids: string[]) => void
}) {
  const ref = useRef<HTMLDivElement>(null)
  const [visible, show] = useState(!thumb)
  const [frame, setFrame] = useState<{ url: string; hidden: string[] }>()
  const url = frame?.url
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (!thumb || !ref.current) return
    const obs = new IntersectionObserver((results) => show(results[0].isIntersecting), {
      rootMargin: '350px',
    })
    obs.observe(ref.current)
    return () => obs.disconnect()
  }, [thumb])
  const drawing = preview || thumb
  const payload =
    visible && (!p.blank || p.newFields?.length || (drawing && p.blocks.length))
      ? JSON.stringify({
          key: session,
          page: spec(p, active, drawing),
          preview: drawing,
          reading,
          scale: Math.max(0.001, Math.min(10, round(scale * (thumb ? 2 : Math.max(1.7, devicePixelRatio))))),
        })
      : ''
  useEffect(() => {
    if (!payload) {
      setFrame(undefined)
      setBusy(false)
      setError('')
      return
    }
    const controller = new AbortController()
    const timer = window.setTimeout(
      async () => {
        try {
          setBusy(true)
          const body = JSON.parse(payload)
          const result = await api('render', body, controller.signal)
          const blob = await result.blob()
          if (!controller.signal.aborted) {
            setFrame({ url: URL.createObjectURL(blob), hidden: drawing ? [] : body.page.hidden })
            setError('')
          }
        } catch (e) {
          if (!controller.signal.aborted) setError((e as Error).message)
        } finally {
          if (!controller.signal.aborted) setBusy(false)
        }
      },
      thumb ? 230 : 0,
    )
    return () => {
      controller.abort()
      clearTimeout(timer)
    }
  }, [payload, thumb])
  useEffect(
    () => () => {
      if (url) URL.revokeObjectURL(url)
    },
    [url],
  )
  return (
    <div ref={ref} className="raster">
      {frame && (
        <img
          src={frame.url}
          onLoad={() => onPaint?.(frame.hidden)}
          alt={thumb ? 'Miniatura' : 'Documento PDF'}
          draggable={false}
        />
      )}
      {!url && busy && <LoaderCircle className="spin" />}
      {error && <span role="alert">{thumb ? 'Sin vista previa' : error}</span>}
    </div>
  )
}
export function Thumb({ p, session }: { p: Sheet; session: string }) {
  return (
    <div className="thumb" style={{ aspectRatio: p.w / p.h }}>
      <Raster p={p} session={session} scale={Math.min(150 / p.w, 220 / p.h)} thumb />
    </div>
  )
}
type Props = {
  p: Sheet
  session: string
  scale: number
  mode: Mode
  selected?: string
  editing: boolean
  select: (id?: string, edit?: boolean) => void
  change: (delta: Partial<Block>, group?: string) => void
  add: (x: number, y: number, w?: number, h?: number) => void
  matches: string[]
}
type Drag = { b?: Block; handle: string; x: number; y: number; moved: boolean }
export function Canvas({ p, session, scale, mode, selected, editing, select, change, add, matches }: Props) {
  const ref = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLTextAreaElement>(null)
  const ghost = useRef<string | undefined>(undefined)
  const drag = useRef<Drag | null>(null)
  const [draft, setDraft] = useState<Block>()
  const [hidden, setHidden] = useState<string[]>([])
  const [mark, setMark] = useState<CSSProperties>()
  const cursor = useRef<number | undefined>(undefined)
  const preview = mode === 'preview',
    active = editing ? selected : undefined
  useLayoutEffect(() => {
    if (!active || !input.current) return
    const t = input.current
    t.focus({ preventScroll: true })
    if (cursor.current === undefined) t.select()
    else t.setSelectionRange(cursor.current, cursor.current)
    cursor.current = undefined
  }, [active])
  function point(e: PE) {
    const box = ref.current!.getBoundingClientRect()
    return {
      x: round(clamp((e.clientX - box.left) / scale, 0, p.w)),
      y: round(clamp((e.clientY - box.top) / scale, 0, p.h)),
    }
  }
  function down(e: PE<HTMLDivElement>) {
    if (preview || e.button !== 0 || e.target === input.current) return
    const target = e.target as HTMLElement
    const id = target.closest<HTMLElement>('[data-id]')?.dataset.id
    const b = mode === 'edit' ? p.blocks.find((o) => o.id === id) : undefined
    const handle = target.dataset.handle || ''
    e.preventDefault()
    ref.current?.setPointerCapture(e.pointerId)
    ghost.current = undefined
    const raster = ref.current?.querySelector<HTMLImageElement>('.raster img')
    if (b?.embedded && raster?.naturalWidth) {
      const crop = document.createElement('canvas')
      const factor = Math.min(2, 1400 / Math.max(b.w, b.h))
      crop.width = Math.max(1, b.w * factor)
      crop.height = Math.max(1, b.h * factor)
      const sx = raster.naturalWidth / p.w,
        sy = raster.naturalHeight / p.h
      crop
        .getContext('2d')
        ?.drawImage(raster, b.x * sx, b.y * sy, b.w * sx, b.h * sy, 0, 0, crop.width, crop.height)
      ghost.current = crop.toDataURL()
    }
    drag.current = { ...point(e), b, moved: false, handle }
    if (b) select(b.id, false)
    else if (mode === 'edit') select()
  }
  function move(e: PE<HTMLDivElement>) {
    const d = drag.current
    if (!d) return
    const pt = point(e),
      dx = pt.x - d.x,
      dy = pt.y - d.y
    if (!d.moved && Math.hypot(dx, dy) * scale < 3) return
    d.moved = true
    const { b, handle } = d
    if (!b) {
      if (mode === 'mark' || mode === 'text')
        setMark({
          left: Math.min(pt.x, d.x),
          top: Math.min(pt.y, d.y),
          width: Math.abs(dx),
          height: Math.abs(dy),
        })
      return
    }
    if (!handle || handle === 'move') {
      setDraft(keepOnPage({ ...b, x: round(b.x + dx), y: round(b.y + dy) }, p))
    } else {
      const left = handle.includes('w'),
        top = handle.includes('n')
      const local = turn(dx, dy, -(b.angle || 0))
      let w = clamp(
        b.w + local.x * (left ? -1 : 1),
        Math.max(6, b.kind === 'text' ? b.size * 0.65 : 6),
        b.angle ? Math.hypot(p.w, p.h) : left ? b.x + b.w : p.w - b.x,
      )
      let h = handle.length === 2 ? clamp(b.h + dy * (top ? -1 : 1), 4, top ? b.y + b.h : p.h - b.y) : b.h
      if (b.kind === 'image' && handle.length === 2 && !e.shiftKey) {
        const limit = (top ? b.y + b.h : p.h - b.y) / b.h
        const ratio = Math.min(limit, w / b.w)
        w = b.w * ratio
        h = b.h * ratio
      }
      const size =
        b.kind === 'text' && handle.length === 2 ? clamp(round((b.size * w) / b.w), 2, 600) : b.size
      const rect = layout({ ...b, x: left ? b.x + b.w - w : b.x, w, h, size, fixed: true }, p)
      const move = turn(left ? b.w - w : 0, top ? b.h - rect.h : 0, b.angle)
      setDraft({ ...rect, x: b.x + move.x, y: b.y + move.y })
    }
  }
  function up(e: PE<HTMLDivElement>) {
    const d = drag.current
    if (!d) return
    const pt = point(e),
      b = d.b
    drag.current = null
    setMark(undefined)
    setDraft(undefined)
    if (draft && b && d.moved) change(draft)
    else if (b && !d.handle && !d.moved && b.kind === 'text') {
      // Place the insertion point at the nearest glyph on a single click.
      const mirror = ref.current!.querySelector<HTMLElement>('[data-current="true"] .mirror')
      if (mirror) {
        const range = (
          document as Document & { caretRangeFromPoint?: (x: number, y: number) => Range | null }
        ).caretRangeFromPoint?.(e.clientX, e.clientY)
        if (range && mirror.contains(range.startContainer)) cursor.current = range.startOffset
      }
      select(b.id, true)
    } else if (!b && (mode === 'text' || mode === 'mark')) {
      const dx = Math.abs(pt.x - d.x),
        dy = Math.abs(pt.y - d.y)
      if (dx > 6) add(Math.min(pt.x, d.x), Math.min(pt.y, d.y), dx, dy)
      else add(d.x, d.y)
    }
  }
  const zoomVars = { '--inv': 1 / scale } as CSSProperties
  return (
    <div className="sheetFrame" style={{ width: p.w * scale, height: p.h * scale }}>
      <div
        className={'paper mode-' + mode}
        ref={ref}
        style={{ ...zoomVars, width: p.w, height: p.h, transform: 'scale(' + scale + ')' }}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={() => {
          drag.current = null
          setDraft(undefined)
          setMark(undefined)
        }}
      >
        <Raster
          p={p}
          session={session}
          scale={scale}
          active={draft?.id || active}
          preview={preview}
          onPaint={setHidden}
        />
        {!preview &&
          p.blocks.map((original) => {
            if (original.embedded && p.ocr) return null
            const b = draft?.id === original.id ? draft : original
            const chosen = selected === b.id,
              writing = active === b.id
            // Keep the printed glyphs visible until the replacement background is ready.
            const ready = !b.native || hidden.includes(b.id)
            const shown = ready && (b.changed || writing || b === draft)
            const format: CSSProperties = {
              fontFamily: '"' + b.font + '"',
              fontWeight: b.bold ? 700 : 400,
              fontStyle: b.italic ? 'italic' : 'normal',
              fontSize: b.size,
              lineHeight: b.lineHeight,
              letterSpacing: b.letterSpacing,
              color: ready ? b.color : 'transparent',
              textAlign: b.align,
              textDecoration:
                [b.underline ? 'underline' : '', b.strike ? 'line-through' : ''].join(' ').trim() || 'none',
            }
            return (
              <div
                key={b.id}
                className={
                  'object ' +
                  b.kind +
                  (b.embedded ? ' embedded' : '') +
                  (chosen ? ' selected' : '') +
                  (matches.includes(b.id) ? ' match' : '')
                }
                data-current={chosen}
                data-id={b.id}
                aria-label={
                  b.kind === 'text' ? b.text.slice(0, 96) : b.kind === 'image' ? 'Imagen' : 'Resaltado'
                }
                style={{
                  left: b.x,
                  top: b.y,
                  width: b.w,
                  height: b.h,
                  transformOrigin: '0 0',
                  transform: b.angle ? 'rotate(' + b.angle + 'deg)' : undefined,
                }}
              >
                {b.kind === 'text' ? (
                  writing ? (
                    <textarea
                      ref={input}
                      aria-label="Editar contenido del texto"
                      value={b.text}
                      style={format}
                      spellCheck={false}
                      onChange={(e) => change({ text: e.target.value }, 'typing')}
                      onKeyDown={(e) => {
                        if (e.key === 'Escape' || (e.key === 'Enter' && (e.ctrlKey || e.metaKey))) {
                          e.preventDefault()
                          e.stopPropagation()
                          select(b.id, false)
                        }
                      }}
                    />
                  ) : (
                    <div className="mirror" style={{ ...format, opacity: shown ? 1 : 0 }}>
                      {b.text}
                    </div>
                  )
                ) : b.kind === 'image' ? (
                  b.embedded ? (
                    b === draft &&
                    ghost.current && (
                      <img alt="" src={ghost.current} style={{ opacity: 0.78 }} draggable={false} />
                    )
                  ) : (
                    <img alt="" src={b.data} draggable={false} />
                  )
                ) : (
                  <div className="highlight" style={{ background: b.color }} />
                )}
                {chosen && (
                  <>
                    {['n', 's', 'w', 'e'].map((edge) => (
                      <span key={edge} data-handle="move" className={'edge ' + edge} />
                    ))}
                    {['nw', 'ne', 'w', 'e', 'sw', 'se'].map((key) => (
                      <span key={key} className={'handle ' + key} data-handle={key} />
                    ))}
                  </>
                )}
              </div>
            )
          })}
        {mark && <div className="dragShape" style={mark} />}
      </div>
    </div>
  )
}
