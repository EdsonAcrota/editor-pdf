import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { GripHorizontal, Volume2, X, Minus, Plus } from 'lucide-react'
import { api, clamp } from './model'

const dictionary: Promise<Map<string, string[]>> = fetch(import.meta.env.BASE_URL + 'assets/eng-es.json')
  .then((res) => res.json())
  .then((words) => new Map<string, string[]>(Object.entries(words)))
  .catch(() => new Map())
const cache = new Map<string, string>()

async function translate(session: string, text: string, signal: AbortSignal) {
  const key = text.toLowerCase().replace(/^[^a-z0-9]+|[^a-z0-9]+$/g, '')
  const words = await dictionary
  const exact = words.get(key)
  if (exact) return { value: exact.slice(0, 3).join(' · '), local: true }
  const cached = cache.get(text)
  if (cached) return { value: cached, local: false }
  const result = (await (await api('translate', { key: session, text }, signal)).json()).text
  if (cache.size >= 128) cache.delete(cache.keys().next().value!)
  cache.set(text, result)
  return { value: result, local: false }
}

function speak(text: string, lang: string) {
  if (!window.speechSynthesis) return
  speechSynthesis.cancel()
  const voice = new SpeechSynthesisUtterance(text)
  voice.lang = lang
  voice.rate = 0.88
  speechSynthesis.speak(voice)
}

export function Translation({
  session,
  text,
  anchor,
  close,
}: {
  session: string
  text: string
  anchor: DOMRect
  close: () => void
}) {
  const ref = useRef<HTMLDivElement>(null)
  const [result, set] = useState<{ value: string; local: boolean }>()
  const [info, notice] = useState('Traduciendo…')
  useEffect(() => {
    const controller = new AbortController()
    translate(session, text, controller.signal).then(
      (value) => {
        if (!controller.signal.aborted) set(value)
      },
      (err) => {
        if (!controller.signal.aborted) notice(err.message)
      },
    )
    return () => {
      controller.abort()
      window.speechSynthesis?.cancel()
    }
  }, [session, text])
  useLayoutEffect(() => {
    const el = ref.current!
    const reader = el.parentElement!.querySelector<HTMLElement>('.reading')!
    function position() {
      const parent = el.parentElement!.getBoundingClientRect()
      const pages = Array.from(reader.querySelectorAll('.sheetFrame'), (page) => page.getBoundingClientRect())
      const right = Math.max(
        0,
        ...pages.filter((p) => p.bottom > parent.top && p.top < parent.bottom).map((p) => p.right),
      )
      const available = reader.getBoundingClientRect().left + reader.clientWidth - right - 18
      el.classList.toggle('belowPage', available < 205 || !right)
      el.style.setProperty('--gloss-left', right - parent.left + 9 + 'px')
      el.style.setProperty('--gloss-width', Math.min(325, Math.max(205, available)) + 'px')
      el.style.setProperty(
        '--gloss-top',
        clamp(anchor.top - parent.top - 8, 12, parent.height - el.offsetHeight - 12) + 'px',
      )
    }
    position()
    const observer = new ResizeObserver(position)
    observer.observe(el.parentElement!)
    observer.observe(el)
    observer.observe(reader)
    const page = reader.querySelector('.sheetFrame')
    if (page) observer.observe(page)
    reader.addEventListener('scroll', position)
    return () => {
      observer.disconnect()
      reader.removeEventListener('scroll', position)
    }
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
        <strong>{result?.value || info}</strong>
        {result && (
          <button title="Escuchar en español" onClick={() => speak(result.value, 'es-ES')}>
            <Volume2 />
          </button>
        )}
      </div>
      {result?.local ? (
        <a
          href={import.meta.env.BASE_URL + 'assets/eng-es.txt'}
          target="_blank"
          rel="noopener"
          style={{ fontSize: 10, color: '#70809b' }}
        >
          FreeDict · WikDict · CC BY-SA
        </a>
      ) : (
        <small style={{ fontSize: 10, color: '#70809b' }}>Google Translate · EN → ES</small>
      )}
    </div>
  )
}

export function MeasurePanel({ children, close }: { children: ReactNode; close: () => void }) {
  return (
    <FloatingPanel title="Medir plano" closeLabel="Cerrar medición" close={close}>
      {children}
    </FloatingPanel>
  )
}

export function FloatingPanel({
  children,
  close,
  title,
  closeLabel,
  className = '',
}: {
  children: ReactNode
  close: () => void
  title: string
  closeLabel: string
  className?: string
}) {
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
    <section ref={ref} className={'measurePanel ' + className} aria-label={title}>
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
        <GripHorizontal /> {title}
        <button title={mini ? 'Expandir' : 'Minimizar'} onClick={() => minimize(!mini)}>
          {mini ? <Plus /> : <Minus />}
        </button>
        <button title={closeLabel} onClick={close}>
          <X />
        </button>
      </div>
      <div className={className ? 'floatingBody' : 'measureBody'} hidden={mini}>
        {children}
      </div>
    </section>
  )
}
