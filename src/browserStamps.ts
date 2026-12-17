import { clamp, save } from './model'
import type { WebDoc } from './browserPdf'

function canvas(w: number, h: number) {
  const el = document.createElement('canvas')
  el.width = w
  el.height = h
  return el.getContext('2d', { willReadFrequently: true })!
}

// Estimate the local paper color from the brightest nearby samples in each channel.
function paper(ctx: CanvasRenderingContext2D) {
  const { width: w, height: h } = ctx.canvas
  const cols = Math.min(w, 96),
    rows = Math.min(h, 96)
  const sample = canvas(cols, rows)
  sample.fillStyle = 'white'
  sample.fillRect(0, 0, cols, rows)
  sample.drawImage(ctx.canvas, 0, 0, cols, rows)
  const pixels = sample.getImageData(0, 0, cols, rows)
  const source = pixels.data.slice()
  for (let y = 0; y < rows; y++)
    for (let x = 0; x < cols; x++) {
      const i = (y * cols + x) * 4
      for (let c = 0; c < 3; c++) {
        let light = 185
        for (let j = Math.max(0, y - 3); j <= Math.min(rows - 1, y + 3); j++)
          for (let k = Math.max(0, x - 3); k <= Math.min(cols - 1, x + 3); k++)
            light = Math.max(light, source[(j * cols + k) * 4 + c])
        pixels.data[i + c] = light
      }
    }
  sample.putImageData(pixels, 0, 0)
  const background = canvas(w, h)
  background.drawImage(sample.canvas, 0, 0, w, h)
  return background.getImageData(0, 0, w, h).data
}

// Ignore isolated camera noise when calculating the crop.
function inkBounds({ width: w, height: h, data }: ImageData) {
  const seen = new Uint8Array(w * h),
    queue = new Int32Array(w * h)
  let left = w,
    top = h,
    right = -1,
    bottom = -1
  for (let n = 0; n < seen.length; n++) {
    if (seen[n] || data[n * 4 + 3] <= 20) continue
    let size = 1,
      x0 = w,
      x1 = 0,
      y0 = h,
      y1 = 0
    queue[0] = n
    seen[n] = 1
    for (let i = 0; i < size; i++) {
      const x = queue[i] % w,
        y = Math.floor(queue[i] / w)
      x0 = Math.min(x0, x)
      x1 = Math.max(x1, x)
      y0 = Math.min(y0, y)
      y1 = Math.max(y1, y)
      for (let row = Math.max(0, y - 1); row <= Math.min(y + 1, h - 1); row++)
        for (let col = Math.max(0, x - 1); col <= Math.min(x + 1, w - 1); col++) {
          const next = row * w + col
          if (!seen[next] && data[next * 4 + 3] > 20) {
            seen[next] = 1
            queue[size++] = next
          }
        }
    }
    if (size < Math.max(3, Math.floor((w * h) / 150000))) continue
    left = Math.min(left, x0)
    right = Math.max(right, x1)
    top = Math.min(top, y0)
    bottom = Math.max(bottom, y1)
  }
  if (right < 0) throw Error('No se detectó tinta. Prueba con una foto más nítida sobre papel blanco.')
  const x = Math.max(0, left - 2),
    y = Math.max(0, top - 2)
  return { x, y, width: Math.min(w, right + 3) - x, height: Math.min(h, bottom + 3) - y }
}

export async function cleanPhoto(photo: File) {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(photo.type))
    throw Error('Usa una foto JPG, PNG o WebP.')
  if (photo.size > 20 * 1024 ** 2) throw Error('Elige una imagen de hasta 20 MB.')
  const image = await createImageBitmap(photo).catch(() => {
    throw Error('No se pudo abrir la foto del sello.')
  })
  const factor = Math.min(1, 1600 / Math.max(image.width, image.height))
  const w = Math.max(1, Math.round(image.width * factor)),
    h = Math.max(1, Math.round(image.height * factor))
  const ctx = canvas(w, h)
  try {
    if (image.width * image.height > 36000000) throw Error('La foto supera los 36 megapíxeles.')
    ctx.drawImage(image, 0, 0, w, h)
  } finally {
    image.close()
  }
  const pixels = ctx.getImageData(0, 0, w, h),
    data = pixels.data
  const bg = paper(ctx)
  for (let i = 0; i < data.length; i += 4) {
    const ink = 1 - Math.min(data[i] / bg[i], data[i + 1] / bg[i + 1], data[i + 2] / bg[i + 2])
    const alpha = clamp((ink - 0.085) / 0.75, 0, 1)
    // Unmix white from antialiased edges before exporting the transparent PNG.
    for (let c = 0; c < 3; c++)
      data[i + c] = 255 * (1 - (1 - data[i + c] / bg[i + c]) / Math.max(0.001, alpha))
    data[i + 3] *= alpha
  }
  const crop = inkBounds(pixels)
  const output = canvas(crop.width, crop.height)
  output.putImageData(pixels, -crop.x, -crop.y)
  return new Promise<Blob>((resolve, reject) =>
    output.canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(Error('No se pudo generar el PNG.'))),
      'image/png',
    ),
  )
}

export function stampPages(range: string, count: number) {
  const result = new Set<number>()
  if (!range.trim()) return Array.from({ length: count }, (_, i) => i)
  for (const token of range.split(',')) {
    const match = token.trim().match(/^(\d+)(?:\s*-\s*(\d+))?$/)
    const start = Number(match?.[1]),
      end = Number(match?.[2] || start)
    if (!start || end < start || end > count)
      throw Error('Indica páginas del 1 al ' + count + ', por ejemplo 1-3, 5.')
    for (let i = start; i <= end; i++) result.add(i - 1)
  }
  return [...result]
}

export async function stampPdf(
  doc: WebDoc,
  png: Blob,
  range: string,
  width: number,
  opacity: number,
  anchor: number,
  offset: number[],
) {
  if (doc.signed || doc.locked) throw Error('Documento de solo lectura.')
  const indexes = stampPages(range, doc.pages.length)
  const { PDFDocument, degrees } = await import('pdf-lib')
  const pdf = await PDFDocument.load(await doc.file.arrayBuffer(), { updateMetadata: false })
  const image = await pdf.embedPng(await png.arrayBuffer())
  for (const index of indexes) {
    const page = pdf.getPage(index)
    const box = page.getCropBox()
    const angle = ((page.getRotation().angle % 360) + 360) % 360
    const w = angle % 180 ? box.height : box.width,
      h = angle % 180 ? box.width : box.height
    const factor = Math.min((w * width) / 100 / image.width, (h * 0.9) / image.height)
    const sw = image.width * factor,
      sh = image.height * factor
    const mm = ((72 / 25.4) * w) / doc.pages[index].w
    const x = [w * 0.05, (w - sw) / 2, w * 0.95 - sw][anchor % 3] + offset[0] * mm
    const y = [h * 0.05, (h - sh) / 2, h * 0.95 - sh][Math.floor(anchor / 3)] + offset[1] * mm
    if (!Number.isFinite(x + y) || x < 0 || y < 0 || x + sw > w || y + sh > h)
      throw Error('El sello sale de la página ' + (index + 1) + '. Ajusta el desplazamiento o el tamaño.')
    // Map the image's lower left corner from visible coordinates into PDF user space.
    const [px, py] =
      angle === 90
        ? [y + sh, x]
        : angle === 180
          ? [w - x, y + sh]
          : angle === 270
            ? [h - y - sh, w - x]
            : [x, h - y - sh]
    page.drawImage(image, {
      x: box.x + px,
      y: box.y + py,
      width: sw,
      height: sh,
      opacity,
      rotate: degrees(angle),
    })
  }
  const bytes = await pdf.save({ updateFieldAppearances: false })
  save(
    new Blob([new Uint8Array(bytes)], { type: 'application/pdf' }),
    doc.name.replace(/\.pdf$/i, '') + ' - sellado.pdf',
  )
}
