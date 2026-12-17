import { getDocument, GlobalWorkerOptions, Util, type PDFDocumentProxy } from 'pdfjs-dist'
import worker from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import { fresh, uid, save, type Doc, type Sheet, type Block } from './model'
GlobalWorkerOptions.workerSrc = worker
const documents = new Map<string, PDFDocumentProxy>()
const asset = (dir: string) => new URL('./' + dir + '/', document.baseURI).href
export type WebDoc = Doc & { file: File; locked: boolean }
export async function readPdf(file: File): Promise<WebDoc> {
  const bytes = await file.arrayBuffer()
  const fingerprint = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), (n) =>
    n.toString(16).padStart(2, '0'),
  ).join('')
  const signed = /\/ByteRange\s*\[\s*0\s+\d+\s+\d+\s+\d+\s*\]|\/DocMDP\b/.test(
    new TextDecoder('latin1').decode(bytes),
  )
  const task = getDocument({
    data: bytes,
    cMapUrl: asset('cmaps'),
    cMapPacked: true,
    standardFontDataUrl: asset('standard_fonts'),
    wasmUrl: asset('wasm'),
    iccUrl: asset('iccs'),
    useWorkerFetch: true,
  })
  let locked = false
  task.onPassword = (provide: (value: string | Error) => void, reason: number) => {
    locked = true
    const password = prompt((reason === 2 ? 'Contraseña incorrecta. ' : '') + 'Contraseña de ' + file.name)
    if (password === null) provide(new Error('Apertura cancelada.'))
    else provide(password)
  }
  try {
    const pdf = await task.promise
    const key = uid(),
      pages: Sheet[] = []
    for (let src = 0; src < pdf.numPages; src++) {
      const page = await pdf.getPage(src + 1)
      const view = page.getViewport({ scale: 1 })
      const content = await page.getTextContent()
      const blocks: Block[] = []
      for (const item of content.items) {
        if (!('str' in item) || !item.str.trim()) continue
        const [a, b, c, d, x, y] = Util.transform(view.transform, item.transform)
        const size = Math.hypot(c, d),
          theta = Math.atan2(b, a)
        if (!size || !item.width) continue
        const style = content.styles[item.fontName]
        const ascent = (style?.ascent || 0.82) * size
        const line = item.str.trimEnd()
        const w = item.width * view.scale
        const font =
          style?.fontFamily === 'serif'
            ? 'Times New Roman'
            : style?.fontFamily === 'monospace'
              ? 'Courier New'
              : 'Arial'
        blocks.push({
          ...fresh(x + Math.sin(theta) * ascent, y - Math.cos(theta) * ascent),
          font,
          size,
          w,
          h: size,
          angle: (theta * 180) / Math.PI,
          text: line,
          lines: [line],
          native: true,
          changed: false,
        })
      }
      pages.push({
        uid: uid(),
        src,
        w: view.width,
        h: view.height,
        blocks,
        hidden: [],
        order: blocks.map((b) => b.id),
      })
    }
    const restricted = (await pdf.getPermissions()) !== null
    documents.set(key, pdf)
    return {
      key,
      file,
      name: file.name,
      bytes: file.size,
      signed,
      locked: locked || restricted,
      protected: locked || restricted,
      pages,
      fingerprint,
      fonts: [],
    }
  } catch (error) {
    await task.destroy()
    throw error
  }
}
export function release(doc: WebDoc) {
  const pdf = documents.get(doc.key)
  documents.delete(doc.key)
  void pdf?.loadingTask.destroy()
}
export async function browserRequest(path: string, payload: object, signal?: AbortSignal): Promise<Response> {
  if (path === 'stamps/clean' && payload instanceof FormData) {
    const photo = payload.get('photo')
    if (!(photo instanceof File)) throw Error('Elige una foto del sello.')
    const { cleanPhoto } = await import('./browserStamps')
    return new Response(await cleanPhoto(photo))
  }
  const req = payload as { key: string; page: { src: number }; scale: number; text: string }
  if (path === 'translate') {
    const parts = []
    for (let text = req.text.trim(); text; ) {
      let end = Math.min(text.length, 1000)
      if (end < text.length) end = text.lastIndexOf(' ', end) > 0 ? text.lastIndexOf(' ', end) : end
      const query = new URLSearchParams({ client: 'gtx', sl: 'en', tl: 'es', dt: 't', q: text.slice(0, end) })
      const response = await fetch('https://translate.googleapis.com/translate_a/single?' + query, {
        signal,
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
      })
      if (!response.ok) throw Error('Traducción en línea no disponible.')
      parts.push((await response.json())[0].map((r: string[]) => r[0]).join(''))
      text = text.slice(end).trimStart()
    }
    return Response.json({ text: parts.join(' ') })
  }
  const pdf = documents.get(req.key)
  if (path !== 'render' || !pdf) throw Error('Documento cerrado.')
  const page = await pdf.getPage(req.page.src + 1)
  signal?.throwIfAborted()
  const base = page.getViewport({ scale: 1 })
  const viewport = page.getViewport({
    scale: Math.min(
      req.scale,
      6400 / Math.max(base.width, base.height),
      Math.sqrt(16000000 / (base.width * base.height)),
    ),
  })
  const canvas = document.createElement('canvas')
  canvas.width = Math.ceil(viewport.width)
  canvas.height = Math.ceil(viewport.height)
  const task = page.render({ canvas, viewport })
  const cancel = () => task.cancel()
  signal?.addEventListener('abort', cancel)
  try {
    await task.promise
    return new Response(
      await new Promise<Blob>((resolve, reject) =>
        canvas.toBlob((blob) => (blob ? resolve(blob) : reject(Error('Error de imagen')))),
      ),
    )
  } finally {
    signal?.removeEventListener('abort', cancel)
    canvas.width = canvas.height = 0
  }
}
export type Changes = {
  reverse: boolean
  number: boolean
  header: string
  watermark: string
  rotation: number
  range: string
  append?: File
}
export async function exportPages(doc: WebDoc, changes: Changes) {
  if (doc.locked || doc.signed) throw Error('Documento de solo lectura.')
  const { PDFDocument, degrees, rgb, StandardFonts } = await import('pdf-lib')
  const output = await PDFDocument.create()
  const input = await PDFDocument.load(await doc.file.arrayBuffer())
  const indexes: number[] = []
  if (!changes.range.trim()) indexes.push(...input.getPageIndices())
  else
    for (const part of changes.range.split(',')) {
      const match = part.trim().match(/^(\d+)(?:\s*-\s*(\d+))?$/)
      const first = Number(match?.[1]),
        last = Number(match?.[2] || first)
      if (!first || last < first || last > input.getPageCount())
        throw Error('Revisa el intervalo de páginas.')
      for (let i = first; i <= last; i++) indexes.push(i - 1)
    }
  const pages = await output.copyPages(input, indexes)
  if (changes.append) {
    const extra = await changes.append.arrayBuffer()
    if (/\/ByteRange\s*\[|\/DocMDP\b/.test(new TextDecoder('latin1').decode(extra)))
      throw Error('No se puede combinar un PDF firmado.')
    const other = await PDFDocument.load(extra)
    pages.push(...(await output.copyPages(other, other.getPageIndices())))
  }
  if (changes.reverse) pages.reverse()
  const font = await output.embedFont(StandardFonts.Helvetica)
  pages.forEach((page, i) => {
    output.addPage(page)
    const { width, height } = page.getSize()
    page.setRotation(degrees((page.getRotation().angle + changes.rotation) % 360))
    if (changes.number) page.drawText(String(i + 1), { x: width / 2 - 4, y: 16, font, size: 11 })
    if (changes.header)
      page.drawText(changes.header, { x: 24, y: height - 24, font, size: 11, maxWidth: width - 48 })
    if (changes.watermark) {
      const size = Math.min(54, (width * 0.68) / font.widthOfTextAtSize(changes.watermark, 1))
      const length = font.widthOfTextAtSize(changes.watermark, size)
      page.drawText(changes.watermark, {
        font,
        size,
        x: width / 2 - length * 0.433,
        y: height / 2 - length * 0.25,
        rotate: degrees(30),
        color: rgb(0.22, 0.32, 0.52),
        opacity: 0.23,
      })
    }
  })
  save(
    new Blob([new Uint8Array(await output.save())], { type: 'application/pdf' }),
    doc.name.replace(/\.pdf$/i, '') + ' - copia.pdf',
  )
}
