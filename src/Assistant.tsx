import { useEffect, useRef, useState, useMemo } from 'react'
import {
  Sparkles,
  X,
  Settings2,
  RefreshCw,
  ChevronDown,
  ChevronLeft,
  ArrowUp,
  Cloud,
  Monitor,
  FileText,
  Languages,
  SpellCheck,
  Minimize2,
  ScanSearch,
  ListChecks,
  WandSparkles,
  MessageCircle,
  TableProperties,
  LoaderCircle,
  Clipboard,
  FilePlus2,
  Replace,
  FileDiff,
  ExternalLink,
  ShieldCheck,
  Square,
  Eye,
  History,
  Trash2,
  ArrowRight,
} from 'lucide-react'
import { api, fitSuggestion, type Sheet, type Block } from './model'
import {
  chunks,
  contextOf,
  pageRange,
  replacedText,
  changedNumbers,
  type Segment,
  type Target,
} from './assistantText'

type Provider = {
  id: string
  name: string
  models: { id: string; cloud: boolean }[]
  configured: boolean
  env: string
}
type Catalog = { providers: Provider[]; ollamaError?: string; embeddings: string[] }
const actions = [
  ['ask', 'Preguntar', MessageCircle, '¿Qué quieres saber del documento?'],
  ['summarize', 'Resumir', FileText, 'Ej. Resume en cinco puntos principales'],
  ['rewrite', 'Reescribir', WandSparkles, 'Ej. Usa un tono formal y directo'],
  ['proofread', 'Corregir', SpellCheck, 'Ej. Corrige ortografía y puntuación'],
  ['translate', 'Traducir', Languages, 'Indicaciones de traducción (opcional)'],
  ['shorten', 'Abreviar', Minimize2, 'Ej. Conserva los datos y reduce a la mitad'],
  ['extract', 'Extraer datos', TableProperties, 'Ej. Extrae fechas, importes y responsables'],
  ['review', 'Revisar', ListChecks, 'Ej. Busca inconsistencias en cifras y fechas'],
  ['semantic', 'Buscar por significado', ScanSearch, 'Ej. ¿Dónde se habla de materiales sostenibles?'],
  ['compare', 'Analizar cambios', FileDiff, 'Ej. ¿Qué diferencias modifican el alcance?'],
] as const
type Task = (typeof actions)[number][0]
type Scope = 'document' | 'page' | 'block' | 'range' | 'hits' | 'compare'
type Result = {
  pageIds: string[]
  text: string
  question: string
  title: string
  model: string
  target?: Target
  pages: number[]
  partial: boolean
}
type Props = {
  visible: boolean
  session: string
  pages: Sheet[]
  i: number
  b?: Block
  fragment?: [number, number]
  close: () => void
  go: (n: number) => void
  insert: (text: string, title: string) => void
  replace: (target: Target, text: string, size?: number) => void
  diff?: { text: string }
  notify: (s: string) => void
}
type Pending = {
  pageIds: string[]
  provider: string
  model: string
  task: Task
  instruction: string
  context: string
  pages: number[]
  partial: boolean
  target?: Target
  title: string
}
const msg = (e: unknown) => (e as Error).message
const names: Record<string, string> = {
  anthropic: 'Claude · Anthropic',
  gemini: 'Google Gemini',
  ollama: 'Ollama',
  openai: 'OpenAI',
  openrouter: 'OpenRouter',
  deepseek: 'DeepSeek',
}
export function Assistant({
  visible,
  session,
  pages,
  i,
  b,
  fragment,
  close,
  go,
  insert,
  replace,
  diff,
  notify,
}: Props) {
  const [catalog, setCatalog] = useState<Catalog>(),
    [loading, setLoading] = useState(false)
  const [provider, setProvider] = useState('ollama'),
    [models, setModels] = useState<Record<string, string>>({})
  const [keys, setKeys] = useState<Record<string, string>>({}),
    [embedding, setEmbedding] = useState('')
  const [settings, setSettings] = useState(false),
    [task, setTask] = useState<Task>('ask')
  const [scope, setScope] = useState<Scope>('document'),
    [range, setRange] = useState(''),
    [language, setLanguage] = useState('Inglés')
  const [prompt, setPrompt] = useState(''),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false)
  const [history, setHistory] = useState<Result[]>([]),
    [historyView, setHistoryView] = useState(false)
  const [result, setResult] = useState<Result>(),
    [hits, setHits] = useState<Segment[]>([])
  const [pending, setPending] = useState<Pending>(),
    [showText, setShowText] = useState(false)
  const [editingResponse, setEditingResponse] = useState(false)
  const [fitText, setFitText] = useState(false)
  useEffect(() => setFitText(false), [result])
  const abort = useRef<AbortController | null>(null)
  const scroller = useRef<HTMLDivElement>(null)
  const previous = useRef<{ text: string } | undefined>(undefined)
  const isSearch = task === 'semantic'
  const selected = catalog?.providers.find((p) => p.id === provider)
  const choices = selected?.models || []
  const model = models[provider] ?? choices[0]?.id ?? ''
  const cloud = !isSearch && (provider !== 'ollama' || !!choices.find((m) => m.id === model)?.cloud)
  const embed = embedding || catalog?.embeddings?.[0] || ''
  const available = !!(b?.kind === 'text' && b.text.trim())
  const [start, end] = fragment || [0, b?.text.length || 0]
  const focus = available && b ? b.text.slice(start, end) : ''
  const action = actions.find((a) => a[0] === task)!
  const indices = useMemo(
    () =>
      scope === 'page' || scope === 'block' ? [i] : pageRange(scope === 'range' ? range : '', pages.length),
    [scope, i, range, pages.length],
  )
  const parts = useMemo(
    () =>
      scope === 'block'
        ? focus
          ? [{ page: i + 1, text: focus }]
          : []
        : scope === 'hits'
          ? hits
          : scope === 'compare'
            ? []
            : chunks(pages, indices),
    [pages, indices, scope, hits, focus, i],
  )
  const budget = cloud ? 70000 : 8000
  const content = useMemo(
    () =>
      scope === 'compare'
        ? {
            context: diff?.text.slice(0, budget) || '',
            partial: (diff?.text.length || 0) > budget,
            parts: [],
          }
        : scope === 'block' && ['rewrite', 'proofread', 'translate', 'shorten'].includes(task)
          ? { context: focus.slice(0, budget), partial: focus.length > budget, parts }
          : contextOf(parts, budget, task === 'ask' ? prompt : ''),
    [parts, scope, diff, budget, task, prompt, focus],
  )
  const originalPage = result?.target && pages.find((p) => p.uid === result.target?.pageId)
  const originalBox = originalPage?.blocks.find((o) => o.id === result?.target?.id)
  const stale = result?.target && originalBox?.text !== result.target.before
  const proposedSize = useMemo(() => {
    if (!result?.target || !originalBox || !originalPage || stale) return
    return fitSuggestion(originalPage, originalBox, replacedText(result.target, result.text.trim()))
  }, [result, originalBox, originalPage, stale])
  const pageIndex = (entry: Result, n: number) =>
    pages.findIndex((p) => p.uid === entry.pageIds[entry.pages.indexOf(n)])
  const scroll = () =>
    requestAnimationFrame(() => {
      if (scroller.current) scroller.current.scrollTop = 0
    })
  async function refresh() {
    setLoading(true)
    setError('')
    try {
      const data: Catalog = await (await api('ai/catalog', { key: session })).json()
      setCatalog(data)
      const ol = data.providers.find((p) => p.id === 'ollama')
      setModels((m) => ({
        ...m,
        ollama:
          ol?.models.find((x) => x.id === m.ollama && !x.cloud)?.id ||
          ol?.models.find((x) => !x.cloud)?.id ||
          '',
      }))
      if (!data.embeddings.includes(embedding)) setEmbedding('')
    } catch (e) {
      setError(msg(e))
    } finally {
      setLoading(false)
    }
  }
  useEffect(() => {
    if (visible && !catalog && !loading) refresh()
  }, [visible])
  useEffect(() => () => abort.current?.abort(), [])
  useEffect(() => {
    if (diff && diff !== previous.current) {
      previous.current = diff
      abort.current?.abort()
      choose('compare')
      setSettings(false)
    }
  }, [diff])
  useEffect(() => {
    if (!visible) setPending(undefined)
  }, [visible])
  useEffect(() => {
    if (!available && scope === 'block') setScope('page')
  }, [available])
  useEffect(() => {
    setHits([])
    if (scope === 'hits') setScope('document')
  }, [pages])
  function choose(next: Task) {
    setTask(next)
    setPrompt('')
    setError('')
    setResult(undefined)
    setPending(undefined)
    setHistoryView(false)
    setEditingResponse(false)
    setShowText(false)
    if (['rewrite', 'proofread', 'translate', 'shorten'].includes(next))
      setScope(available ? 'block' : 'page')
    else if (next === 'compare') setScope('compare')
    else if (next === 'semantic' || scope === 'compare' || scope === 'hits') setScope('document')
    scroll()
  }
  function stop() {
    abort.current?.abort()
    abort.current = null
    setBusy(false)
  }
  async function run(p: Pending, allowCloud = false) {
    setPending(undefined)
    setBusy(true)
    setError('')
    setResult(undefined)
    setEditingResponse(false)
    setShowText(false)
    scroll()
    const ctl = new AbortController()
    abort.current = ctl
    try {
      if (p.task === 'semantic') {
        setHits([])
        const data = await (
          await api(
            'ai/search',
            { key: session, model: embed, query: prompt.trim(), chunks: parts.map((x) => x.text) },
            ctl.signal,
          )
        ).json()
        if (!ctl.signal.aborted) setHits(data.hits.map((h: { index: number }) => parts[h.index]))
      } else {
        const payload = {
          key: session,
          provider: p.provider,
          model: p.model,
          apiKey: keys[p.provider]?.trim() || '',
          task: p.task,
          instruction: p.instruction,
          context: p.context,
          allowCloud,
        }
        const r = await (await api('ai/generate', payload, ctl.signal)).json()
        if (ctl.signal.aborted) return
        const entry: Result = {
          text: r.text,
          question: p.instruction,
          title: p.title,
          model: r.model,
          target: p.target,
          pages: p.pages,
          pageIds: p.pageIds,
          partial: p.partial,
        }
        setResult(entry)
        setHistory((old) => [entry, ...old].slice(0, 20))
      }
    } catch (e) {
      if (!ctl.signal.aborted) setError(msg(e))
    } finally {
      if (abort.current === ctl) {
        setBusy(false)
        abort.current = null
        scroll()
      }
    }
  }
  function submit() {
    setError('')
    if (!indices.length) {
      setError('Indica un intervalo válido, por ejemplo 1-3, 5.')
      return
    }
    if (!content.context.trim()) {
      setError('No hay texto en este ámbito. Para escaneos, ejecuta OCR primero.')
      return
    }
    if ((task === 'ask' || isSearch) && !prompt.trim()) {
      setError('Escribe una pregunta para continuar.')
      return
    }
    if (isSearch && parts.length > 160) {
      setError('Elige un intervalo de páginas con hasta 160 fragmentos.')
      return
    }
    if (
      !isSearch &&
      (!model.trim() || (provider !== 'ollama' && !keys[provider]?.trim() && !selected?.configured))
    ) {
      setSettings(true)
      setError('Selecciona el modelo y configura la conexión.')
      return
    }
    if (isSearch && !embed) {
      setSettings(true)
      setError('Selecciona un modelo local de embeddings.')
      return
    }
    const target =
      scope === 'block' && b && !content.partial
        ? { pageId: pages[i].uid, id: b.id, before: b.text, start, end }
        : undefined
    const consulted = scope === 'compare' ? [] : [...new Set(content.parts.map((p) => p.page))]
    const input: Pending = {
      provider,
      model: model.trim(),
      task,
      title: action[1],
      context: content.context,
      partial: content.partial,
      pages: consulted,
      pageIds: consulted.map((n) => pages[n - 1].uid),
      target,
      instruction: (task === 'translate' ? 'Idioma de destino: ' + language + '. ' : '') + prompt.trim(),
    }
    if (cloud) {
      setPending(input)
      scroll()
    } else run(input)
  }
  function answerText(entry: Result) {
    return entry.text.split(/(\[p\.\s*\d+\])/gi).map((part, idx) => {
      const match = part.match(/^\[p\.\s*(\d+)\]$/i)
      return match && entry.pages.includes(+match[1]) ? (
        <button
          key={idx}
          className="refLink"
          disabled={pageIndex(entry, +match[1]) < 0}
          onClick={() => go(pageIndex(entry, +match[1]))}
        >
          {part}
          <ExternalLink />
        </button>
      ) : (
        part
      )
    })
  }
  const privacy = cloud ? (
    <>
      <Cloud />
      Nube
    </>
  ) : (
    <>
      <Monitor />
      Local
    </>
  )
  const connect = (
    <div className="aiConnection">
      <button
        className="modelTrigger"
        disabled={busy || loading}
        onClick={() => {
          setSettings(true)
          setPending(undefined)
          setError('')
          scroll()
        }}
        title="Configurar proveedor y modelo"
      >
        <span className={cloud ? 'isCloud' : 'isLocal'}>{privacy}</span>
        <span>{loading ? 'Detectando modelos…' : (isSearch ? embed : model) || 'Configurar modelo'}</span>
        <ChevronDown />
      </button>
    </div>
  )
  const warning = error && (
    <p className="error2" role="alert">
      {error}
    </p>
  )
  const compose = !settings && !pending && !historyView && !busy
  return (
    <aside
      className="assistant"
      style={{ display: visible ? 'flex' : 'none' }}
      onKeyDown={(e) => {
        e.stopPropagation()
        if (e.key === 'Escape') {
          if (pending) setPending(undefined)
          else if (settings) setSettings(false)
          else if (historyView) setHistoryView(false)
          else close()
        }
      }}
    >
      <div className="sideTitle">
        <Sparkles />
        Asistente IA
        <div className="grow" />
        <button
          title="Historial de esta sesión"
          disabled={busy}
          onClick={() => {
            setHistoryView(!historyView)
            setSettings(false)
            setPending(undefined)
          }}
        >
          <History />
        </button>
        <button
          title="Configurar IA"
          disabled={busy}
          onClick={() => {
            setSettings(!settings)
            setHistoryView(false)
            setPending(undefined)
            setError('')
          }}
        >
          <Settings2 />
        </button>
        <button title="Cerrar asistente" onClick={close}>
          <X />
        </button>
      </div>
      {!settings && !pending && !historyView && connect}
      <div className="aiScroll" ref={scroller}>
        {settings ? (
          <div className="aiSettings">
            <h3>
              <button
                title="Volver al asistente"
                onClick={() => {
                  setSettings(false)
                  setError('')
                }}
              >
                <ChevronLeft />
              </button>
              Conexión de IA
            </h3>
            {warning}
            <label>
              Proveedor
              <select
                aria-label="Proveedor IA"
                value={provider}
                onChange={(e) => {
                  setProvider(e.target.value)
                  setError('')
                  if (isSearch) choose('ask')
                }}
              >
                {catalog?.providers.map((p) => (
                  <option key={p.id} value={p.id}>
                    {names[p.id] || p.name}
                  </option>
                ))}
              </select>
            </label>
            {provider === 'ollama' ? (
              <>
                <label>
                  Modelo de conversación
                  <select
                    aria-label="Modelo Ollama"
                    value={model}
                    onChange={(e) => setModels({ ...models, ollama: e.target.value })}
                  >
                    {!model && <option value="">Seleccionar modelo</option>}
                    <optgroup label="En este equipo">
                      {choices
                        .filter((m) => !m.cloud)
                        .map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.id}
                          </option>
                        ))}
                    </optgroup>
                    <optgroup label="Ollama Cloud · remoto">
                      {choices
                        .filter((m) => m.cloud)
                        .map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.id}
                          </option>
                        ))}
                    </optgroup>
                  </select>
                </label>
                {catalog?.ollamaError ? (
                  <p className="error2">{catalog.ollamaError}</p>
                ) : (
                  <small>
                    Se detectaron {choices.filter((m) => !m.cloud).length} modelos de conversación locales y{' '}
                    {choices.filter((m) => m.cloud).length} remotos.
                  </small>
                )}
                <button className="outline refresh" disabled={loading} onClick={refresh}>
                  <RefreshCw className={loading ? 'spin' : ''} />
                  Volver a detectar
                </button>
              </>
            ) : (
              <>
                <label>
                  Modelo
                  <input
                    list="modelNames"
                    aria-label="Modelo de API"
                    value={model}
                    onChange={(e) => setModels({ ...models, [provider]: e.target.value })}
                  />
                </label>
                <datalist id="modelNames">
                  {choices.map((m) => (
                    <option value={m.id} key={m.id} />
                  ))}
                </datalist>
                <label>
                  Clave de API
                  <input
                    type="password"
                    autoComplete="off"
                    spellCheck={false}
                    placeholder={
                      selected?.configured ? 'Variable de entorno disponible' : 'Introduce tu clave'
                    }
                    value={keys[provider] || ''}
                    onChange={(e) => setKeys({ ...keys, [provider]: e.target.value })}
                  />
                </label>
                <small>
                  La clave que escribas se usa solo en esta sesión del documento. También se admite la
                  variable <b>{selected?.env}</b>.
                </small>
                {keys[provider] && (
                  <button className="inlineAction" onClick={() => setKeys({ ...keys, [provider]: '' })}>
                    Borrar clave de sesión
                  </button>
                )}
              </>
            )}
            <label>
              Búsqueda semántica local
              <select
                aria-label="Modelo de búsqueda semántica"
                value={embed}
                onChange={(e) => setEmbedding(e.target.value)}
              >
                {!catalog?.embeddings.length && <option value="">Sin modelo de embeddings</option>}
                {catalog?.embeddings.map((m) => (
                  <option key={m}>{m}</option>
                ))}
              </select>
            </label>
            <p className="privacyNote">
              <ShieldCheck />
              Antes de usar un modelo remoto, podrás revisar el contenido y confirmar el envío. El proveedor
              puede cobrar por el uso.
            </p>
            <button
              className="primary aiRun"
              onClick={() => {
                setSettings(false)
                setError('')
                scroll()
              }}
            >
              Volver al asistente
            </button>
          </div>
        ) : pending ? (
          <div className="remoteCheck">
            <h3>
              <Cloud />
              Confirmar envío a la nube
            </h3>
            <p>
              Proveedor: <b>{names[pending.provider]}</b>
              <br />
              Modelo: <b>{pending.model}</b>
            </p>
            <p>
              Se compartirán la instrucción de {pending.title.toLowerCase()} y estos textos. Revisa que tengas
              permiso para enviarlos. Puede haber costes de API.
            </p>
            <pre>
              {pending.instruction}
              {'\n\n'}
              {pending.context}
            </pre>
            <div className="buttons">
              <button className="outline" onClick={() => setPending(undefined)}>
                Cancelar
              </button>
              <button className="primary" onClick={() => run(pending, true)}>
                Confirmar y enviar
              </button>
            </div>
          </div>
        ) : historyView ? (
          <div className="aiHistory">
            <h3>
              Historial del documento
              <button
                title="Borrar historial"
                onClick={() => {
                  setHistory([])
                  setResult(undefined)
                }}
              >
                <Trash2 />
              </button>
            </h3>
            {!history.length && <p>Aquí aparecerán las respuestas de esta sesión.</p>}
            {history.map((entry, j) => (
              <button
                key={j}
                onClick={() => {
                  setResult(entry)
                  setEditingResponse(false)
                  setHistoryView(false)
                  scroll()
                }}
              >
                <strong>{entry.question || entry.title}</strong>
                <span>{entry.text.slice(0, 94)}…</span>
              </button>
            ))}
            <button className="inlineAction" onClick={() => setHistoryView(false)}>
              Volver al asistente
            </button>
          </div>
        ) : busy ? (
          <div className="aiBusy">
            <LoaderCircle className="spin" />
            <h3>{isSearch ? 'Buscando fragmentos…' : 'Preparando respuesta…'}</h3>
            <p>
              {cloud
                ? 'Consulta remota en curso.'
                : 'Ollama puede tardar al cargar el modelo por primera vez.'}
            </p>
            <button className="outline" onClick={stop}>
              <Square />
              Dejar de esperar
            </button>
          </div>
        ) : result ? (
          <div className="aiAnswer">
            <button
              className="inlineAction"
              onClick={() => {
                setResult(undefined)
                setEditingResponse(false)
                setPrompt('')
                scroll()
              }}
            >
              <ChevronLeft />
              Nueva consulta
            </button>
            <h3>{result.title}</h3>
            {result.question && <div className="questionBubble">{result.question}</div>}
            <small>
              {result.model}
              {result.partial ? ' · Contexto parcial' : ''}
            </small>
            {editingResponse ? (
              <textarea
                aria-label="Revisar propuesta"
                value={result.text}
                onChange={(e) => setResult({ ...result, text: e.target.value })}
              />
            ) : (
              <div className="answerText">{answerText(result)}</div>
            )}
            {result.pages.length > 0 && (
              <div className="sourceList">
                Páginas consultadas
                <div>
                  {result.pages.slice(0, 24).map((n) => (
                    <button
                      key={n}
                      disabled={pageIndex(result, n) < 0}
                      title={
                        pageIndex(result, n) < 0
                          ? 'Página eliminada'
                          : 'Ir a página ' + (pageIndex(result, n) + 1)
                      }
                      onClick={() => go(pageIndex(result, n))}
                    >
                      {n}
                    </button>
                  ))}
                  {result.pages.length > 24 && <span>+{result.pages.length - 24}</span>}
                </div>
              </div>
            )}
            <div className="answerActions">
              <button
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(result.text)
                    notify('Respuesta copiada.')
                  } catch {
                    setError('Selecciona la respuesta y usa Ctrl+C.')
                  }
                }}
              >
                <Clipboard />
                Copiar
              </button>
              <button onClick={() => setEditingResponse(!editingResponse)}>
                {editingResponse ? 'Ver propuesta' : 'Editar propuesta'}
              </button>
            </div>
            {result.target && (
              <>
                <details>
                  <summary>Texto original</summary>
                  <pre>{result.target.before.slice(result.target.start, result.target.end)}</pre>
                </details>
                {changedNumbers(
                  result.target.before.slice(result.target.start, result.target.end),
                  result.text,
                ) && (
                  <small className="caution" role="status">
                    La propuesta cambia cifras o su orden. Revisa fechas, importes y cantidades antes de
                    aplicarla.
                  </small>
                )}
                {proposedSize === null && (
                  <small className="caution">
                    El texto podría desbordar el cuadro. Puedes abreviarlo o insertarlo en otra página.
                  </small>
                )}
                {proposedSize && originalBox && proposedSize < originalBox.size && (
                  <label className="fitProposal">
                    <input type="checkbox" checked={fitText} onChange={(e) => setFitText(e.target.checked)} />
                    Ajustar al cuadro original con letra de {proposedSize.toLocaleString('es-CO')} pt
                  </label>
                )}
                {stale ? (
                  <p>El texto original cambió. Vuelve a generar la propuesta.</p>
                ) : (
                  <button
                    className="primary aiRun"
                    disabled={!result.text.trim()}
                    onClick={() =>
                      replace(
                        result.target!,
                        result.text.trim(),
                        fitText && proposedSize ? proposedSize : undefined,
                      )
                    }
                  >
                    <Replace />
                    Aplicar al texto original
                  </button>
                )}
              </>
            )}
            <button
              className="outline aiRun"
              disabled={!result.text.trim()}
              onClick={() => insert(result.text, result.title)}
            >
              <FilePlus2 />
              Insertar en página nueva
            </button>
            <small>Comprueba las respuestas y referencias con el documento original.</small>
            {warning}
          </div>
        ) : isSearch && hits.length ? (
          <div className="aiAnswer">
            <button
              className="inlineAction"
              onClick={() => {
                setHits([])
                scroll()
              }}
            >
              <ChevronLeft />
              Nueva búsqueda
            </button>
            <h3>Fragmentos relacionados</h3>
            <button
              className="primary aiRun"
              onClick={() => {
                setTask('ask')
                setScope('hits')
                scroll()
              }}
            >
              Preguntar sobre estos resultados
              <ArrowRight />
            </button>
            {hits.map((hit, j) => (
              <button key={j} className="hit" onClick={() => go(hit.page - 1)}>
                <strong>
                  Página {hit.page} <ExternalLink />
                </strong>
                <span>
                  {hit.text.slice(0, 310)}
                  {hit.text.length > 310 ? '…' : ''}
                </span>
              </button>
            ))}
          </div>
        ) : (
          <>
            <div className="aiIntro">
              <h3>¿Qué quieres hacer?</h3>
              <div className="actionTiles">
                {actions
                  .filter((a) => a[0] !== 'compare' || diff)
                  .map(([id, label, Icon]) => (
                    <button
                      key={id}
                      className={id === 'semantic' && !diff ? 'full' : ''}
                      aria-pressed={task === id}
                      onClick={() => choose(id)}
                    >
                      <Icon />
                      {label}
                    </button>
                  ))}
              </div>
            </div>
            <div className="aiSource">
              <label>
                Contenido de la consulta
                <select
                  value={scope}
                  disabled={task === 'compare'}
                  aria-label="Contenido de la consulta"
                  onChange={(e) => setScope(e.target.value as Scope)}
                >
                  <option value="document">Documento completo · {pages.length} pág.</option>
                  <option value="page">Página actual · {i + 1}</option>
                  {available && (
                    <option value="block">
                      {fragment ? 'Fragmento seleccionado' : 'Cuadro seleccionado'}
                    </option>
                  )}
                  <option value="range">Intervalo de páginas</option>
                  {hits.length > 0 && <option value="hits">Resultados de búsqueda</option>}
                  {diff && task === 'compare' && <option value="compare">Informe de diferencias</option>}
                </select>
              </label>
              {scope === 'range' && (
                <input placeholder="Ej. 1-4, 7" value={range} onChange={(e) => setRange(e.target.value)} />
              )}
              {task === 'translate' && (
                <label>
                  Idioma de destino
                  <input value={language} onChange={(e) => setLanguage(e.target.value)} maxLength={80} />
                </label>
              )}
              {scope === 'block' && (
                <div className="excerpt">
                  {focus.slice(0, 165)}
                  {focus.length > 165 ? '…' : ''}
                </div>
              )}
              <button className="reviewSource" onClick={() => setShowText(!showText)}>
                <Eye />
                {isSearch
                  ? parts.length + ' fragmentos locales'
                  : content.context.length.toLocaleString('es-CO') + ' caracteres'}
                <ChevronDown />
              </button>
              {showText && <pre>{isSearch ? parts.map((p) => p.text).join('\n\n') : content.context}</pre>}
              {!isSearch && content.partial && (
                <small className="caution">
                  Contenido parcial. Se seleccionaron fragmentos por longitud. Reduce el intervalo para leer
                  el texto completo.
                </small>
              )}
              {!indices.length && <small>Indica páginas del 1 al {pages.length}.</small>}
              {!isSearch &&
                scope !== 'compare' &&
                new Set(parts.map((p) => p.page)).size < indices.length && (
                  <small>Hay páginas sin texto editable. Usa OCR para incluirlas.</small>
                )}
              {isSearch && (
                <small>
                  Busca conceptos con Ollama aunque se expresen con otras palabras. Solo se usa el modelo
                  local de embeddings.
                </small>
              )}
            </div>
            {warning}
          </>
        )}
      </div>
      {compose && !result && !(isSearch && hits.length > 0) && (
        <div className="aiCompose">
          <div>
            <textarea
              aria-label="Instrucciones para la IA"
              rows={2}
              maxLength={isSearch ? 1800 : 3600}
              value={prompt}
              placeholder={action[3]}
              onChange={(e) => setPrompt(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault()
                  submit()
                }
              }}
            />
            <button
              className="primary"
              disabled={loading}
              title={cloud ? 'Revisar envío' : 'Ejecutar consulta'}
              onClick={submit}
            >
              {cloud ? 'Revisar' : task === 'ask' ? 'Preguntar' : isSearch ? 'Buscar' : action[1]}
              <ArrowUp />
            </button>
          </div>
          <small>{cloud ? 'Solicitud remota con confirmación' : 'Procesamiento local con Ollama'}</small>
        </div>
      )}
    </aside>
  )
}
