import { useEffect, useState } from 'react'
import { Download, ImagePlus, Pencil, Trash2 } from 'lucide-react'
import { Raster } from './Canvas'
import { api, desktopToken, save, uid, type Sheet } from './model'

export type StampEntry = { id: string; name: string; png: Blob }

async function windowsLibrary(entry?: StampEntry, remove?: string): Promise<StampEntry[]> {
  const data = new FormData()
  if (entry) {
    data.set('id', entry.id)
    data.set('name', entry.name)
    data.set('png', entry.png, 'sello.png')
  }
  const items: { id: string; name: string; png: string }[] = await (
    await api('desktop/library', entry ? data : { remove })
  ).json()
  return items.map((item) => ({
    ...item,
    png: new Blob([Uint8Array.from(atob(item.png), (c) => c.charCodeAt(0))], { type: 'image/png' }),
  }))
}

// Keep the library separate from PDF projects. Each write touches just one stamp.
function library(change?: (store: IDBObjectStore) => void): Promise<StampEntry[]> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('pliego-stamps', 1)
    request.onupgradeneeded = () => request.result.createObjectStore('stamps', { keyPath: 'id' })
    request.onerror = () => reject(Error('No se pudo abrir la biblioteca en este navegador.'))
    request.onsuccess = () => {
      const db = request.result
      const tx = db.transaction('stamps', change ? 'readwrite' : 'readonly')
      const store = tx.objectStore('stamps')
      change?.(store)
      const all = store.getAll()
      tx.oncomplete = () => resolve(all.result.sort((a, b) => a.name.localeCompare(b.name, 'es')))
      tx.onabort = () => reject(Error('No se pudo actualizar la biblioteca. Revisa el almacenamiento local.'))
      db.close()
    }
  })
}

type Props = {
  session: string
  page: Sheet
  number: number
  stamp?: StampEntry
  choose: (entry?: StampEntry) => void
  busy: boolean
  setBusy: (value: boolean) => void
  width: number
  setWidth: (value: number) => void
  anchor: number
  setAnchor: (value: number) => void
  opacity: number
  setOpacity: (value: number) => void
  offset: number[]
  setOffset: (value: number[]) => void
}

const positions = [
  'Superior izquierda',
  'Superior centro',
  'Superior derecha',
  'Centro izquierda',
  'Centro',
  'Centro derecha',
  'Inferior izquierda',
  'Inferior centro',
  'Inferior derecha',
]

export function StampManager({
  session,
  page,
  number,
  stamp,
  choose,
  busy,
  setBusy,
  width,
  setWidth,
  anchor,
  setAnchor,
  opacity,
  setOpacity,
  offset,
  setOffset,
}: Props) {
  const [entries, setEntries] = useState<StampEntry[]>([])
  const [url, setUrl] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  useEffect(() => {
    let active = true
    ;(desktopToken ? windowsLibrary() : library())
      .then((items) => {
        if (!active) return
        setEntries(items)
        choose(items[0])
      })
      .catch((e) => active && setError(e.message))
      .finally(() => active && setLoading(false))
    return () => {
      active = false
    }
  }, [choose])
  useEffect(() => {
    if (!stamp) return
    const src = URL.createObjectURL(stamp.png)
    setUrl(src)
    return () => URL.revokeObjectURL(src)
  }, [stamp])

  async function update(action: () => Promise<StampEntry | undefined>) {
    setError('')
    setBusy(true)
    try {
      const next = await action()
      const items = desktopToken
        ? await windowsLibrary(next, next ? undefined : stamp!.id)
        : await library((store) => (next ? store.put(next) : store.delete(stamp!.id)))
      setEntries(items)
      choose(next || items[0])
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  function importPhoto(photo: File) {
    update(async () => {
      if (photo.size > 20 * 1024 ** 2) throw Error('Elige una imagen de hasta 20 MB.')
      const data = new FormData()
      data.set('key', session)
      data.set('photo', photo)
      const png = await (await api('stamps/clean', data)).blob()
      const base = photo.name.replace(/\.[^.]+$/, '').trim() || 'Sello'
      let name = base
      for (let n = 2; entries.some((s) => s.name === name); n++) name = base + ' (' + n + ')'
      return { id: uid(), name, png }
    })
  }

  const scale = Math.min(204 / page.w, 254 / page.h)
  return (
    <fieldset className="stampLibrary" disabled={busy || loading}>
      <legend>Administrador de sellos</legend>
      <label className="pickPdf">
        <ImagePlus />
        {loading ? 'Abriendo biblioteca…' : 'Añadir foto del sello'}
        <input
          type="file"
          aria-label="Foto del sello"
          accept="image/jpeg,image/png,image/webp"
          onChange={(e) => {
            const file = e.target.files?.[0]
            e.target.value = ''
            if (file) importPhoto(file)
          }}
        />
      </label>
      <small>
        JPG, PNG o WebP sobre papel blanco. El PNG se guarda{' '}
        {desktopToken ? 'en tu perfil de Windows.' : 'solo en este navegador.'}
      </small>
      {error && (
        <div className="error2" role="alert">
          {error}
        </div>
      )}
      {stamp && (
        <>
          <div className="stampSelection">
            <div className="stampSample">
              <img src={url || undefined} alt="Sello sin fondo" />
            </div>
            <select
              aria-label="Sellos guardados"
              className="field"
              value={stamp.id}
              onChange={(e) => choose(entries.find((s) => s.id === e.target.value))}
            >
              {entries.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
            <button
              title="Renombrar sello"
              onClick={() => {
                const name = window.prompt('Nombre del sello', stamp.name)?.trim()
                if (!name || name === stamp.name) return
                if (entries.some((s) => s.name === name))
                  return setError('Ya existe un sello con ese nombre.')
                update(async () => ({ ...stamp, name }))
              }}
            >
              <Pencil />
            </button>
            <button title="Descargar PNG" onClick={() => save(stamp.png, stamp.name + '.png')}>
              <Download />
            </button>
            <button
              title="Eliminar sello"
              onClick={() => {
                if (
                  window.confirm(
                    '¿Eliminar «' + stamp.name + '» de la biblioteca? Los PDF ya sellados se conservan.',
                  )
                )
                  update(async () => undefined)
              }}
            >
              <Trash2 />
            </button>
          </div>
          <div className="stampLayout">
            <div>
              <label>
                Posición
                <select className="field" value={anchor} onChange={(e) => setAnchor(+e.target.value)}>
                  {positions.map((name, i) => (
                    <option key={name} value={i}>
                      {name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Ancho · {width} %
                <input
                  type="range"
                  min={5}
                  max={90}
                  value={width}
                  onChange={(e) => setWidth(+e.target.value)}
                />
              </label>
              <label>
                Opacidad · {Math.round(opacity * 100)} %
                <input
                  type="range"
                  min={5}
                  max={100}
                  value={Math.round(opacity * 100)}
                  onChange={(e) => setOpacity(+e.target.value / 100)}
                />
              </label>
              <div className="row">
                {['X (mm)', 'Y (mm)'].map((title, k) => (
                  <label key={title}>
                    {title}
                    <input
                      className="field"
                      type="number"
                      step="0.1"
                      value={Number.isNaN(offset[k]) ? '' : offset[k]}
                      onChange={(e) => {
                        const next = [...offset]
                        next[k] = e.target.valueAsNumber
                        setOffset(next)
                      }}
                      onBlur={() => {
                        if (Number.isNaN(offset[k])) setOffset(offset.map((n) => n || 0))
                      }}
                    />
                  </label>
                ))}
              </div>
              <div className="segments">
                {['←', '↑', '↓', '→'].map((label, j) => (
                  <button
                    key={label}
                    title={label + ' 1 mm'}
                    onClick={() =>
                      setOffset([
                        +(offset[0] + [-1, 0, 0, 1][j]).toFixed(2),
                        +(offset[1] + [0, -1, 1, 0][j]).toFixed(2),
                      ])
                    }
                  >
                    {label}
                  </button>
                ))}
                <button title="Centrar desplazamiento" onClick={() => setOffset([0, 0])}>
                  0
                </button>
              </div>
              <small>Flechas de 1 mm. X positiva a la derecha, Y positiva hacia abajo.</small>
            </div>
            <div className="stampPreview">
              <div
                className="thumb"
                style={{ width: page.w * scale, maxWidth: '100%', aspectRatio: page.w / page.h }}
              >
                <Raster p={page} session={session} scale={scale} preview />
                <img
                  src={url || undefined}
                  alt="Posición del sello"
                  style={{
                    position: 'absolute',
                    transform:
                      'translate(' +
                      (((offset[0] * 72) / 25.4 / page.w) * 10000) / width +
                      '%,' +
                      (((offset[1] * 72) / 25.4 / page.h) * 100) / 0.9 +
                      '%)',
                    top: '5%',
                    height: '90%',
                    width: width + '%',
                    opacity,
                    objectFit: 'contain',
                    left: [5, (100 - width) / 2, 95 - width][anchor % 3] + '%',
                    objectPosition: (anchor % 3) * 50 + '% ' + Math.floor(anchor / 3) * 50 + '%',
                  }}
                />
              </div>
              <small>Vista previa · pág. {number}</small>
            </div>
          </div>
        </>
      )}
    </fieldset>
  )
}
