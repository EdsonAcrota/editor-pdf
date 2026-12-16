import { scanCandidate } from './model'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import {
  Columns2,
  Table2,
  ClipboardList,
  X,
  ArrowUp,
  ArrowDown,
  MousePointer2,
  Check,
  Download,
  ScanText,
  LoaderCircle,
  MoveRight,
  SquareCheck,
  TextCursorInput,
  Trash2,
  RotateCcw,
  StretchHorizontal,
  TriangleAlert,
  GripVertical,
} from 'lucide-react'
import { StructureView, type Hotspot } from './StructureView'
import { api, bounds, save, spec, uid, issue, type Area, type Field, type Doc, type Sheet } from './model'
import {
  readingOrder,
  shift,
  flowText,
  manualGrid,
  gridValues,
  editCells,
  csv,
  cellKey,
  type Grid,
  type BoxRef,
} from './structureModel'
type Tab = 'flow' | 'tables' | 'forms'
type Drawing = 'text' | 'checkbox' | 'manual'
const tabs = [
  ['flow', 'Columnas', Columns2],
  ['tables', 'Tablas', Table2],
  ['forms', 'Formularios', ClipboardList],
] as const
type Props = {
  pages: Sheet[]
  index: number
  doc: Doc
  close: () => void
  onApply: (pages: Sheet[], n: number, info: string) => void
  scan: (n: number) => void
}
const label = (f: Field) => f.label || f.name
const fieldsOf = (p: Sheet) => [...(p.fields || []), ...(p.newFields || [])]
const focus = (id: string) => {
  const el = document.getElementById(id)
  el?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  el?.focus({ preventScroll: true })
}
function Entry({
  f,
  value,
  set,
  active,
  activate,
}: {
  f: Field
  value: string
  set: (s: string) => void
  active: boolean
  activate: () => void
}) {
  const attrs = {
    id: 'field-' + f.id,
    'aria-label': label(f),
    disabled: f.readOnly,
    value,
    onFocus: activate,
  }
  const name = label(f)
  return (
    <div className={'formEntry' + (active ? ' current' : '')}>
      <label htmlFor={attrs.id}>
        {name}
        {f.required && <em>Obligatorio</em>}
        {f.readOnly && <em>Solo lectura</em>}
      </label>
      {f.kind === 'checkbox' ? (
        <label className="tick">
          <input
            {...attrs}
            type="checkbox"
            checked={value !== '' && value !== 'Off'}
            onChange={(e) => set(e.target.checked ? f.options.find((v) => v !== 'Off') || 'Yes' : 'Off')}
          />
          Marcar casilla
        </label>
      ) : f.kind === 'radio' ? (
        <div className="radioList">
          {f.options.map((o, k) => (
            <label key={o} className="tick">
              <input
                {...attrs}
                id={k ? attrs.id + '-' + k : attrs.id}
                aria-label={o}
                type="radio"
                name={f.id}
                checked={value === o}
                value={o}
                onChange={() => set(o)}
              />
              {o}
            </label>
          ))}
        </div>
      ) : (f.kind === 'list' || f.kind === 'combo') && !f.editable ? (
        <select {...attrs} onChange={(e) => set(e.target.value)}>
          {!f.options.includes(value) && (
            <option value={value} disabled>
              {value || 'Seleccionar…'}
            </option>
          )}
          {f.options.map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
      ) : f.multiline ? (
        <textarea
          {...attrs}
          rows={3}
          maxLength={f.maxLength || undefined}
          onChange={(e) => set(e.target.value)}
        />
      ) : (
        <>
          <input
            {...attrs}
            list={f.editable ? 'options-' + f.id : undefined}
            maxLength={f.maxLength || undefined}
            onChange={(e) => set(e.target.value)}
          />
          {f.editable && (
            <datalist id={'options-' + f.id}>
              {f.options.map((s) => (
                <option key={s}>{s}</option>
              ))}
            </datalist>
          )}
        </>
      )}
      {f.reason && <small>{f.reason}</small>}
    </div>
  )
}
export function Structure({ pages, index, doc, close, onApply, scan }: Props) {
  const [n, setN] = useState(index)
  const page = pages[n]
  const [tab, setTab] = useState<Tab>(fieldsOf(page).length ? 'forms' : 'flow')
  const [draw, setDraw] = useState<Drawing>()
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [discard, setDiscard] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const [active, setActive] = useState('')
  const [custom, setCustom] = useState<string[]>()
  const [group, setGroup] = useState<BoxRef[]>([])
  const [source, setSource] = useState<string>(),
    [ratio, setRatio] = useState(100)
  const [grids, setGrids] = useState<Grid[]>([]),
    [which, setWhich] = useState(0),
    [loading, setLoading] = useState(false)
  const [values, setValues] = useState<Record<string, string>>({})
  const [nr, setNr] = useState(4),
    [nc, setNc] = useState(3)
  const [updates, setUpdates] = useState<Record<string, string>>({})
  const [added, setAdded] = useState<Field[]>([])
  const [editedNew, setEditedNew] = useState<Field[]>()
  const needOcr = scanCandidate(page)
  const ordered = useMemo(() => readingOrder(custom ? { ...page, order: custom } : page), [page, custom])
  const grid = useMemo(() => grids[which] && gridValues(grids[which], page), [grids, which, page])
  const cellChanges = useMemo(() => grid && editCells(page, grid, values), [page, grid, values])
  const modified = !!Object.keys(updates).length || !!added.length || !!editedNew
  const formPage = useMemo(
    () =>
      modified
        ? {
            ...page,
            fieldUpdates: { ...page.fieldUpdates, ...updates },
            newFields: [...(editedNew || page.newFields || []), ...added],
          }
        : page,
    [page, updates, added, editedNew, modified],
  )
  const fields = fieldsOf(formPage)
  const invalidName = useMemo(() => {
    if (!modified) return ''
    const normalize = (s: string) => s.trim().normalize('NFC').toLowerCase()
    const names = new Set(
      pages
        .flatMap((sheet, i) => (i === n ? sheet.fields || [] : fieldsOf(sheet)))
        .map((f) => normalize(f.name)),
    )
    for (const f of formPage.newFields || []) {
      const name = normalize(f.name)
      if (!name || /[.\x00-\x1f]/.test(name))
        return 'El campo necesita un nombre sin puntos ni saltos de línea.'
      if (names.has(name)) return 'El nombre de cada campo debe ser único en todo el documento.'
      names.add(name)
    }
    return ''
  }, [pages, n, formPage, modified])
  const flow = useMemo(
    () => (source !== undefined ? flowText(pages, group, source, ratio / 100) : undefined),
    [source, group, pages, ratio],
  )
  const flowWarning =
    flow &&
    group.some(({ page: i, block }) => {
      const dest = flow.next[i].blocks.find((b) => b.id === block.id)
      return !!dest && !!issue(flow.next[i], dest)
    })
  const view =
    tab === 'forms'
      ? invalidName
        ? page
        : formPage
      : tab === 'tables' && cellChanges && !cellChanges.error
        ? cellChanges.result
        : (flow?.next[n] ?? page)
  const pending =
    tab === 'flow'
      ? source !== undefined || !!custom
      : tab === 'tables'
        ? !!cellChanges?.changes || !!cellChanges?.error
        : modified
  const attention =
    tab === 'forms'
      ? invalidName
      : tab === 'tables'
        ? cellChanges?.error
        : tab === 'flow' && flow?.rest
          ? 'No cabe todo el texto. ' +
            (flow.rest.length === 1 ? 'Sobra 1 carácter' : `Sobran ${flow.rest.length} caracteres`) +
            '. Reduce el tamaño o añade cuadros.'
          : ''
  const canSave = !!pending && !attention && (tab !== 'flow' || !flow || !!source?.trim())
  const editingFlow = tab === 'flow' && !!flow
  function reset() {
    setError('')
    setDraw(undefined)
    setDiscard(false)
    setActive('')
    setValues({})
    setCustom(undefined)
    setUpdates({})
    setAdded([])
    setEditedNew(undefined)
    setSource(undefined)
    setRatio(100)
    setGroup([])
  }
  function leave() {
    if (busy) return
    if (draw) {
      setDraw(undefined)
      return
    }
    if (discard) {
      setDiscard(false)
      return
    }
    if (pending) {
      setDiscard(true)
      return
    }
    close()
  }
  function step(i: number) {
    if (pending && !editingFlow) {
      setError('Aplica los cambios de esta página o pulsa Restablecer antes de cambiar de hoja.')
      return
    }
    setDraw(undefined)
    setN(i)
    setActive('')
    setError('')
    setWhich(0)
    setValues({})
    setGrids([])
  }
  function changeTab(t: Tab) {
    if (t === tab) return
    if (pending) {
      setError('Aplica los cambios o pulsa Restablecer antes de cambiar de herramienta.')
      return
    }
    reset()
    setTab(t)
  }
  useEffect(() => {
    root.current?.focus()
  }, [])
  useEffect(() => {
    if (tab !== 'tables') return
    const c = new AbortController()
    setWhich(0)
    setGrids([])
    setLoading(false)
    if (page.src === null) return
    setLoading(true)
    api('tables', { key: doc.key, src: page.src, ocr: page.ocr, ocrMode: page.ocrMode }, c.signal)
      .then((r) => r.json())
      .then((data) => {
        if (!c.signal.aborted) setGrids(data.tables)
      })
      .catch((e) => {
        if (!c.signal.aborted) setError(e.message)
      })
      .finally(() => {
        if (!c.signal.aborted) setLoading(false)
      })
    return () => c.abort()
  }, [page, tab])
  async function submit() {
    if (!canSave || busy) return
    setError('')
    setBusy(true)
    try {
      const next = [...(flow?.next || pages)]
      const changed =
        tab === 'forms'
          ? formPage
          : tab === 'tables'
            ? cellChanges.result
            : custom
              ? { ...page, order: custom }
              : undefined
      if (changed) next[n] = changed
      for (const [idx, pg] of next.entries()) {
        if (pg === pages[idx] || custom) continue
        await api('render', { key: doc.key, page: spec(pg), preview: true, scale: 0.36 })
      }
      const msg =
        tab === 'forms'
          ? 'Formulario actualizado'
          : tab === 'tables'
            ? 'Tabla actualizada'
            : custom
              ? 'Orden de lectura guardado'
              : 'Texto redistribuido'
      onApply(next, n, msg)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  async function detect() {
    setBusy(true)
    setError('')
    try {
      const boxes: (Area & { kind: 'text' | 'checkbox' })[] = await (
        await api('detect-fields', { key: doc.key, page: spec(formPage) })
      ).json()
      const used = new Set([...pages.flatMap(fieldsOf), ...fields].map((f) => f.name.toLowerCase()))
      const found: Field[] = []
      for (const r of boxes) {
        if (fields.some((f) => r.x < f.x + f.w && r.x + r.w > f.x && r.y < f.y + f.h && r.y + r.h > f.y))
          continue
        const check = r.kind === 'checkbox'
        let k = 1
        const prefix = check ? 'Casilla ' : 'Texto '
        while (used.has((prefix + k).toLowerCase())) k++
        const name = prefix + k
        used.add(name.toLowerCase())
        found.push({
          ...r,
          id: uid(),
          name,
          label: name,
          value: check ? 'Off' : '',
          readOnly: false,
          required: false,
          multiline: false,
          maxLength: 0,
          options: check ? ['Off', 'Yes'] : [],
        })
      }
      if (!found.length) setError('No se encontraron campos nuevos. Puedes dibujarlos manualmente.')
      else setAdded([...added, ...found])
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  function create(r: Area) {
    if (draw === 'manual') {
      const g = manualGrid(r, nr, nc, uid())
      setGrids([...grids, g])
      setWhich(grids.length)
      setValues({})
    } else if (draw) {
      const used = new Set([...pages.flatMap(fieldsOf), ...added].map((f) => f.name))
      let k = 1
      const prefix = draw === 'text' ? 'Texto ' : 'Casilla '
      while (used.has(prefix + k)) k++
      const name = prefix + k,
        id = uid()
      const f: Field = {
        ...r,
        id,
        kind: draw,
        name,
        label: name,
        value: draw === 'text' ? '' : 'Off',
        readOnly: false,
        required: false,
        multiline: false,
        maxLength: 0,
        options: draw === 'text' ? [] : ['Off', 'Yes'],
      }
      setAdded([...added, f])
      setActive(id)
      requestAnimationFrame(() => focus('name-' + id))
    }
    setDraw(undefined)
  }
  function editNew(id: string, delta: Partial<Field> | null) {
    const change = (fs: Field[]) =>
      delta ? fs.map((f) => (f.id === id ? { ...f, ...delta } : f)) : fs.filter((f) => f.id !== id)
    if (added.some((f) => f.id === id)) setAdded(change(added))
    else setEditedNew(change(editedNew || page.newFields || []))
  }
  const spots: Hotspot[] = []
  let pane: ReactNode
  const ocrLink = (
    <div className="structEmpty">
      <ScanText />
      <b>Esta página necesita reconocimiento</b>
      <p>Reconoce las palabras del escaneo para editar su contenido.</p>
      <button className="outline" onClick={() => scan(n)}>
        Abrir OCR
      </button>
    </div>
  )
  if (tab === 'forms') {
    for (const f of fields) {
      const boxes = f.boxes?.length ? f.boxes : [{ ...f, option: '' }]
      boxes.forEach((r, k) =>
        spots.push({
          ...r,
          key: f.id + k,
          active: f.id === active,
          title: 'Ir al campo ' + label(f) + (r.option ? ' · ' + r.option : ''),
          choose: () => {
            setActive(f.id)
            focus('field-' + f.id + (k ? '-' + k : ''))
          },
        }),
      )
    }
    const count = fields.filter(
      (f) => f.required && !f.readOnly && ['', 'Off'].includes(formPage.fieldUpdates?.[f.id] ?? f.value),
    ).length
    pane = (
      <>
        <h3>
          Campos de la página <span>{fields.length}</span>
        </h3>
        <p>
          {fields.length
            ? 'Haz clic en el campo de la hoja para localizarlo aquí. Los controles se conservan en el PDF.'
            : 'Crea campos interactivos en una página plana. Selecciona un tipo y dibuja el área sobre el PDF.'}
        </p>
        <button className="outline" disabled={busy} onClick={detect}>
          <ScanText />
          Detectar campos de esta página
        </button>
        <p>Revisa las líneas y casillas sugeridas antes de aplicar.</p>
        <div className="structRow">
          <button
            className="outline"
            aria-pressed={draw === 'text'}
            onClick={() => setDraw(draw === 'text' ? undefined : 'text')}
          >
            <TextCursorInput />
            Crear texto
          </button>
          <button
            className="outline"
            aria-pressed={draw === 'checkbox'}
            onClick={() => setDraw(draw === 'checkbox' ? undefined : 'checkbox')}
          >
            <SquareCheck />
            Crear casilla
          </button>
        </div>
        {count > 0 && (
          <p className="noteAmber">Pendientes obligatorios · {count}. Puedes guardar un borrador.</p>
        )}
        {fields.map((f) => {
          const isNew = !page.fields?.some((o) => o.id === f.id)
          return (
            <div className={isNew ? 'newField' : 'fieldGroup'} key={f.id}>
              {isNew && (
                <>
                  <div className="structRow">
                    <input
                      id={'name-' + f.id}
                      aria-label="Nombre de campo"
                      placeholder="Nombre único"
                      maxLength={128}
                      value={f.name}
                      onChange={(e) => editNew(f.id, { name: e.target.value, label: e.target.value })}
                    />
                    <button
                      className="danger"
                      title="Quitar campo creado"
                      onClick={() => editNew(f.id, null)}
                    >
                      <Trash2 />
                    </button>
                  </div>
                  <div className="structRow">
                    <label className="tick">
                      <input
                        type="checkbox"
                        checked={f.required}
                        onChange={(e) => editNew(f.id, { required: e.target.checked })}
                      />
                      Obligatorio
                    </label>
                    {f.kind === 'text' && (
                      <label className="tick">
                        <input
                          type="checkbox"
                          checked={f.multiline}
                          onChange={(e) => editNew(f.id, { multiline: e.target.checked })}
                        />
                        Varias líneas
                      </label>
                    )}
                  </div>
                </>
              )}
              <Entry
                f={f}
                value={formPage.fieldUpdates?.[f.id] ?? f.value}
                active={active === f.id}
                activate={() => setActive(f.id)}
                set={(value) =>
                  isNew ? editNew(f.id, { value }) : setUpdates({ ...updates, [f.id]: value })
                }
              />
            </div>
          )
        })}
      </>
    )
  }

  if (tab === 'tables') {
    const activate = (id: string) => {
      setActive(id)
      focus('cell-' + id)
    }
    if (grid)
      for (const c of grid.cells) {
        const id = cellKey(c)
        spots.push({
          ...c,
          key: id,
          active: active === id,
          title: 'Ir a celda ' + (c.row + 1) + ', ' + (c.col + 1),
          choose: () => activate(id),
        })
      }
    const selectedCell = grid?.cells.find((c) => cellKey(c) === active)
    pane =
      needOcr && !loading && !grid ? (
        ocrLink
      ) : (
        <>
          <h3>
            Tablas de la página <span>{grids.length}</span>
          </h3>
          {loading ? (
            <p>
              <LoaderCircle className="spin" /> Buscando líneas y columnas de texto…
            </p>
          ) : grid ? (
            <>
              <p>
                Modifica las celdas y revisa el ajuste en la hoja. Las celdas ambiguas se mantienen
                bloqueadas.
              </p>
              <select
                aria-label="Tabla activa"
                disabled={pending}
                value={which}
                onChange={(e) => {
                  setWhich(+e.target.value)
                  setActive('')
                  setValues({})
                }}
              >
                {grids.map((g, j) => (
                  <option key={g.id} value={j}>
                    Tabla {j + 1} · {g.rows} × {g.cols} ·{' '}
                    {(
                      { lines: 'Bordes', text: 'Sin bordes', ocr: 'Escaneo', manual: 'Manual' } as Record<
                        string,
                        string
                      >
                    )[g.method] || 'Detectada'}
                  </option>
                ))}
              </select>
              <div className="gridScroll">
                <table className="gridData">
                  <tbody>
                    {Array.from({ length: grid.rows }, (_, row) => (
                      <tr key={row}>
                        <th>{row + 1}</th>
                        {grid.cells
                          .filter((c) => c.row === row)
                          .sort((a, b) => a.col - b.col)
                          .map((c) => {
                            const id = cellKey(c)
                            return (
                              <td
                                key={id}
                                colSpan={c.colSpan}
                                rowSpan={c.rowSpan}
                                className={
                                  (id === active ? 'chosen ' : '') +
                                  (values[id] !== undefined && values[id] !== c.text ? 'modified' : '')
                                }
                              >
                                <input
                                  id={'cell-' + id}
                                  readOnly={!!c.locked}
                                  placeholder={c.locked ? 'Bloqueada' : '—'}
                                  maxLength={2200}
                                  title={
                                    c.locked
                                      ? 'El texto cruza los límites de la celda'
                                      : (values[id] ?? c.text)
                                  }
                                  aria-label={'Fila ' + (row + 1) + ', columna ' + (c.col + 1)}
                                  onFocus={() => setActive(id)}
                                  value={values[id] ?? c.text}
                                  onChange={(e) => setValues({ ...values, [id]: e.target.value })}
                                />
                              </td>
                            )
                          })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {selectedCell && (
                <div className="selectedCell">
                  <label>
                    Fila {selectedCell.row + 1} · Columna {selectedCell.col + 1}
                  </label>
                  {selectedCell.locked ? (
                    <small>Contenido ambiguo. Revisa los cuadros individuales de la página.</small>
                  ) : (
                    <textarea
                      aria-label="Texto de la celda"
                      rows={2}
                      maxLength={2200}
                      value={values[active] ?? selectedCell.text}
                      onChange={(e) => setValues({ ...values, [active]: e.target.value })}
                    />
                  )}
                </div>
              )}
              <div className="structRow">
                <button
                  className="outline"
                  onClick={() =>
                    save(
                      new Blob([csv(grid, values)], { type: 'text/csv;charset=utf-8' }),
                      doc.name.replace(/\.pdf$/i, '') +
                        ' - tabla ' +
                        (which + 1) +
                        ' pág ' +
                        (n + 1) +
                        '.csv',
                    )
                  }
                >
                  <Download />
                  Descargar CSV
                </button>
                <small>
                  {cellChanges.changes === 1 ? '1 celda editada' : `${cellChanges.changes} celdas editadas`}
                </small>
              </div>
            </>
          ) : (
            <p>
              Sin tablas detectadas. Si hay filas y columnas de tamaño uniforme, delimita la tabla
              manualmente.
            </p>
          )}
          {!loading && (
            <div className="manualGrid">
              <h4>Delimitar una cuadrícula</h4>
              <div className="structRow">
                <label>
                  Filas
                  <input
                    type="number"
                    min={1}
                    max={80}
                    value={nr || ''}
                    onChange={(e) => setNr(+e.target.value)}
                  />
                </label>
                <label>
                  Columnas
                  <input
                    type="number"
                    min={1}
                    max={24}
                    value={nc || ''}
                    onChange={(e) => setNc(+e.target.value)}
                  />
                </label>
                <button
                  className="outline"
                  aria-pressed={draw === 'manual'}
                  disabled={
                    pending ||
                    !Number.isInteger(nr) ||
                    !Number.isInteger(nc) ||
                    nr < 1 ||
                    nr > 80 ||
                    nc < 1 ||
                    nc > 24
                  }
                  onClick={() => setDraw(draw ? undefined : 'manual')}
                >
                  <StretchHorizontal />
                  Dibujar área
                </button>
              </div>
              <small>La cuadrícula divide un área en partes iguales. Sus guías no se imprimen.</small>
            </div>
          )}
        </>
      )
  }
  if (tab === 'flow') {
    function pick(ref: BoxRef) {
      const old = group.findIndex((r) => r.block.id === ref.block.id && r.page === ref.page)
      setGroup(old >= 0 ? group.filter((_, i) => i !== old) : [...group, ref])
    }
    const marked = (id: string) => group.findIndex((ref) => ref.page === n && ref.block.id === id)
    ordered.forEach((b, j) => {
      const selected = marked(b.id)
      spots.push({
        ...bounds(b),
        key: b.id,
        title: 'Cuadro ' + (j + 1) + ' · ' + b.text.slice(0, 50),
        active: selected >= 0,
        badge: selected < 0 && !group.length ? j + 1 : selected >= 0 ? selected + 1 : undefined,
        choose: () => {
          if (source === undefined && !custom) pick({ block: b, page: n })
          else if (source !== undefined && selected < 0) {
            setGroup([...group, { block: b, page: n }])
            setSource((source + ' ' + b.text).trim())
          } else focus('flow-text')
        },
      })
    })
    pane =
      needOcr && !flow ? (
        ocrLink
      ) : (
        <>
          {source === undefined ? (
            <>
              <h3>
                Orden de lectura{' '}
                <span>{ordered.length === 1 ? '1 cuadro' : `${ordered.length} cuadros`}</span>
              </h3>
              <p>Elige el orden para el asistente y el archivo TXT. Usa las flechas para corregirlo.</p>
              <div className="structRow">
                <button
                  className="outline"
                  disabled={!!group.length}
                  onClick={() => setCustom(readingOrder(page, 'auto').map((b) => b.id))}
                >
                  <Columns2 />
                  Por columnas
                </button>
                <button
                  className="outline"
                  disabled={!!group.length}
                  onClick={() => setCustom(readingOrder(page, 'rows').map((b) => b.id))}
                >
                  Por filas
                </button>
              </div>
              <div className="flowOrders">
                {ordered.map((b, j) => {
                  const k = marked(b.id)
                  return (
                    <div key={b.id} className={k >= 0 ? 'picked' : ''}>
                      <button
                        title={'Seleccionar cuadro ' + (j + 1)}
                        className="pickRow"
                        disabled={!!custom}
                        onClick={() => pick({ block: b, page: n })}
                      >
                        <b>{k >= 0 ? <Check /> : j + 1}</b>
                        <span>{b.text}</span>
                      </button>
                      {[-1, 1].map((d) => (
                        <button
                          key={d}
                          title={(d < 0 ? 'Subir' : 'Bajar') + ' cuadro ' + (j + 1)}
                          disabled={!!group.length || !ordered[j + d]}
                          onClick={() => setCustom(shift(ordered, j, d).map((o) => o.id))}
                        >
                          {d < 0 ? <ArrowUp /> : <ArrowDown />}
                        </button>
                      ))}
                    </div>
                  )
                })}
              </div>
              {!custom && (
                <>
                  <h4>Redistribuir texto</h4>
                  <p>
                    Selecciona cuadros en el orden de lectura, incluso en otras páginas. Cada uno conservará
                    su tipografía y posición.
                  </p>
                  {group.length > 0 && (
                    <div className="chain">
                      {group.map(({ page: i, block: b }, j) => (
                        <button key={i + b.id} onClick={() => pick({ page: i, block: b })} title={b.text}>
                          {j + 1} · pág. {i + 1}
                          <X />
                        </button>
                      ))}
                    </div>
                  )}
                  <button
                    className="outline"
                    disabled={group.length < 2}
                    onClick={() => {
                      setSource(
                        group
                          .map((g) => g.block.text)
                          .join(' ')
                          .replace(/\s+/g, ' ')
                          .trim(),
                      )
                      setError('')
                    }}
                  >
                    <MoveRight />
                    Editar en conjunto ({group.length})
                  </button>
                </>
              )}
            </>
          ) : (
            <>
              <h3>Texto entre cuadros</h3>
              <p>
                El párrafo se ajusta al ancho de cada cuadro. Pulsa otro cuadro en la página para añadirlo al
                final con su contenido.
              </p>
              <textarea
                id="flow-text"
                aria-label="Texto enlazado"
                value={source}
                rows={8}
                onChange={(e) => setSource(e.target.value)}
              />
              <div className="sizeFlow">
                <label htmlFor="ratio">Tamaño relativo</label>
                <input
                  id="ratio"
                  type="range"
                  min="65"
                  max="100"
                  value={ratio}
                  onChange={(e) => setRatio(+e.target.value)}
                />
                <b>{ratio}%</b>
              </div>
              <div className="chain">
                {group.map(({ page: i, block: b }, j) => (
                  <button key={i + b.id} title={b.text} onClick={() => step(i)}>
                    {j + 1} · pág. {i + 1} · {flow?.count[j]} lín.
                  </button>
                ))}
              </div>
              <button
                className="outline"
                onClick={() => {
                  setSource(undefined)
                  setRatio(100)
                }}
              >
                <MousePointer2 />
                Descartar texto y volver
              </button>
              {flowWarning && (
                <p className="noteAmber">
                  Hay cuadros superpuestos. Comprueba las posiciones en la vista previa.
                </p>
              )}
            </>
          )}
        </>
      )
  }
  return (
    <div className="shade structureShade">
      <div
        className="structure"
        role="dialog"
        aria-modal="true"
        aria-label="Estructura del documento"
        tabIndex={-1}
        ref={root}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.preventDefault()
            leave()
          }
          if ((e.ctrlKey || e.metaKey) && e.key === 's') {
            e.preventDefault()
            submit()
          }
          if (e.key === 'Tab') {
            const all = Array.from(
              root.current!.querySelectorAll<HTMLElement>(
                'button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea:not(:disabled)',
              ),
            )
            if (e.shiftKey && e.target === all[0]) {
              e.preventDefault()
              all.at(-1)?.focus()
            } else if (!e.shiftKey && e.target === all.at(-1)) {
              e.preventDefault()
              all[0]?.focus()
            }
          }
        }}
      >
        <div className="structHead">
          <strong>
            <GripVertical />
            Estructura
          </strong>
          <div className="structTabs">
            {tabs.map(([id, name, Icon]) => (
              <button key={id} aria-pressed={tab === id} onClick={() => changeTab(id)} disabled={busy}>
                <Icon />
                {name}
              </button>
            ))}
          </div>
          <button title="Cerrar estructura" onClick={leave} disabled={busy}>
            <X />
          </button>
        </div>
        <div className="structMain" inert={busy || discard}>
          <StructureView
            session={doc.key}
            p={view}
            spots={spots}
            index={n}
            count={pages.length}
            jump={step}
            finish={create}
            draw={
              draw
                ? draw === 'manual'
                  ? 'Arrastra sobre los límites de la tabla'
                  : 'Dibuja el campo sobre la página'
                : undefined
            }
          />
          <div className="structPane">
            <div className="structBody" key={tab}>
              {pane}
            </div>
            <div className="structSave">
              {(error || attention) && (
                <div role="alert">
                  <TriangleAlert />
                  {attention || error}
                </div>
              )}
              <div className="structRow">
                <button
                  onClick={reset}
                  disabled={!pending && !group.length && !error && !draw}
                  title="Restablecer"
                >
                  <RotateCcw />
                  Restablecer
                </button>
                <button className="primary" onClick={submit} disabled={!canSave || busy}>
                  {busy ? <LoaderCircle className="spin" /> : <Check />}
                  {custom ? 'Guardar orden' : 'Aplicar cambios'}
                </button>
              </div>
            </div>
          </div>
        </div>
        {discard && (
          <div className="structConfirm">
            <div>
              <h3>Hay cambios sin aplicar</h3>
              <p>Si cierras esta ventana se perderán.</p>
              <div className="structRow">
                <button className="outline" onClick={() => setDiscard(false)}>
                  Seguir editando
                </button>
                <button className="danger" onClick={close}>
                  Descartar cambios
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
