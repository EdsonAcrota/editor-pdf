import { useState, useEffect, useRef } from 'react'
import { FolderOpen, FilePlus2, FileText, History, Trash2, X, RefreshCcw } from 'lucide-react'
import { api, desktopToken, uid, type Doc, type Sheet, type Source } from './model'
import logo from './mark.svg'
import './desktop.css'

type Entry = { id: string; name: string; folder?: string; date?: number }
type Home = { recent: Entry[]; drafts: Entry[]; start: Entry[] }
type Open = (files: Source[]) => void
export class Recovery extends File {
  constructor(
    blob: Blob,
    public entry: Entry,
  ) {
    super([blob], entry.name + '.pliego')
  }
}
async function resolveFiles(rows: Entry[]) {
  return Promise.all(
    rows.map(async (item) => {
      const blob = await (await api('desktop/file', { id: item.id })).blob()
      return Object.assign(new File([blob], item.name), { recent: item.id })
    }),
  )
}
export async function pick(open: Open) {
  const rows = (await (await api('desktop/pick', {})).json()) as Entry[]
  if (rows.length) open(await resolveFiles(rows))
}
export function DesktopHome({ open, close, start }: { open: Open; close?: () => void; start: boolean }) {
  const [home, set] = useState<Home>()
  const [error, warn] = useState('')
  const [busy, wait] = useState(false)
  const alternative = useRef<HTMLInputElement>(null)
  useEffect(() => {
    const timer = setInterval(
      () => api('ping', { keys: [] }).catch(() => warn('La sesión ha terminado. Vuelve a abrir Pliego.')),
      30000,
    )
    return () => clearInterval(timer)
  }, [])
  async function run(action: () => Promise<void>) {
    wait(true)
    warn('')
    try {
      await action()
    } catch (e) {
      warn((e as Error).message)
    } finally {
      wait(false)
    }
  }
  async function refresh(first = false) {
    const data: Home = await (await api('desktop/home', {})).json()
    set(data)
    if (first && data.start.length) open(await resolveFiles(data.start))
  }
  useEffect(() => {
    run(() => refresh(start))
  }, [])
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close?.()
      if (e.ctrlKey && e.key.toLowerCase() === 'o') {
        e.preventDefault()
        if (!busy) run(() => pick(open))
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  })
  return (
    <div
      className="desktopHome"
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault()
        if (e.dataTransfer.files.length) open(Array.from(e.dataTransfer.files))
      }}
    >
      <div className="homeCard">
        <div className="homeBrand">
          <img src={logo} alt="" />
          Pliego <small>4.0</small>
          {close && (
            <button title="Volver al documento" onClick={close}>
              <X />
            </button>
          )}
        </div>
        <h1>¿Qué quieres abrir?</h1>
        <p>Elige un PDF o un proyecto, o arrastra tus archivos a esta ventana.</p>
        <div className="homeActions">
          <button className="primary" disabled={busy} onClick={() => run(() => pick(open))}>
            <FolderOpen />
            Abrir PDF o proyecto
          </button>
          <button className="outline" disabled={busy} onClick={() => open(['blank'])}>
            <FilePlus2 />
            Nuevo PDF
          </button>
          <button disabled={busy} onClick={() => open(['structure'])}>
            Ver ejemplo
          </button>
        </div>
        {error && (
          <div role="alert" className="error2">
            {error}
            <button onClick={() => alternative.current?.click()}>Elegir archivo</button>
          </div>
        )}
        <input
          ref={alternative}
          hidden
          type="file"
          multiple
          accept=".pdf,.pliego"
          onChange={(e) => {
            if (e.target.files?.length) open(Array.from(e.target.files))
          }}
        />
        {busy && <p role="status">Abriendo…</p>}
        {home &&
          [home.drafts, home.recent].map((list, k) => (
            <div key={k}>
              {(k === 1 || !!list.length) && (
                <h2>
                  {k ? <History /> : <RefreshCcw />}
                  {k ? 'Recientes' : 'Recuperar cambios'}
                </h2>
              )}
              {k === 1 && !list.length && <p>Los archivos que abras desde Windows aparecerán aquí.</p>}
              {list.map((item) => (
                <div className="homeRow" key={item.id}>
                  <button
                    disabled={busy}
                    onClick={() =>
                      run(async () => {
                        if (k) open(await resolveFiles([item]))
                        else
                          open([
                            new Recovery(await (await api('desktop/restore', { id: item.id })).blob(), item),
                          ])
                      })
                    }
                  >
                    <FileText />
                    <span>
                      <b>{item.name}</b>
                      <small>{item.date ? new Date(item.date).toLocaleString() : item.folder}</small>
                    </span>
                  </button>
                  <button
                    disabled={busy}
                    title={k ? 'Quitar del historial' : 'Eliminar borrador'}
                    onClick={() =>
                      run(async () => {
                        if (!k && !confirm('¿Eliminar este borrador local? El archivo original no cambiará.'))
                          return
                        await api(k ? 'desktop/forget' : 'desktop/discard', { id: item.id })
                        await refresh()
                      })
                    }
                  >
                    {k ? <X /> : <Trash2 />}
                  </button>
                </div>
              ))}
            </div>
          ))}
        <p className="homePrivacy">
          Las notas y los sellos se guardan en este equipo. La recuperación automática excluye los PDF
          firmados y cifrados.
        </p>
      </div>
    </div>
  )
}

export function useRecovery(doc: Doc | undefined, pages: Sheet[], dirty: boolean, source: Source) {
  const id = useRef(source instanceof Recovery ? source.entry.id : uid())
  const saved = useRef(source instanceof Recovery)
  const chain = useRef(Promise.resolve())
  const [status, set] = useState('')
  useEffect(() => {
    if (!desktopToken || !doc) return
    if (!dirty) {
      if (saved.current) {
        const old = id.current
        chain.current = chain.current
          .then(async () => {
            await api('desktop/discard', { id: old })
          })
          .catch(() => set('Revisa los borradores en Inicio'))
        saved.current = false
        id.current = uid()
      }
      set('')
      return
    }
    if (doc.protected || doc.signed) {
      set('Sin recuperación automática')
      return
    }
    set('Cambios pendientes')
    const timer = setTimeout(() => {
      const draft = id.current
      saved.current = true
      chain.current = chain.current
        .then(async () => {
          await api('desktop/snapshot', {
            id: draft,
            key: doc.key,
            name: doc.name,
            pages: pages.map(({ fields, recognized, ...sheet }) => sheet),
          })
          set('Borrador local guardado')
        })
        .catch(() => set('No se guardó el borrador. Exporta el documento.'))
    }, 1400)
    return () => clearTimeout(timer)
  }, [doc, pages, dirty])
  return status
}
