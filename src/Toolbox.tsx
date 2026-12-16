import { useState, useEffect } from 'react'
import { readingOrder } from './structureModel'
import { StampManager, type StampEntry } from './StampManager'
import {
  FileStack,
  Scissors,
  RotateCw,
  Crop,
  Columns2,
  Scaling,
  Hash,
  Stamp,
  Droplets,
  PanelTop,
  ArrowDownUp,
  LockKeyhole,
  FileDown,
  FileDiff,
  X,
  ArrowDownToLine,
  LoaderCircle,
  Sparkles,
  ArrowRight,
  Copy,
  FileText,
  FolderOpen,
  Check,
  ShieldCheck,
} from 'lucide-react'
import { api, prepareDoc, save, spec, type Doc, type Sheet } from './model'
import { CropBox } from './CropBox'

const tools = [
  ['merge', 'Unir PDF', 'Añade otro documento al final.', FileStack, 'Unido'],
  [
    'extract',
    'Extraer páginas',
    'Conserva solo las páginas elegidas, en el orden indicado. Puedes deshacer la selección.',
    Scissors,
    'Selección',
  ],
  ['rotate', 'Girar páginas', 'Cambia la orientación del papel.', RotateCw, 'Girado'],
  ['reverse', 'Invertir orden', 'Invierte el orden de las páginas.', ArrowDownUp, 'Invertido'],
  [
    'crop',
    'Recortar',
    'Arrastra sobre la vista previa para conservar una zona. El resto queda oculto, no se borra.',
    Crop,
    'Recortado',
  ],
  [
    'split',
    'Dividir hojas',
    'Convierte cada mitad en una página independiente, de izquierda a derecha o de arriba abajo.',
    Columns2,
    'Dividido',
  ],
  [
    'resize',
    'Tamaño de página',
    'Ajusta el contenido al papel sin deformarlo. Se conserva la orientación.',
    Scaling,
    'Redimensionado',
  ],
  ['number', 'Numerar páginas', 'Coloca un número consecutivo al pie.', Hash, 'Numerado'],
  ['header', 'Encabezado', 'Añade texto en el margen superior de las páginas.', PanelTop, 'Con encabezado'],
  ['stamp', 'Sellos', 'Quita el fondo blanco de una foto y coloca el sello en el PDF.', Stamp, 'Sellado'],
  ['watermark', 'Marca de agua', 'Superpón texto o un sello semitransparente.', Droplets, 'Con marca'],
  [
    'protect',
    'Proteger PDF',
    'Protege el documento con una contraseña de apertura.',
    LockKeyhole,
    'Protegido',
  ],
  ['compress', 'Comprimir PDF', 'Optimiza el tamaño de las imágenes.', FileDown, 'Comprimido'],
  ['compare', 'Comparar versiones', 'Revisa las diferencias de texto por página.', FileDiff, 'Comparación'],
  ['txt', 'Extraer texto', 'Revisa y copia el texto en orden de lectura.', FileText, 'Texto'],
] as const
type Tool = (typeof tools)[number][0]
export type Action = Exclude<Tool, 'reverse'>
type Diff = {
  total: number
  truncated: boolean
  pages: { number: number; added: string[]; removed: string[] }[]
}
export function ToolBar({ pick }: { pick: (action: Tool) => void }) {
  return (
    <div className="documentBar" id="documentToolbar" role="toolbar" aria-label="Herramientas del documento">
      {tools.map(([action, label, , Icon], n) => (
        <div className="toolEntry" key={action}>
          {n === 0 && <b>Páginas</b>}
          {n === 7 && <b>Marcas y numeración</b>}
          {n === 11 && <b>Documento</b>}
          <button
            type="button"
            key={action}
            title={label}
            onClick={() => pick(action)}
            className={n < 7 ? 'pageAction' : n < 11 ? 'stampAction' : n < 13 ? 'fileAction' : 'readAction'}
          >
            <Icon />
            <span>{label}</span>
          </button>
        </div>
      ))}
    </div>
  )
}

type Props = {
  action: Action
  commit: (next: Doc, index: number, info: string) => void
  doc: Doc
  pages: Sheet[]
  current: number
  close: () => void
  discuss: (s: string) => void
  go: (n: number) => void
}
const kb = (bytes: number) =>
  bytes > 1048576 ? (bytes / 1048576).toFixed(2) + ' MB' : Math.ceil(bytes / 1024) + ' KB'

export function Toolbox({ doc, pages, current, close, discuss, go, action, commit }: Props) {
  const [offset, setOffset] = useState([0, 0])
  const [paper, setPaper] = useState('A4')
  const [axis, setAxis] = useState('vertical')
  const [flatten, setFlatten] = useState(false)
  const [box, setBox] = useState([0.05, 0.05, 0.95, 0.95])
  const [range, setRange] = useState(
      ['extract', 'stamp', 'crop'].includes(action) ? String(current + 1) : '',
    ),
    [degrees, setDegrees] = useState(90)
  const [file, setFile] = useState<File>(),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false)
  const [start, setStart] = useState('1'),
    [position, setPosition] = useState(action === 'header' ? 'center' : 'right')
  const [mark, setMark] = useState(action === 'header' ? '' : 'BORRADOR'),
    [opacity, setOpacity] = useState(action === 'stamp' ? 1 : 0.2)
  const [size, setSize] = useState(12)
  const [angle, setAngle] = useState(30)
  const [useStamp, setUseStamp] = useState(action === 'stamp')
  const [stamp, setStamp] = useState<StampEntry>()
  const [width, setWidth] = useState(action === 'stamp' ? 25 : 60)
  const [anchor, setAnchor] = useState(action === 'stamp' ? 8 : 4)
  const first = Number(range.trim().split(/[,–—-]/)[0]) - 1
  const previewIndex = pages[first] ? first : current
  const disabled = busy || (useStamp && !stamp)
  const [password, setPassword] = useState(''),
    [repeat, setRepeat] = useState('')
  const [diff, setDiff] = useState<Diff>(),
    [done, setDone] = useState('')
  const item = tools.find((t) => t[0] === action)!
  const Icon = item[3]
  const canApply = action !== 'txt' && action !== 'compare'
  const text =
    action === 'txt'
      ? pages
          .map(
            (page, n) =>
              'Página ' +
              (n + 1) +
              '\n\n' +
              readingOrder(page)
                .map((b) => b.text)
                .join('\n'),
          )
          .join('\n\n')
      : ''
  useEffect(() => {
    const escape = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) close()
    }
    window.addEventListener('keydown', escape)
    return () => window.removeEventListener('keydown', escape)
  }, [busy, close])
  const name = doc.name.replace(/\.pdf$/i, '') + ' - ' + item[4]
  const diffText =
    diff?.pages
      .map(
        (p) =>
          '[p. ' +
          p.number +
          ']\n' +
          p.removed.map((s) => '− ' + s).join('\n') +
          '\n' +
          p.added.map((s) => '+ ' + s).join('\n'),
      )
      .join('\n\n') || ''
  const textFile = (s: string) =>
    save(new Blob(['\ufeff', s], { type: 'text/plain;charset=UTF-8' }), name + '.txt')
  async function run(apply = true) {
    if (disabled) return
    setError('')
    setDone('')
    setBusy(true)
    try {
      if (action === 'txt') {
        textFile(text)
        setDone('Texto preparado para descargar.')
        return
      }
      if (action === 'protect' && (!password || password !== repeat))
        throw Error('Introduce dos veces la misma contraseña.')
      if ((action === 'merge' || action === 'compare') && !file) throw Error('Selecciona el segundo PDF.')
      if (action === 'watermark' && !useStamp && !mark.trim()) throw Error('Escribe una marca de agua.')
      if (action === 'header' && !mark.trim()) throw Error('Escribe un encabezado.')
      if (action === 'number' && (!start || !Number.isInteger(+start)))
        throw Error('El número de inicio debe ser entero.')
      const data = new FormData()
      data.set('key', doc.key)
      data.set('pages', new Blob([JSON.stringify(pages.map((p) => spec(p)))]))
      data.set(
        'options',
        JSON.stringify({
          range,
          degrees,
          start: +start,
          position,
          text: mark,
          opacity,
          size,
          angle,
          width,
          anchor,
          dx: offset[0],
          dy: offset[1],
          paper,
          axis,
          box,
          flatten,
          password: action === 'protect' ? password : undefined,
        }),
      )
      data.set('action', useStamp ? 'stamp' : action)
      if (useStamp && stamp) data.set('extra', stamp.png, 'sello.png')
      data.set('current', String(current))
      if (apply && canApply) data.set('apply', '1')
      if (file) data.set('extra', file)
      const res = await api('tools', data)
      if (action === 'compare') {
        setDiff(await res.json())
        return
      }
      if (apply) {
        const result = await res.json()
        if (result.unchanged) {
          setDone('Ya estaba optimizado. Se conservó el documento actual.')
          return
        }
        const next = prepareDoc(result.document)
        const position =
          action === 'extract' ? 0 : action === 'merge' ? pages.length : (result.focus ?? current)
        const status =
          action === 'compress'
            ? kb(result.previous) + ' → ' + kb(next.bytes)
            : action === 'protect'
              ? 'Protección activada al exportar'
              : item[1] + ' · Cambio aplicado'
        commit(next, Math.min(next.pages.length - 1, position), status)
        return
      }
      const blob = await res.blob()
      save(blob, name + '.pdf')
      const previous = Number(res.headers.get('X-Original-Size'))
      setDone(
        action === 'compress'
          ? blob.size >= previous
            ? 'Ya estaba optimizado. Se conservó el tamaño original.'
            : kb(previous) +
              ' → ' +
              kb(blob.size) +
              ' · ' +
              Math.round((1 - blob.size / previous) * 100) +
              ' % menos'
          : 'Copia preparada · ' + kb(blob.size),
      )
      setPassword('')
      setRepeat('')
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <div
      className="shade toolboxShade"
      onMouseDown={(e) => {
        if (!busy && e.target === e.currentTarget) close()
      }}
    >
      <div
        className={'toolbox ' + (useStamp ? 'stampStep' : !diff && action !== 'txt' ? 'toolStep' : '')}
        role="dialog"
        aria-modal="true"
        aria-label="Herramientas PDF"
      >
        <div className="dialogTitle">
          <Icon />
          {item[1]}
          <button title="Cerrar herramientas" disabled={busy} onClick={close}>
            <X />
          </button>
        </div>
        {diff ? (
          <div className="comparePane">
            <p>
              <strong>
                {diff.total} {diff.total === 1 ? 'página con cambios' : 'páginas con cambios'}
              </strong>{' '}
              · Comparación de texto por líneas
            </p>
            <div className="legend">
              <span>− {doc.name}</span>
              <span>+ {file?.name}</span>
            </div>
            {diff.truncated && <p>El informe es parcial por la extensión de las diferencias.</p>}
            {diff.pages.map((d) => (
              <div key={d.number} className="diffBlock">
                <button
                  disabled={d.number > pages.length}
                  onClick={() => {
                    go(d.number - 1)
                    close()
                  }}
                >
                  Página {d.number}
                  <ArrowRight />
                </button>
                {d.removed.map((s, i) => (
                  <div className="removed" key={i}>
                    − {s}
                  </div>
                ))}
                {d.added.map((s, i) => (
                  <div className="added" key={i}>
                    + {s}
                  </div>
                ))}
                {!d.added.length && !d.removed.length && <p>La página está presente en un solo archivo.</p>}
              </div>
            ))}
            <p>
              Las imágenes, el formato y los cambios sin texto reconocible quedan fuera de esta comparación.
            </p>
            <div className="buttons">
              <button
                className="outline"
                onClick={() => {
                  setDiff(undefined)
                  setFile(undefined)
                }}
              >
                Otra comparación
              </button>
              {!!diffText && (
                <>
                  <button className="outline" onClick={() => textFile(diffText)}>
                    Guardar TXT
                  </button>
                  <button className="primary" onClick={() => discuss(diffText)}>
                    <Sparkles />
                    Analizar con IA
                  </button>
                </>
              )}
            </div>
          </div>
        ) : (
          <div className="toolBody">
            <p>{item[2]}</p>
            <div className="docStrip">
              <FileText />
              <strong>{doc.name}</strong>
              <span>{pages.length} pág.</span>
            </div>
            {(action === 'merge' || action === 'compare') && (
              <label className="pickPdf">
                <FolderOpen />
                {file?.name || 'Elegir segundo PDF'}
                <input
                  aria-label="Segundo PDF"
                  type="file"
                  accept=".pdf"
                  onChange={(e) => setFile(e.target.files?.[0])}
                />
              </label>
            )}
            {[
              'number',
              'watermark',
              'stamp',
              'header',
              'extract',
              'rotate',
              'split',
              'resize',
              'crop',
            ].includes(action) && (
              <label>
                Páginas
                <input
                  className="field"
                  placeholder="Todas las páginas"
                  value={range}
                  onChange={(e) => setRange(e.target.value)}
                />
                <small>Usa intervalos como 1-3, 5. Deja el campo vacío para incluir todas.</small>
              </label>
            )}
            {action === 'crop' && (
              <CropBox page={pages[previewIndex]} session={doc.key} box={box} setBox={setBox} />
            )}
            {action === 'split' && (
              <label>
                Orden de las mitades
                <select className="field" value={axis} onChange={(e) => setAxis(e.target.value)}>
                  <option value="vertical">Izquierda y derecha</option>
                  <option value="horizontal">Superior e inferior</option>
                </select>
              </label>
            )}
            {action === 'split' && (
              <label>
                <input
                  type="checkbox"
                  style={{ width: 'auto' }}
                  checked={flatten}
                  onChange={(e) => setFlatten(e.target.checked)}
                />{' '}
                Permitir copia estática de todo el PDF si hay formularios o anotaciones. Se pierden los
                enlaces y la interactividad.
              </label>
            )}
            {['split', 'resize'].includes(action) && (
              <label>
                Papel de destino
                <select className="field" value={paper} onChange={(e) => setPaper(e.target.value)}>
                  {['A3', 'A4', 'A5'].map((v) => (
                    <option key={v}>{v}</option>
                  ))}
                </select>
              </label>
            )}
            {action === 'rotate' && (
              <div className="segments">
                {[90, 180, 270].map((d) => (
                  <button key={d} aria-pressed={degrees === d} onClick={() => setDegrees(d)}>
                    {d === 270 ? '−90' : d}°
                  </button>
                ))}
              </div>
            )}
            {action === 'header' && (
              <label>
                Texto del encabezado
                <input
                  className="field"
                  placeholder="Informe · {página} de {total}"
                  maxLength={160}
                  value={mark}
                  onChange={(e) => setMark(e.target.value)}
                />
                <small>
                  Usa {'{página}'} para el número de página y {'{total}'} para el total del PDF.
                </small>
              </label>
            )}
            {(action === 'number' || action === 'header') && (
              <div className="row">
                {action === 'header' ? (
                  <label>
                    Tamaño (pt)
                    <input
                      className="field"
                      type="number"
                      min={8}
                      max={36}
                      value={size || ''}
                      onChange={(e) => setSize(+e.target.value)}
                    />
                  </label>
                ) : (
                  <label>
                    Comenzar en
                    <input
                      className="field"
                      type="number"
                      value={start}
                      onChange={(e) => setStart(e.target.value)}
                    />
                  </label>
                )}
                <label>
                  Posición
                  <select className="field" value={position} onChange={(e) => setPosition(e.target.value)}>
                    <option value="left">Izquierda</option>
                    <option value="center">Centro</option>
                    <option value="right">Derecha</option>
                  </select>
                </label>
              </div>
            )}
            {action === 'watermark' && (
              <div className="segments">
                <button
                  disabled={busy}
                  aria-pressed={!useStamp}
                  onClick={() => {
                    setUseStamp(false)
                    setOpacity(Math.min(opacity, 0.8))
                  }}
                >
                  Texto
                </button>
                <button disabled={busy} aria-pressed={useStamp} onClick={() => setUseStamp(true)}>
                  Sello
                </button>
              </div>
            )}
            {useStamp && (
              <StampManager
                session={doc.key}
                page={pages[previewIndex]}
                number={previewIndex + 1}
                stamp={stamp}
                choose={setStamp}
                busy={busy}
                setBusy={setBusy}
                width={width}
                setWidth={setWidth}
                anchor={anchor}
                setAnchor={setAnchor}
                opacity={opacity}
                setOpacity={setOpacity}
                offset={offset}
                setOffset={setOffset}
              />
            )}
            {action === 'watermark' && !useStamp && (
              <>
                <label>
                  Texto
                  <input
                    className="field"
                    value={mark}
                    maxLength={100}
                    onChange={(e) => setMark(e.target.value)}
                  />
                </label>
                <label>
                  Inclinación
                  <select className="field" value={angle} onChange={(e) => setAngle(+e.target.value)}>
                    <option value={0}>Horizontal</option>
                    <option value={30}>Diagonal · 30°</option>
                    <option value={45}>Diagonal · 45°</option>
                  </select>
                </label>
                <label>
                  Opacidad · {Math.round(100 * opacity)} %
                  <input
                    type="range"
                    value={opacity}
                    min={0.05}
                    max={0.8}
                    step={0.05}
                    onChange={(e) => setOpacity(+e.target.value)}
                  />
                </label>
              </>
            )}
            {action === 'protect' && (
              <>
                <label>
                  Contraseña de apertura
                  <input
                    className="field"
                    type="password"
                    autoComplete="new-password"
                    maxLength={40}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                  />
                </label>
                <label>
                  Confirmar contraseña
                  <input
                    className="field"
                    type="password"
                    autoComplete="new-password"
                    maxLength={40}
                    value={repeat}
                    onChange={(e) => setRepeat(e.target.value)}
                  />
                </label>
                <small>Guárdala en un lugar seguro. Al exportar se usará cifrado AES-256.</small>
              </>
            )}
            {action === 'compress' && (
              <p>
                Las imágenes de alta resolución se pueden reducir a 180 ppp. Revisa las ilustraciones de
                detalle antes de imprimir.
              </p>
            )}
            {action === 'compare' && (
              <p>Se comparan las líneas de texto. En escaneos, usa OCR antes de comparar.</p>
            )}
            {action === 'txt' && (
              <textarea className="field extractedText" aria-label="Texto extraído" readOnly value={text} />
            )}
            {canApply && (
              <p className="toolNote">
                <ShieldCheck />
                Al aplicar, los cambios se integran en este PDF. Puedes deshacer con Ctrl+Z y exportar al
                terminar.
              </p>
            )}
            {done && (
              <div className="toolSuccess">
                <Check />
                {done}
              </div>
            )}
            {error && (
              <div role="alert" className="error2">
                {error}
              </div>
            )}
            <div className="buttons">
              <button className="toolCancel" disabled={busy} onClick={close}>
                {done ? 'Listo' : 'Cancelar'}
              </button>
              {canApply && (
                <button className="outline" disabled={disabled} onClick={() => run(false)}>
                  <ArrowDownToLine /> Descargar copia
                </button>
              )}
              {action === 'txt' && (
                <button className="outline" onClick={() => run(false)}>
                  Descargar TXT
                </button>
              )}
              {action === 'txt' ? (
                <button
                  className="primary"
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(text)
                      setError('')
                      setDone('Texto copiado.')
                    } catch {
                      setError('Selecciona el texto y usa Ctrl+C para copiarlo.')
                    }
                  }}
                >
                  <Copy />
                  Copiar texto
                </button>
              ) : (
                <button className="primary" disabled={disabled} onClick={() => run()}>
                  {busy ? <LoaderCircle className="spin" /> : <Check />}
                  {action === 'compare' ? 'Comparar ahora' : 'Aplicar al PDF'}
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
