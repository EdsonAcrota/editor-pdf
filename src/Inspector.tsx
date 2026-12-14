import { scanCandidate } from './model'
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import {
  AlignCenter,
  AlignJustify,
  AlignLeft,
  AlignRight,
  ArrowLeftRight,
  ArrowUpDown,
  Bold,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Italic,
  Minus,
  PanelRightClose,
  Plus,
  Strikethrough,
  Trash2,
  Underline,
  WrapText,
  TriangleAlert,
  TextCursorInput,
  Image as Photo,
  Highlighter,
  ScanText,
  MousePointer2,
  Type,
  RotateCcw,
} from 'lucide-react'
import { clamp, round, issue, fitSuggestion, rotateCenter, type Block, type Sheet } from './model'

export function NumberBox({
  value,
  min,
  max,
  step = 1,
  onSet,
  title,
  prefix,
  suffix,
  buttons = false,
}: {
  value: number
  min: number
  max: number
  step?: number
  onSet: (n: number) => void
  title: string
  prefix?: ReactNode
  suffix?: string
  buttons?: boolean
}) {
  const [draft, setDraft] = useState<string | null>(null)
  useEffect(() => setDraft(null), [value])
  const apply = (n: number) => {
    setDraft(null)
    if (Number.isFinite(n) && n !== value) onSet(round(clamp(n, min, max)))
  }
  return (
    <div className={'field number ' + (buttons ? 'stepper' : '')} title={title}>
      {prefix && <span>{prefix}</span>}
      {buttons && (
        <button title={'Reducir ' + title.toLowerCase()} onClick={() => apply(value - step)}>
          <Minus />
        </button>
      )}
      <input
        inputMode="decimal"
        aria-label={title}
        value={draft ?? round(value)}
        onFocus={(e) => e.currentTarget.select()}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur()
          if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
            e.preventDefault()
            apply(value + (e.key === 'ArrowUp' ? step : -step))
          }
          if (e.key === 'Escape') setDraft(null)
        }}
        onBlur={() => {
          if (draft?.trim()) apply(Number(draft.replace(',', '.')))
          else setDraft(null)
        }}
      />
      {suffix && <span className="suffix">{suffix}</span>}
      {buttons && (
        <button title={'Aumentar ' + title.toLowerCase()} onClick={() => apply(value + step)}>
          <Plus />
        </button>
      )}
    </div>
  )
}
const colors = ['#1c242c', '#606979', '#ffffff', '#e54043', '#f58a21', '#19a66a', '#2964f5', '#8a52dc']
function Color({ b, change }: { b: Block; change: (delta: Partial<Block>, group?: string) => void }) {
  const [hex, setHex] = useState<string | null>(null)
  return (
    <div className="colorEditor">
      <div className="field hex">
        <label title="Elegir un color" style={{ background: b.color }}>
          <input
            type="color"
            aria-label="Elegir un color"
            value={b.color}
            onChange={(e) => change({ color: e.target.value }, 'color')}
          />
        </label>
        <input
          aria-label="Color hexadecimal"
          value={hex ?? b.color.toUpperCase()}
          maxLength={7}
          onFocus={(e) => e.target.select()}
          onChange={(e) => setHex(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.currentTarget.blur()
          }}
          onBlur={() => {
            if (hex && /^#?[\da-f]{6}$/i.test(hex)) change({ color: '#' + hex.replace('#', '') })
            setHex(null)
          }}
        />
        <ChevronDown onClick={(e) => e.currentTarget.parentElement?.querySelector('input')?.click()} />
      </div>
      <div className="palette">
        {colors.map((c) => (
          <button
            key={c}
            title={c}
            aria-label={'Usar ' + c}
            className={b.color.toLowerCase() === c ? 'chosen' : ''}
            onClick={() => change({ color: c })}
            style={{ background: c, color: c === '#ffffff' ? '#333' : 'white' }}
          >
            {b.color.toLowerCase() === c && <Check />}
          </button>
        ))}
      </div>
    </div>
  )
}
type Props = {
  p: Sheet
  b?: Block
  selectImage: (id: string) => void
  fonts: string[]
  close: () => void
  duplicate: () => void
  remove: () => void
  change: (delta: Partial<Block>, group?: string) => void
  add: () => void
  ocr: () => void
  edit: () => void
  reset: () => void
  split: () => void
  fragment: boolean
}
export function Inspector({
  p,
  b,
  fonts,
  selectImage,
  close,
  change,
  duplicate,
  remove,
  add,
  ocr,
  edit,
  reset,
  split,
  fragment,
}: Props) {
  const [position, setPosition] = useState(false)
  const text = b?.kind === 'text',
    scan = scanCandidate(p) && !p.blocks.some((x) => x.kind === 'text')
  const ocrEdited = p.ocr && p.recognized?.some((item) => p.hidden.includes(item.id))
  const warn = b ? issue(p, b) : ''
  const fit = useMemo(() => (warn && text && b ? fitSuggestion(p, b, b.text) : null), [p, b, warn, text])
  const original = b?.originalFont?.replace(/^[A-Z]{6}\+/, '') || ''
  const fallback =
    original &&
    !original
      .toLowerCase()
      .replace(/[^a-z]/g, '')
      .startsWith(b?.font.toLowerCase().replaceAll(' ', '') || '')
  return (
    <aside className="inspector">
      <div className="sideTitle">
        Propiedades
        <button title="Ocultar propiedades" onClick={close}>
          <PanelRightClose />
        </button>
      </div>
      {!b ? (
        <div className="nothing">
          {scan ? <ScanText /> : <MousePointer2 />}
          <h3>{scan ? 'Página sin texto digital' : 'Selecciona un elemento'}</h3>
          <p>
            {scan
              ? 'Reconoce el texto de la imagen para corregirlo.'
              : 'Haz clic en un texto para editar su contenido y ajustar el formato.'}
          </p>
          {scan && (
            <button className="primary" onClick={ocr}>
              <ScanText /> Reconocer texto
            </button>
          )}
          {p.ocr && p.blocks.some((item) => item.embedded) && (
            <p>
              {ocrEdited
                ? 'Para mover imágenes sin desalinear las correcciones, deshaz las ediciones de OCR.'
                : 'Seleccionar una imagen desactiva el OCR de esta página. Puedes repetirlo después.'}
            </p>
          )}
          {!ocrEdited && p.blocks.some((item) => item.embedded) && (
            <div className="imageList">
              {p.blocks
                .filter((item) => item.embedded)
                .map((item, n) => (
                  <button key={item.id} onClick={() => selectImage(item.id)}>
                    <Photo />
                    Imagen {n + 1} · {Math.round(item.w)} × {Math.round(item.h)} pt
                  </button>
                ))}
            </div>
          )}
          <button className="outline" onClick={add}>
            <Type /> Añadir texto
          </button>
        </div>
      ) : (
        <div className="propScroll" key={b.id}>
          {text ? (
            <section>
              {fragment && (
                <button className="separate" onClick={split}>
                  Separar selección en otro cuadro
                </button>
              )}
              <h3>Tipografía</h3>
              <div className="select field family">
                <span>Aa</span>
                <select
                  aria-label="Fuente"
                  title={'Fuente original: ' + (original || b.font)}
                  value={b.font}
                  onChange={(e) => change({ font: e.target.value })}
                >
                  {fonts.map((font) => (
                    <option key={font} style={{ fontFamily: font }}>
                      {font}
                    </option>
                  ))}
                </select>
                <ChevronDown />
              </div>
              {b.ocr ? (
                <small>Texto reconocido por OCR. Revisa cada palabra.</small>
              ) : fallback ? (
                <small>
                  Al editar, {b.font} sustituirá a {original}.
                </small>
              ) : null}
              <div className="sizeStyle">
                <NumberBox
                  title="Tamaño"
                  value={b.size}
                  onSet={(n) => change({ size: n })}
                  min={2}
                  max={600}
                  suffix="pt"
                  buttons
                />
                <div className="select field weight">
                  <select
                    aria-label="Estilo"
                    value={Number(b.bold) + 2 * Number(b.italic)}
                    onChange={(e) =>
                      change({
                        bold: !!(+e.target.value & 1),
                        italic: !!(+e.target.value & 2),
                      })
                    }
                  >
                    <option value={0}>Normal</option>
                    <option value={1}>Negrita</option>
                    <option value={2}>Cursiva</option>
                    <option value={3}>Ambas</option>
                  </select>
                  <ChevronDown />
                </div>
              </div>
              <div className="segments">
                {(
                  [
                    ['bold', 'Negrita (Ctrl+B)', Bold],
                    ['italic', 'Cursiva (Ctrl+I)', Italic],
                    ['underline', 'Subrayado (Ctrl+U)', Underline],
                    ['strike', 'Tachado', Strikethrough],
                  ] as const
                ).map(([key, label, Icon]) => (
                  <button
                    key={key}
                    title={label}
                    aria-label={label}
                    aria-pressed={b[key]}
                    onClick={() => change({ [key]: !b[key] })}
                  >
                    <Icon />
                  </button>
                ))}
              </div>
            </section>
          ) : (
            <section>
              <h3 className="lineTitle">
                {b.kind === 'image' ? (
                  <>
                    <Photo />
                    {b.embedded ? 'Imagen del PDF' : 'Imagen'}
                  </>
                ) : (
                  <>
                    <Highlighter />
                    Resaltado
                  </>
                )}
              </h3>
              {b.kind === 'image' && (
                <p className="imageTip">
                  Arrastra para mover. Usa las esquinas para cambiar el tamaño o Mayús para ajustar ancho y
                  alto por separado.
                </p>
              )}
            </section>
          )}
          {b.kind !== 'image' && (
            <section>
              <h3>{text ? 'Color del texto' : 'Color'}</h3>
              <Color b={b} change={change} />
            </section>
          )}
          {text && (
            <section>
              <h3>Párrafo</h3>
              <div className="segments">
                {(
                  [
                    ['left', 'Izquierda', AlignLeft],
                    ['center', 'Centrar', AlignCenter],
                    ['right', 'Derecha', AlignRight],
                    ['justify', 'Justificar', AlignJustify],
                  ] as const
                ).map(([key, label, Icon]) => (
                  <button
                    key={key}
                    title={label}
                    aria-label={label}
                    aria-pressed={b.align === key}
                    onClick={() => change({ align: key })}
                  >
                    <Icon />
                  </button>
                ))}
              </div>
              <div className="row metrics">
                <label>
                  Interlineado
                  <NumberBox
                    title="Interlineado"
                    min={0.5}
                    max={5}
                    step={0.1}
                    value={b.lineHeight}
                    prefix={<ArrowUpDown />}
                    onSet={(n) => change({ lineHeight: n })}
                  />
                </label>
                <label>
                  Espaciado
                  <NumberBox
                    title="Espaciado entre letras"
                    min={-5}
                    max={30}
                    step={0.1}
                    value={b.letterSpacing}
                    prefix={<ArrowLeftRight />}
                    onSet={(n) => change({ letterSpacing: n })}
                  />
                </label>
              </div>
              {b.text.includes('\n') && (
                <button
                  className="inlineAction"
                  onClick={() =>
                    change({
                      text: b.text.replace(/ *\n */g, ' '),
                      fixed: true,
                    })
                  }
                >
                  <WrapText />
                  Unir líneas del párrafo
                </button>
              )}
              {!fragment && (b.lines?.length || b.text.split('\n').length) > 1 && (
                <button className="inlineAction" onClick={split}>
                  <TextCursorInput />
                  Separar por líneas
                </button>
              )}
            </section>
          )}
          <section className="coords">
            <button aria-expanded={position} onClick={() => setPosition(!position)}>
              <h3>Posición y tamaño</h3>
              {position ? <ChevronDown /> : <ChevronRight />}
            </button>
            {position && (
              <div className="row metrics">
                {(['x', 'y', 'w', 'h'] as const)
                  .filter((k) => k !== 'h' || !text)
                  .map((k) => (
                    <NumberBox
                      key={k}
                      title={
                        {
                          x: 'Posición X',
                          y: 'Posición Y',
                          w: 'Ancho',
                          h: 'Alto',
                        }[k]
                      }
                      prefix={{ x: 'X', y: 'Y', w: 'An', h: 'Al' }[k]}
                      value={b[k]}
                      min={k === 'x' || k === 'y' ? 0 : 2}
                      max={k === 'x' || k === 'w' ? p.w : p.h}
                      suffix="pt"
                      onSet={(n) => change(k === 'w' ? { w: n, fixed: true } : { [k]: n })}
                    />
                  ))}
                {text && (
                  <NumberBox
                    title="Rotación del texto"
                    min={-360}
                    max={360}
                    value={b.angle || 0}
                    suffix="°"
                    prefix={<RotateCcw />}
                    onSet={(angle) => change(rotateCenter(b, p, angle))}
                  />
                )}
              </div>
            )}
          </section>
          {warn && (
            <p className="warn">
              <TriangleAlert />
              <span>
                {warn}
                {fit && fit < b.size && (
                  <button onClick={() => change({ size: fit, fixed: true })}>
                    Ajustar texto a {fit.toLocaleString('es-CO')} pt
                  </button>
                )}
              </span>
            </p>
          )}
          <div className="objectActions">
            {text && (
              <button title="Editar contenido" onClick={edit}>
                <TextCursorInput />
                Editar
              </button>
            )}
            {!b.embedded && (
              <button title="Duplicar (Ctrl+D)" onClick={duplicate}>
                <Copy />
                Duplicar
              </button>
            )}
            {(b.native || b.embedded) && b.changed && (
              <button
                title={b.embedded ? 'Restaurar imagen original' : 'Restaurar texto original'}
                onClick={reset}
              >
                <RotateCcw />
              </button>
            )}
            <button className="danger" title="Eliminar objeto (Supr)" onClick={remove}>
              <Trash2 />
              {b.embedded && 'Eliminar imagen'}
            </button>
          </div>
        </div>
      )}
    </aside>
  )
}
