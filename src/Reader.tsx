import { useState, useRef, useLayoutEffect, useEffect, type RefObject } from 'react'
import { MousePointer2, Hand, Ruler, NotebookPen, Languages, Plus, Trash2 } from 'lucide-react'
import { Translation, MeasurePanel } from './ReadingPopup'
import { Raster } from './Canvas'
import { type Doc, type Sheet, save, uid, widthOf } from './model'
import { readingOrder } from './structureModel'

type Note = { id: string; page: string; quote: string; text: string }
type Point = { x: number; y: number; page: number }
type Scale = { ratio: number; unit: string }
const pageId = (p: Sheet) => String(p.src ?? p.uid)

function VisiblePage({
  p,
  scale,
  session,
  selectable,
}: {
  p: Sheet
  scale: number
  session: string
  selectable: boolean
}) {
  const ref = useRef<HTMLDivElement>(null)
  const [visible, set] = useState(false)
  useEffect(() => {
    const observer = new IntersectionObserver(([item]) => set(item.isIntersecting), { rootMargin: '650px' })
    observer.observe(ref.current!)
    return () => observer.disconnect()
  }, [])
  return (
    <div
      ref={ref}
      className="paper"
      translate="no"
      style={{ width: p.w, height: p.h, transform: 'scale(' + scale + ')' }}
    >
      {visible && (
        <>
          <Raster p={p} session={session} scale={scale} preview />
          {selectable &&
            readingOrder(p).map((b) => {
              const lines = b.lines?.length ? b.lines : b.text.split('\n')
              return (
                <div
                  key={b.id}
                  className="readText"
                  style={{
                    left: b.x,
                    top: b.y,
                    fontSize: b.size,
                    fontFamily: b.font,
                    fontWeight: b.bold ? 700 : 400,
                    fontStyle: b.italic ? 'italic' : 'normal',
                    lineHeight: b.h / lines.length + 'px',
                    width: b.w,
                    height: b.h,
                    pointerEvents: b.wordLayout && !b.changed ? 'none' : undefined,
                    transform: 'rotate(' + (b.angle || 0) + 'deg)',
                  }}
                >
                  {lines.map((line, k) => {
                    const layout = !b.changed && b.wordLayout?.[k]
                    const words = layout && line.match(/\S+/g)
                    if (layout && words && layout.length === 1 + 2 * words.length) {
                      return (
                        <div
                          key={k}
                          style={{
                            position: 'absolute',
                            top: layout[0],
                            height: b.h / lines.length,
                            width: b.w,
                          }}
                        >
                          {words.map((word, n) => {
                            const left = layout[1 + n * 2],
                              width = layout[2 + n * 2]
                            return (
                              <span
                                key={n}
                                className="pdfWord"
                                style={{
                                  left,
                                  transform:
                                    'scaleX(' +
                                    width / Math.max(0.1, widthOf(word, { ...b, letterSpacing: 0 })) +
                                    ')',
                                }}
                              >
                                {word + ' '}
                              </span>
                            )
                          })}
                        </div>
                      )
                    }
                    return (
                      <div
                        key={k}
                        style={{
                          transform:
                            'scaleX(' +
                            Math.min(lines.length > 1 ? 1 : 5, b.w / Math.max(1, widthOf(line, b))) +
                            ')',
                        }}
                      >
                        {line}
                      </div>
                    )
                  })}
                </div>
              )
            })}
        </>
      )}
    </div>
  )
}

type Props = {
  doc: Doc
  pages: Sheet[]
  i: number
  surface: RefObject<HTMLDivElement | null>
  scaleFor: (p: Sheet) => number
  go: (n: number) => void
  track: (n: number) => void
  active: boolean
}
export function Reader({ doc, pages, i, surface, scaleFor, go, track, active }: Props) {
  const [mode, modeSet] = useState<'select' | 'hand' | 'measure'>('select')
  const [selection, select] = useState('')
  const [anchor, place] = useState<DOMRect>()
  const [auto, enable] = useState(true)
  useEffect(() => {
    if (!active) return
    function dismiss(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        select('')
        show(false)
        modeSet('select')
      }
    }
    window.addEventListener('keydown', dismiss)
    return () => window.removeEventListener('keydown', dismiss)
  }, [active])
  const [list, show] = useState(false)
  const [error, warn] = useState('')
  const storage = 'pliego-notes-' + doc.fingerprint
  function read(): Note[] {
    try {
      return JSON.parse(localStorage.getItem(storage) || '[]')
    } catch {
      return []
    }
  }
  const [notes, setNotes] = useState(read)
  const [points, setPoints] = useState<Point[]>([])
  const [calibration, calibrate] = useState<Record<string, Scale>>({})
  const [unit, setUnit] = useState('m')
  const [real, setReal] = useState('')
  const drag = useRef<number[]>([])
  const scrolling = useRef(-1)
  const lastPage = useRef('')
  const selectionPage = useRef<number>(0)
  const current = pages[i]
  const target = points[0]?.page ?? i
  const factor = calibration[pages[target]?.uid]
  const length = points.length === 2 ? Math.hypot(points[0].x - points[1].x, points[0].y - points[1].y) : 0
  function store(next: Note[]) {
    setNotes(next)
    try {
      localStorage.setItem(storage, JSON.stringify(next))
      warn('')
    } catch {
      warn('No se pudo guardar localmente. Exporta las notas antes de salir.')
    }
  }
  function note(existing?: Note) {
    const text = prompt('Anotación de lectura', existing?.text || '')
    if (!text?.trim()) return
    store(
      existing
        ? notes.map((n) => (n.id === existing.id ? { ...n, text } : n))
        : [
            ...notes,
            {
              id: uid(),
              page: pageId(selection ? pages[selectionPage.current] || current : current),
              quote: selection,
              text,
            },
          ],
    )
    show(true)
    select('')
  }
  async function restore(file: File) {
    try {
      const data = JSON.parse(await file.text())
      if (
        data.fingerprint !== doc.fingerprint ||
        !Array.isArray(data.notes) ||
        !data.notes.every(
          (n: Note) => n && [n.id, n.page, n.quote, n.text].every((v) => typeof v === 'string'),
        )
      )
        throw Error()
      store([...notes, ...data.notes.filter((n: Note) => !notes.some((x) => x.id === n.id))])
    } catch {
      warn('El JSON no corresponde a este PDF o no es válido.')
    }
  }
  useEffect(() => {
    const update = (e: StorageEvent) => {
      if (e.key === storage) setNotes(read())
    }
    window.addEventListener('storage', update)
    return () => window.removeEventListener('storage', update)
  }, [storage])
  useLayoutEffect(() => {
    const el = surface.current
    if (!active || !el) return
    if (scrolling.current !== i && lastPage.current !== current.uid)
      el.scrollTop = (el.children[i] as HTMLElement).offsetTop - 18
    if (points.length && points[0].page !== i) setPoints([])
    lastPage.current = current.uid
    scrolling.current = -1
  }, [i, current.uid, active])
  function center() {
    const el = surface.current
    if (!active || !el || !el.clientHeight) return
    const mid = el.scrollTop + el.clientHeight * 0.42
    let a = 0,
      b = pages.length
    while (b - a > 1) {
      const n = (a + b) >> 1
      if ((el.children[n] as HTMLElement).offsetTop <= mid) a = n
      else b = n
    }
    if (a !== i) {
      scrolling.current = a
      track(a)
    }
  }
  function change(next: typeof mode) {
    modeSet(next)
    select('')
    setPoints([])
    show(false)
  }
  return (
    <>
      <div className="readerBar">
        <button title="Seleccionar" aria-pressed={mode === 'select'} onClick={() => change('select')}>
          <MousePointer2 />
          Seleccionar
        </button>
        <button title="Mano" aria-pressed={mode === 'hand'} onClick={() => change('hand')}>
          <Hand />
          Mano
        </button>
        <button
          title="Traducción automática EN → ES · Envía a Google solo las selecciones que no estén en el diccionario"
          aria-pressed={auto}
          onClick={() => {
            enable(!auto)
            change('select')
          }}
        >
          <Languages />
          Traducir
        </button>
        <button title="Medir" aria-pressed={mode === 'measure'} onClick={() => change('measure')}>
          <Ruler />
          Medir
        </button>
        <button title="Notas" aria-pressed={list} onClick={() => show(!list)}>
          <NotebookPen />
          Notas · {notes.length}
        </button>
        <button title="Anotar" onClick={() => note()}>
          <Plus />+ Anotar
        </button>
      </div>
      {active && selection && anchor && auto && (
        <Translation
          key={selection}
          session={doc.key}
          text={selection}
          anchor={anchor}
          close={() => select('')}
        />
      )}
      {mode === 'measure' && (
        <MeasurePanel close={() => change('select')}>
          {!factor ? (
            <>
              <b>Calibrar</b>
              {length ? (
                <>
                  <input
                    type="number"
                    aria-label="Distancia real"
                    value={real}
                    min="0"
                    placeholder="Distancia real"
                    onChange={(e) => setReal(e.target.value)}
                  />
                  <select aria-label="Unidad" value={unit} onChange={(e) => setUnit(e.target.value)}>
                    {['mm', 'cm', 'm', 'km', 'ft', 'in'].map((u) => (
                      <option key={u}>{u}</option>
                    ))}
                  </select>
                  <button
                    className="primary"
                    disabled={!(+real > 0)}
                    onClick={() => {
                      calibrate({ ...calibration, [pages[target].uid]: { ratio: +real / length, unit } })
                      setPoints([])
                    }}
                  >
                    Fijar escala
                  </button>
                </>
              ) : (
                'Marca dos extremos de una distancia conocida.'
              )}
            </>
          ) : (
            <>
              <strong>
                {length
                  ? (length * factor.ratio).toLocaleString('es-PE', { maximumSignificantDigits: 6 }) +
                    ' ' +
                    factor.unit
                  : 'Marca dos puntos para medir'}
              </strong>
              <button
                onClick={() => {
                  const next = { ...calibration }
                  delete next[pages[target].uid]
                  calibrate(next)
                  setPoints([])
                }}
              >
                Recalibrar
              </button>
            </>
          )}
          <small>Pág. {target + 1}</small>
          <button onClick={() => setPoints([])}>Limpiar</button>
        </MeasurePanel>
      )}
      {error && (
        <div role="alert" className="error2">
          {error}
        </div>
      )}
      {list && (
        <section className="noteList">
          <b>Notas locales de este PDF</b>
          <button
            onClick={() =>
              save(
                new Blob([JSON.stringify({ fingerprint: doc.fingerprint, notes }, null, 2)], {
                  type: 'application/json',
                }),
                doc.name + '.notas.json',
              )
            }
          >
            Exportar JSON
          </button>
          <label>
            Importar JSON
            <input
              type="file"
              accept=".json"
              onChange={(e) => {
                if (e.target.files?.[0]) restore(e.target.files[0])
                e.target.value = ''
              }}
            />
          </label>
          {notes.map((n) => {
            const index = pages.findIndex((p) => pageId(p) === n.page)
            return (
              <div key={n.id}>
                <button disabled={index < 0} onClick={() => go(index)}>
                  Pág. {index + 1}
                </button>
                <span>
                  {n.quote && <q>{n.quote} </q>}
                  {n.text}
                </span>
                <button onClick={() => note(n)}>Editar</button>
                <button
                  title="Eliminar nota"
                  onClick={() => {
                    if (confirm('¿Eliminar nota?')) store(notes.filter((x) => x !== n))
                  }}
                >
                  <Trash2 />
                </button>
              </div>
            )
          })}
        </section>
      )}
      <div
        ref={surface}
        className={'surface reading ' + mode}
        onScroll={center}
        onPointerDown={(e) => {
          if (selection) select('')
          if (mode !== 'hand' || e.button !== 0) return
          const el = e.currentTarget
          el.setPointerCapture(e.pointerId)
          drag.current = [e.clientX + el.scrollLeft, e.clientY + el.scrollTop]
        }}
        onPointerMove={(e) => {
          if (mode === 'hand' && e.currentTarget.hasPointerCapture(e.pointerId))
            e.currentTarget.scrollTo(drag.current[0] - e.clientX, drag.current[1] - e.clientY)
        }}
        onMouseUp={(event) => {
          if (mode === 'select') {
            const range = window.getSelection()
            const page = range?.anchorNode?.parentElement?.closest<HTMLElement>('[data-page]')
            selectionPage.current = page ? Number(page.dataset.page) : i
            if (range?.rangeCount && !range.isCollapsed && page) {
              const rects = Array.from(range.getRangeAt(0).getClientRects())
              const rect =
                rects.find((r) => r.top <= event.clientY && r.bottom >= event.clientY) || rects.at(-1)
              place(rect)
              select(range.toString().trim().replace(/\s+/g, ' '))
            } else select('')
          }
        }}
      >
        {pages.map((p, n) => {
          const scale = scaleFor(p)
          return (
            <div
              className="sheetFrame"
              key={p.uid}
              data-page={n}
              style={{ width: p.w * scale, height: p.h * scale }}
              onClick={(e) => {
                if (mode !== 'measure') return
                const rect = e.currentTarget.getBoundingClientRect()
                const pt = { page: n, x: (e.clientX - rect.left) / scale, y: (e.clientY - rect.top) / scale }
                setPoints(points.length === 1 && points[0].page === n ? [points[0], pt] : [pt])
              }}
            >
              <VisiblePage p={p} session={doc.key} scale={scale} selectable={mode === 'select'} />
              {points[0]?.page === n && (
                <svg className="dimension">
                  {points.length === 2 && (
                    <line
                      x1={points[0].x * scale}
                      y1={points[0].y * scale}
                      x2={points[1].x * scale}
                      y2={points[1].y * scale}
                    />
                  )}
                  {points.map((pt, j) => (
                    <circle key={j} cx={pt.x * scale} cy={pt.y * scale} r="4" />
                  ))}
                </svg>
              )}
            </div>
          )
        })}
      </div>
    </>
  )
}
