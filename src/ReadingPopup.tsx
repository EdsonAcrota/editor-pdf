import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { GripHorizontal, Volume2, X, Minus, Plus } from 'lucide-react'
import { clamp } from './model'

type Engine = { translate: (text: string) => Promise<string> }
type TranslatorAPI = { create: (options: object) => Promise<Engine> }
let engine: Promise<Engine> | undefined
const dictionary: Promise<Map<string, string[]>> = fetch('/assets/eng-es.json')
  .then((res) => res.json())
  .then((words) => new Map<string, string[]>(Object.entries(words)))
  .catch(() => new Map())
const cache = new Map<string, string>()

async function translate(text: string) {
  const cached = cache.get(text)
  if (cached) return cached
  const key = text.toLowerCase().replace(/^[^a-z0-9]+|[^a-z0-9]+$/g, '')
  const words = await dictionary
  const exact = words.get(key)
  if (exact) return exact.slice(0, 3).join(' · ')
  const api = (window as Window & { Translator?: TranslatorAPI }).Translator
  if (!api)
    throw Error('Este navegador solo admite el diccionario. Abre Pliego en Chrome para traducir frases.')
  if (!engine) {
    engine = api.create({ sourceLanguage: 'en', targetLanguage: 'es' }).catch((e) => {
      engine = undefined
      throw e
    })
  }
  const result = await (await engine).translate(text)
  if (cache.size >= 128) cache.delete(cache.keys().next().value!)
  cache.set(text, result)
  return result
}

function speak(text: string, lang: string) {
  if (!window.speechSynthesis) return
  speechSynthesis.cancel()
  const voice = new SpeechSynthesisUtterance(text)
  voice.lang = lang
  voice.rate = 0.88
  speechSynthesis.speak(voice)
}

export function Translation({ text, anchor, close }: { text: string; anchor: DOMRect; close: () => void }) {
  const ref = useRef<HTMLDivElement>(null)
  const [result, set] = useState('')
  const [info, notice] = useState('Traduciendo…')
  useEffect(() => {
    let active = true
    const timer = setTimeout(() => notice('Preparando inglés → español por primera vez…'), 1200)
    translate(text)
      .then(
        (value) => {
          if (active) set(value)
        },
        (err) => {
          if (active)
            notice(
              err.message.startsWith('Este navegador')
                ? err.message
                : 'No se pudo cargar el idioma. Comprueba la conexión y la traducción local del navegador.',
            )
        },
      )
      .finally(() => clearTimeout(timer))
    return () => {
      active = false
      clearTimeout(timer)
      window.speechSynthesis?.cancel()
    }
  }, [text])
  useLayoutEffect(() => {
    const el = ref.current!
    function position() {
      const { width, height } = el.getBoundingClientRect()
      el.style.left = clamp(anchor.left + (anchor.width - width) / 2, 10, innerWidth - width - 10) + 'px'
      const below = anchor.bottom + 9
      el.style.top =
        clamp(
          below + height < innerHeight - 12 ? below : anchor.top - height - 9,
          10,
          innerHeight - height - 10,
        ) + 'px'
    }
    position()
    window.addEventListener('resize', position)
    return () => window.removeEventListener('resize', position)
  }, [anchor, result, info])
  return (
    <div
      ref={ref}
      className="gloss"
      role="dialog"
      aria-label="Traducción"
      onMouseDown={(e) => e.preventDefault()}
    >
      <div>
        <small>EN → ES</small>
        <span>{text}</span>
        <button title="Escuchar en inglés" onClick={() => speak(text, 'en-US')}>
          <Volume2 />
        </button>
        <button title="Cerrar traducción" onClick={close}>
          <X />
        </button>
      </div>
      <div role="status">
        <strong>{result || info}</strong>
        {result && (
          <button title="Escuchar en español" onClick={() => speak(result, 'es-ES')}>
            <Volume2 />
          </button>
        )}
      </div>
      <a href="/assets/eng-es.txt" target="_blank" rel="noopener" style={{ fontSize: 10, color: '#70809b' }}>
        FreeDict · WikDict · CC BY-SA
      </a>
    </div>
  )
}

export function MeasurePanel({ children, close }: { children: ReactNode; close: () => void }) {
  const ref = useRef<HTMLElement>(null)
  const offset = useRef([0, 0])
  const [mini, minimize] = useState(false)
  useLayoutEffect(() => {
    const el = ref.current!
    function constrain() {
      const rect = el.getBoundingClientRect()
      if (rect.right > innerWidth - 8 || rect.left < 8)
        el.style.left = clamp(rect.left, 8, innerWidth - rect.width - 8) + 'px'
      if (rect.bottom > innerHeight - 8 || rect.top < 8)
        el.style.top = clamp(rect.top, 8, innerHeight - rect.height - 8) + 'px'
    }
    const obs = new ResizeObserver(constrain)
    obs.observe(el)
    window.addEventListener('resize', constrain)
    return () => {
      obs.disconnect()
      window.removeEventListener('resize', constrain)
    }
  }, [])
  return (
    <section ref={ref} className="measurePanel" aria-label="Medir plano">
      <div
        className="measureHandle"
        onPointerDown={(e) => {
          if ((e.target as Element).closest('button')) return
          const rect = ref.current!.getBoundingClientRect()
          offset.current = [e.clientX - rect.left, e.clientY - rect.top]
          e.currentTarget.setPointerCapture(e.pointerId)
        }}
        onPointerMove={(e) => {
          if (!e.currentTarget.hasPointerCapture(e.pointerId)) return
          const el = ref.current!
          el.style.left = clamp(e.clientX - offset.current[0], 8, innerWidth - el.offsetWidth - 8) + 'px'
          el.style.top = clamp(e.clientY - offset.current[1], 8, innerHeight - el.offsetHeight - 8) + 'px'
        }}
      >
        <GripHorizontal /> Medir plano
        <button title={mini ? 'Expandir' : 'Minimizar'} onClick={() => minimize(!mini)}>
          {mini ? <Plus /> : <Minus />}
        </button>
        <button title="Cerrar medición" onClick={close}>
          <X />
        </button>
      </div>
      <div className="measureBody" hidden={mini}>
        {children}
      </div>
    </section>
  )
}
