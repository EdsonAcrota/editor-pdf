import { useEffect, useLayoutEffect, useState, useRef } from 'react'
import { createRoot } from 'react-dom/client'
import { flushSync } from 'react-dom'
import {
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Download,
  FilePlus2,
  FolderOpen,
  Minus,
  PanelLeft,
  Plus,
  ShieldCheck,
  SlidersHorizontal,
  Stamp,
  X,
} from 'lucide-react'
import '@fontsource-variable/inter'
import './style.css'
import './studio.css'
import './reader.css'
import './focus.css'
import './notes.css'
import './pages.css'
import { Reader } from './Reader'
import { Thumb } from './Canvas'
import { clamp, save } from './model'
import { exportPages, readPdf, release, type WebDoc, type Changes } from './browserPdf'
import logo from './mark.svg'
import { StampManager, type StampEntry } from './StampManager'
import { stampPdf, stampPages } from './browserStamps'

function StampPanel({ doc, current, close }: { doc: WebDoc; current: number; close: () => void }) {
  const [stamp, choose] = useState<StampEntry>()
  const [busy, setBusy] = useState(false)
  const [width, setWidth] = useState(25)
  const [opacity, setOpacity] = useState(1)
  const [anchor, setAnchor] = useState(8)
  const [offset, setOffset] = useState([0, 0])
  const [range, setRange] = useState(String(current + 1))
  const [error, warn] = useState('')
  let index = current
  try {
    index = stampPages(range, doc.pages.length)[0]
  } catch {
    /* Allow partial ranges while typing. */
  }
  async function download() {
    if (!stamp || busy) return
    warn('')
    setBusy(true)
    try {
      await stampPdf(doc, stamp.png, range, width, opacity, anchor, offset)
      close()
    } catch (e) {
      warn((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="webTools webStamps toolBody" role="dialog" aria-label="Sellos">
      <button className="closeStamp" title="Cerrar sellos" disabled={busy} onClick={close}>
        <X />
      </button>
      <StampManager
        session={doc.key}
        page={doc.pages[index]}
        number={index + 1}
        stamp={stamp}
        choose={choose}
        busy={busy}
        setBusy={setBusy}
        width={width}
        setWidth={setWidth}
        opacity={opacity}
        setOpacity={setOpacity}
        anchor={anchor}
        setAnchor={setAnchor}
        offset={offset}
        setOffset={setOffset}
      />
      {stamp && (
        <div className="stampRange">
          <label>
            Páginas a sellar
            <input
              value={range}
              placeholder="Todas · ejemplo 1-3, 5"
              onChange={(e) => {
                setRange(e.target.value)
                warn('')
              }}
            />
          </label>
          <button onClick={() => setRange(String(current + 1))}>Actual</button>
          <button onClick={() => setRange('')}>Todas</button>
        </div>
      )}
      {error && <span role="alert">{error}</span>}
      <button className="primary" disabled={!stamp || busy} onClick={download}>
        <Download />
        {busy ? 'Procesando…' : 'Descargar PDF sellado'}
      </button>
    </div>
  )
}

function Viewer({ doc, active }: { doc: WebDoc; active: boolean }) {
  const [i, go] = useState(0)
  const [zoom, setZoom] = useState(0)
  const [width, size] = useState(800)
  const [left, sidebar] = useState(innerWidth > 860)
  useEffect(() => {
    const narrow = matchMedia('(max-width: 860px)')
    const resize = () => sidebar(!narrow.matches)
    narrow.addEventListener('change', resize)
    return () => narrow.removeEventListener('change', resize)
  }, [])
  const [edit, tools] = useState(false)
  const [stamps, showStamps] = useState(false)
  const [working, busy] = useState(false)
  const [error, warn] = useState('')
  const [options, set] = useState<Changes>({
    reverse: false,
    number: false,
    header: '',
    watermark: '',
    rotation: 0,
    range: '',
  })
  const surface = useRef<HTMLDivElement>(null)
  const { pages } = doc
  const percent = zoom || Math.min(100, ((width - 28) * 75) / pages[i].w)
  const change = (value: number) => setZoom(clamp(Math.round(value), 10, 400))
  useLayoutEffect(() => {
    const el = surface.current!
    if (!active) return
    const resize = new ResizeObserver(() => size(el.clientWidth))
    resize.observe(el)
    function wheel(e: WheelEvent) {
      if (!e.ctrlKey && !e.metaKey) return
      e.preventDefault()
      const sheet = (e.target as Element).closest('.sheetFrame') || el.children[i]
      const rect = sheet.getBoundingClientRect()
      const x = (e.clientX - rect.x) / rect.width,
        y = (e.clientY - rect.y) / rect.height
      flushSync(() => change(percent - Math.sign(e.deltaY) * 10))
      const after = sheet.getBoundingClientRect()
      el.scrollTop += after.y + y * after.height - e.clientY
      el.scrollLeft += after.x + x * after.width - e.clientX
    }
    window.addEventListener('wheel', wheel, { passive: false })
    return () => {
      resize.disconnect()
      window.removeEventListener('wheel', wheel)
    }
  }, [active, i, percent])
  useEffect(() => () => release(doc), [doc])
  async function download() {
    busy(true)
    warn('')
    try {
      await exportPages(doc, options)
      tools(false)
    } catch (e) {
      warn((e as Error).message)
    } finally {
      busy(false)
    }
  }
  return (
    <div className="tabBody" hidden={!active}>
      <div className="app readingApp">
        <div className="webActions">
          <button title="Mostrar páginas" onClick={() => sidebar(!left)}>
            <PanelLeft />
          </button>
          <b>{doc.name}</b>
          <div className="grow" />
          {doc.signed || doc.locked ? (
            <span className="signedLabel">{doc.signed ? 'Firmado' : 'Protegido'} · Solo lectura</span>
          ) : (
            <>
              <button
                title="Sellos"
                aria-pressed={stamps}
                onClick={() => {
                  tools(false)
                  showStamps(!stamps)
                }}
              >
                <Stamp />
                Sellos
              </button>
              <button
                className="primary"
                onClick={() => {
                  showStamps(false)
                  tools(!edit)
                }}
              >
                <SlidersHorizontal />
                Editar copia
              </button>
            </>
          )}
          <button title="Descargar original" onClick={() => save(doc.file, doc.name)}>
            <Download />
            <span>Original</span>
          </button>
        </div>
        <main>
          {left && (
            <aside className="pages">
              <div className="pageList">
                {pages.map((page, n) => (
                  <div key={page.uid} className={'pageItem ' + (n === i ? 'current' : '')}>
                    <button
                      className="pageLink"
                      title={'Página ' + (n + 1)}
                      onClick={() => {
                        go(n)
                        if (innerWidth <= 860) sidebar(false)
                      }}
                    >
                      <Thumb p={page} session={doc.key} />
                      {n + 1}
                    </button>
                  </div>
                ))}
              </div>
            </aside>
          )}
          <div className="center">
            <Reader
              doc={doc}
              pages={pages}
              i={i}
              surface={surface}
              go={go}
              track={go}
              active={active}
              scaleFor={(p) => (zoom ? zoom / 75 : Math.min(100 / 75, Math.max(1, width - 28) / p.w))}
            />
          </div>
          {stamps && <StampPanel doc={doc} current={i} close={() => showStamps(false)} />}
          {edit && (
            <form
              className="webTools"
              onSubmit={(e) => {
                e.preventDefault()
                download()
              }}
            >
              <div className="webActions">
                <strong>Preparar copia</strong>
                <div className="grow" />
                <button type="button" title="Cerrar" onClick={() => tools(false)}>
                  <X />
                </button>
              </div>
              <label>
                Páginas del documento
                <input
                  placeholder="Todas · ejemplo 1-3, 5"
                  value={options.range}
                  onChange={(e) => set({ ...options, range: e.target.value })}
                />
              </label>
              <label>
                Añadir otro PDF al final
                <input
                  type="file"
                  accept=".pdf"
                  onChange={(e) => set({ ...options, append: e.target.files?.[0] })}
                />
              </label>
              {options.append && <small>{options.append.name}</small>}
              <label>
                Encabezado
                <input value={options.header} onChange={(e) => set({ ...options, header: e.target.value })} />
              </label>
              <label>
                Marca de agua
                <input
                  value={options.watermark}
                  onChange={(e) => set({ ...options, watermark: e.target.value })}
                />
              </label>
              <label>
                Girar páginas
                <select
                  value={options.rotation}
                  onChange={(e) => set({ ...options, rotation: Number(e.target.value) })}
                >
                  {[0, 90, 180, 270].map((n) => (
                    <option key={n} value={n}>
                      {n}°
                    </option>
                  ))}
                </select>
              </label>
              <label>
                <input
                  type="checkbox"
                  checked={options.reverse}
                  onChange={(e) => set({ ...options, reverse: e.target.checked })}
                />
                Invertir orden
              </label>
              <label>
                <input
                  type="checkbox"
                  checked={options.number}
                  onChange={(e) => set({ ...options, number: e.target.checked })}
                />
                Numerar páginas
              </label>
              <small>
                Los cambios se aplican al descargar. Los formularios y marcadores pueden perderse.
              </small>
              {error && <span role="alert">{error}</span>}
              <button className="primary" disabled={working}>
                <Download />
                {working ? 'Preparando…' : 'Descargar copia'}
              </button>
            </form>
          )}
        </main>
        <footer>
          <div className="pager">
            <button title="Página anterior" disabled={!i} onClick={() => go(i - 1)}>
              <ChevronLeft />
            </button>
            <input
              key={i}
              aria-label="Número de página"
              defaultValue={i + 1}
              onBlur={(e) => go(clamp(Math.round(+e.target.value || 1) - 1, 0, pages.length - 1))}
              onKeyDown={(e) => {
                if (e.key === 'Enter') e.currentTarget.blur()
              }}
            />{' '}
            de {pages.length}
            <button title="Página siguiente" disabled={i === pages.length - 1} onClick={() => go(i + 1)}>
              <ChevronRight />
            </button>
          </div>
          <div className="grow" />
          <button title="Alejar" onClick={() => change(percent - 10)}>
            <Minus />
          </button>
          <button title="Ajuste automático" onClick={() => setZoom(0)}>
            {Math.round(percent)}%
          </button>
          <button title="Acercar" onClick={() => change(percent + 10)}>
            <Plus />
          </button>
        </footer>
      </div>
    </div>
  )
}

function Pages() {
  const [docs, setDocs] = useState<WebDoc[]>([])
  const [key, choose] = useState('')
  const [error, warn] = useState('')
  const [busy, status] = useState('')
  const input = useRef<HTMLInputElement>(null)
  async function open(files: File[]) {
    warn('')
    for (const file of files) {
      status('Abriendo ' + file.name + '…')
      try {
        const doc = await readPdf(file)
        setDocs((prev) => [...prev, doc])
        choose(doc.key)
      } catch (e) {
        warn('No se pudo abrir ' + file.name + '. ' + (e as Error).message)
      } finally {
        status('')
      }
    }
  }
  async function demo() {
    try {
      const data = await fetch('./demo.pdf')
      if (!data.ok) throw Error()
      await open([new File([await data.blob()], 'Ejemplo.pdf')])
    } catch {
      warn('No se pudo cargar el ejemplo.')
    }
  }
  return (
    <div
      className="workspace web"
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault()
        if (!busy) open(Array.from(e.dataTransfer.files))
      }}
    >
      <header>
        <div className="brand">
          <img src={logo} alt="" />
          Pliego <small>WEB</small>
        </div>
        <div className="grow" />
        <a href="https://github.com/EdsonAcrota/editor-pdf" target="_blank" rel="noopener">
          Versión de escritorio
        </a>
        <input
          ref={input}
          type="file"
          hidden
          multiple
          accept=".pdf,application/pdf"
          onChange={(e) => {
            open(Array.from(e.target.files || []))
            e.target.value = ''
          }}
        />
        <button className="primary" disabled={!!busy} onClick={() => input.current?.click()}>
          <FolderOpen />
          Abrir PDF
        </button>
      </header>
      {busy && (
        <div className="webNotice" role="status">
          {busy}
        </div>
      )}
      {error && (
        <div className="webNotice" role="alert">
          {error}
          <button title="Cerrar aviso" onClick={() => warn('')}>
            <X />
          </button>
        </div>
      )}
      {!docs.length ? (
        <div className="webWelcome">
          <div>
            <FilePlus2 />
            <h1>Abre un PDF para empezar</h1>
            <p>Arrastra tus archivos aquí o selecciónalos desde tu dispositivo.</p>
            <button className="primary" disabled={!!busy} onClick={() => input.current?.click()}>
              Elegir archivos <ArrowRight />
            </button>
            <button onClick={demo} disabled={!!busy}>
              Probar con un ejemplo
            </button>
            <p>
              <ShieldCheck />
              Los PDF se procesan en tu navegador.
            </p>
            <small>
              Lectura, notas, mediciones y edición de páginas. Si activas la traducción, los fragmentos que no
              estén en el diccionario se envían a Google.
            </small>
          </div>
        </div>
      ) : (
        <div className="docTabs">
          {docs.map((doc) => (
            <div key={doc.key}>
              <button aria-pressed={key === doc.key} onClick={() => choose(doc.key)}>
                {doc.name}
              </button>
              <button
                title={'Cerrar ' + doc.name}
                onClick={() => {
                  const next = docs.filter((d) => d !== doc)
                  setDocs(next)
                  if (doc.key === key) choose(next.at(-1)?.key || '')
                }}
              >
                <X />
              </button>
            </div>
          ))}
        </div>
      )}
      {docs.map((doc) => (
        <Viewer key={doc.key} doc={doc} active={doc.key === key} />
      ))}
    </div>
  )
}
createRoot(document.getElementById('root')!).render(<Pages />)
