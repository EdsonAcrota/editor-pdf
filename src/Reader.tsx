import { useState, useRef, useLayoutEffect, useEffect, useMemo, type RefObject } from 'react'
import { MousePointer2, Hand, Ruler, NotebookPen, Languages, Plus } from 'lucide-react'
import { Translation, MeasurePanel } from './ReadingPopup'
import {
  NoteMark,
  NotesPanel,
  type Note,
  type Box,
  selectionBoxes,
  validBoxes,
  useNoteExport,
} from './NotesPanel'
import { Raster } from './Canvas'
import { api, desktopToken, type Block, type Doc, type Sheet, save, turn, uid, widthOf } from './model'
import { readingOrder } from './structureModel'

type Point = { x: number; y: number; page: number }
type Scale = { ratio: number; unit: string }
const pageId = (p: Sheet) => String(p.src ?? p.uid)

// A PDF can switch fonts inside a word (e.g. signi | fi | cant).
// Join touching glyph runs only in the selection layer, keeping the original
// block IDs, style boundaries and editor geometry intact.
function selectableWords(blocks: Block[]) {
  type Word = { text: string; left: number; width: number }
  const result = new Map<Block, Word[][]>()
  let previous: { word: Word; end: number; baseline: number; size: number; angle: number } | undefined
  for (const b of blocks) {
    const lines = b.lines?.length ? b.lines : b.text.split('\n')
    if (b.changed || !b.wordLayout || b.wordLayout.length !== lines.length) {
      previous = undefined
      continue
    }
    const angle = b.angle || 0
    const origin = turn(b.x, b.y, -angle)
    const rows: Word[][] = []
    for (const [k, line] of lines.entries()) {
      const layout = b.wordLayout[k]
      const tokens = line.match(/\S+/gu) || []
      if (!tokens.length || layout.length !== 1 + 2 * tokens.length) {
        previous = undefined
        break
      }
      const baseline = origin.y + layout[0] + b.h / lines.length / 2 + 0.35 * b.size
      const row: Word[] = []
      for (const [n, text] of tokens.entries()) {
        const left = layout[1 + n * 2],
          width = layout[2 + n * 2]
        const start = origin.x + left
        if (previous && k === 0 && n === 0 && angle === previous.angle && !/^\s/u.test(line)) {
          const em = Math.min(previous.size, b.size)
          const gap = start - previous.end
          if (
            Math.abs(baseline - previous.baseline) < 0.13 * em &&
            gap >= -0.12 * em &&
            gap <= 0.08 * em &&
            /[\p{L}\p{M}]$/u.test(previous.word.text) &&
            /^[\p{L}\p{M}]/u.test(text)
          ) {
            previous.word.text += text
            previous.word.width += gap + width
            previous.end = start + width
            continue
          }
        }
        const word = { text, left, width }
        row.push(word)
        previous = { word, end: start + width, baseline, size: b.size, angle }
      }
      if (/\s$/u.test(line)) previous = undefined
      rows.push(row)
    }
    if (rows.length === lines.length) result.set(b, rows)
  }
  return result
}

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
  const blocks = useMemo(() => (visible && selectable ? readingOrder(p) : []), [visible, selectable, p])
  const wordRows = useMemo(() => selectableWords(blocks), [blocks])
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
          <Raster p={p} session={session} scale={scale} preview reading />
          {selectable &&
            blocks.map((b) => {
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
                    pointerEvents: wordRows.has(b) ? 'none' : undefined,
                    transform: 'rotate(' + (b.angle || 0) + 'deg)',
                  }}
                >
                  {lines.map((line, k) => {
                    const layout = b.wordLayout?.[k]
                    const words = wordRows.get(b)?.[k]
                    if (layout && words) {
                      if (!words.length) return null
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
                          {words.map(({ text: word, left, width }, n) => {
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
  commitDraft?: RefObject<(() => void) | null>
  hit?: { idx: number; block: Block }
  active: boolean
}
export function Reader({ doc, pages, i, surface, scaleFor, go, track, active, commitDraft, hit }: Props) {
  const [mode, modeSet] = useState<'select' | 'hand' | 'measure'>('select')
  const [selection, select] = useState('')
  const [anchor, place] = useState<DOMRect>()
  const [auto, enable] = useState(import.meta.env.MODE !== 'pages')
  const [pinning, pin] = useState(false)
  const selectedBoxes = useRef<Box[]>([])
  useEffect(() => {
    if (!active) return
    function dismiss(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        pin(false)
        select('')
        show(false)
        modeSet('select')
      }
    }
    window.addEventListener('keydown', dismiss)
    return () => window.removeEventListener('keydown', dismiss)
  }, [active])
  const [draft, edit] = useState<Note>()
  const returnToList = useRef(false)
  const [list, show] = useState(false)
  const [error, warn] = useState('')
  const storage = 'pliego-notes-' + doc.fingerprint
  function read(): Note[] {
    if (desktopToken) return doc.reading?.notes || []
    try {
      return JSON.parse(localStorage.getItem(storage) || '[]')
    } catch {
      return []
    }
  }
  const [notes, setNotes] = useState(read)
  useEffect(() => {
    if (!desktopToken || !active) return
    let alive = true
    const pending = doc.noteWrite
    Promise.resolve(pending).then(() => api('desktop/reading', { key: doc.key }))
      .then((r) => r.json())
      .then((data) => {
        if (alive && pending === doc.noteWrite) {
          doc.reading = data
          setNotes(data.notes)
        }
      })
      .catch(() => warn('No se pudieron cargar las notas de Windows.'))
    return () => {
      alive = false
    }
  }, [doc.key, active])
  useEffect(() => {
    if (!desktopToken || !active) return
    const timer = setTimeout(
      () =>
        api('desktop/position', { key: doc.key, page: i }).catch(() =>
          warn('No se pudo guardar la posición.'),
        ),
      250,
    )
    return () => clearTimeout(timer)
  }, [doc.key, i, active])
  const pageIndex = (n: Note) => pages.findIndex((p) => pageId(p) === n.page)
  const files = useNoteExport(doc, pages, notes, pageIndex)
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
    if (desktopToken) {
      doc.reading = { page: i, notes: next }
      doc.noteWrite = Promise.resolve(doc.noteWrite).catch(() => {})
        .then(async () => {
          const result = await (await api('desktop/notes', { key: doc.key, notes: next })).json()
          warn(result.warning || '')
        })
      doc.noteWrite.catch(() => warn('No se pudo guardar en Windows. Exporta las notas antes de salir.'))
      return
    }
    try {
      localStorage.setItem(storage, JSON.stringify(next))
      warn('')
    } catch {
      warn('No se pudo guardar localmente. Exporta las notas antes de salir.')
    }
  }
  function finishNote() {
    edit(undefined)
    show(returnToList.current)
    select('')
  }
  function commit() {
    if (!draft?.text.trim()) return
    const next = { ...draft, text: draft.text.trim() }
    store(notes.some(n => n.id === next.id) ? notes.map(n => n.id === next.id ? next : n) : [...notes, next])
    finishNote()
  }
  useLayoutEffect(() => {
    if (!commitDraft) return
    commitDraft.current = list && !pinning ? commit : null
    return () => { commitDraft.current = null }
  })
  function note(fromList = false) {
    returnToList.current = fromList
    if (!draft)
      edit({
        id: uid(),
        page: pageId(selection ? pages[selectionPage.current] || current : current),
        quote: selection,
        boxes: selection ? selectedBoxes.current : undefined,
        text: '',
        color: 'blue',
      })
    change('select')
    show(true)
  }
  async function restore(file: File) {
    try {
      const data = JSON.parse(await file.text())
      if (
        data.fingerprint !== doc.fingerprint ||
        !Array.isArray(data.notes) ||
        !data.notes.every(
          (n: Note) =>
            n && validBoxes(n.boxes) && [n.id, n.page, n.quote, n.text].every((v) => typeof v === 'string'),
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
      if (desktopToken) return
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
    pin(false)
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
            if (
              import.meta.env.MODE === 'pages' &&
              !auto &&
              !confirm(
                'Las selecciones sin traducción local se enviarán a Google Translate. ¿Activar la traducción automática?',
              )
            )
              return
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
        <button
          title="Notas"
          aria-pressed={list && !draft}
          onClick={() => {
            if (!list && mode === 'measure') change('select')
            show(!list)
          }}
        >
          <NotebookPen />
          Notas · {notes.length}
        </button>
        <button title="Anotar" aria-pressed={list && !!draft} onClick={() => note()}>
          <Plus />+ Anotar
        </button>
      </div>
      {active && !list && selection && anchor && auto && (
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
      {pinning && (
        <div className="pinPrompt">
          Selecciona texto o haz clic en un punto de la hoja
          <button
            onClick={() => {
              pin(false)
              show(true)
            }}
          >
            Cancelar
          </button>
        </div>
      )}
      {list && !pinning && (
        <NotesPanel
          saveDraft={commit}
          notes={notes}
          draft={draft}
          edit={(next) => {
            if (!next) return finishNote()
            if (!draft) returnToList.current = true
            edit(next)
          }}
          create={() => note(true)}
          pageIndex={pageIndex}
          files={files}
          close={() => show(false)}
          pin={() => {
            change('select')
            window.getSelection()?.removeAllRanges()
            pin(true)
          }}
          go={(note) => {
            go(pageIndex(note))
            requestAnimationFrame(() => {
              const mark = surface.current?.querySelector<HTMLElement>(
                '[data-note="' + CSS.escape(note.id) + '"]',
              )
              mark?.scrollIntoView({ block: 'center', inline: 'nearest' })
              mark?.focus({ preventScroll: true })
            })
          }}
          store={store}
          restore={restore}
          download={() =>
            save(
              new Blob(
                [
                  JSON.stringify(
                    {
                      document: doc.name,
                      fingerprint: doc.fingerprint,
                      notes: notes.map((n) => ({ ...n, pageNumber: pageIndex(n) + 1 || null })),
                    },
                    null,
                    2,
                  ),
                ],
                {
                  type: 'application/json',
                },
              ),
              doc.name + '.notas.json',
            )
          }
        />
      )}
      <div
        ref={surface}
        className={'surface reading ' + mode + (pinning ? ' pinning' : '')}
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
            const page =
              range?.rangeCount && !range.isCollapsed
                ? range.getRangeAt(0).startContainer.parentElement?.closest<HTMLElement>('[data-page]')
                : null
            selectionPage.current = page ? Number(page.dataset.page) : i
            if (pinning && draft) {
              const sheet = page || (event.target as HTMLElement).closest<HTMLElement>('.sheetFrame')
              if (!sheet) return
              const rect = sheet.getBoundingClientRect()
              const boxes =
                page && range
                  ? selectionBoxes(range.getRangeAt(0), sheet)
                  : [
                      {
                        x: (event.clientX - rect.left) / rect.width,
                        y: (event.clientY - rect.top) / rect.height,
                        w: 0,
                        h: 0,
                      },
                    ]
              edit({
                ...draft,
                page: pageId(pages[Number(sheet.dataset.page)]),
                boxes,
                quote: page && range ? range.toString().trim().replace(/\s+/g, ' ') : draft.quote,
              })
              pin(false)
              show(true)
              return
            }
            if (range?.rangeCount && !range.isCollapsed && page) {
              selectedBoxes.current = selectionBoxes(range.getRangeAt(0), page)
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
              {hit?.idx === n && <div className="readHit" aria-hidden style={{
                left: hit.block.x * scale, top: hit.block.y * scale,
                width: hit.block.w * scale, height: hit.block.h * scale,
                transform: 'rotate(' + (hit.block.angle || 0) + 'deg)',
              }} />}
              {mode === 'select' &&
                !pinning &&
                notes
                  .filter((note) => note.page === pageId(p))
                  .map((note) => (
                    <NoteMark
                      key={note.id}
                      note={note}
                      open={() => {
                        select('')
                        returnToList.current = false
                        edit(note)
                        show(true)
                      }}
                    />
                  ))}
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
