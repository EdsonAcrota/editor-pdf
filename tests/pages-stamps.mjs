import { chromium } from 'playwright'
import { PDFDocument, degrees, rgb } from 'pdf-lib'
import { readFile, mkdir } from 'node:fs/promises'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
const url = process.env.PLIEGO_URL || 'http://127.0.0.1:5291/editor-pdf/'
await mkdir('tmp', { recursive: true })
const browser = await chromium.launch({ channel: 'chrome', headless: true })
const page = await browser.newPage({ viewport: { width: 1320, height: 940 } })
page.setDefaultTimeout(15000)
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
page.on('request', (r) => {
  if (r.method() !== 'GET' || r.url().includes('/api/')) errors.push(r.url())
})
const click = (name) => page.getByRole('button', { name, exact: true }).click()
const pdf = await PDFDocument.create()
for (const rotation of [0, 90, 180, 270, 0]) {
  const p = pdf.addPage([450, 610])
  p.setCropBox(15, 15, 420, 580)
  p.setRotation(degrees(rotation))
  p.drawRectangle({ x: 0, y: 0, width: 450, height: 610, color: rgb(0.8, 0.9, 0.8) })
}
const file = { name: 'planos.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await pdf.save()) }
async function open() {
  await page.goto(url, { timeout: 45000 })
  await page.locator('header input[type=file]').setInputFiles(file)
  await click('Sellos')
  await page.getByLabel('Foto del sello').waitFor({ state: 'attached' })
}
async function photo(blank) {
  const jpg = await page.evaluate((blank) => {
    const c = document.createElement('canvas')
    c.width = 640
    c.height = 420
    const ctx = c.getContext('2d')
    const gradient = ctx.createLinearGradient(0, 0, 640, 420)
    gradient.addColorStop(0, '#ddd')
    gradient.addColorStop(1, 'white')
    ctx.fillStyle = gradient
    ctx.fillRect(0, 0, 640, 420)
    if (!blank) {
      ctx.strokeStyle = '#1942bb'
      ctx.lineWidth = 9
      ctx.strokeRect(165, 142, 310, 136)
      ctx.font = 'bold 52px Arial'
      ctx.fillStyle = '#1942bb'
      ctx.fillText('PRUEBA', 209, 230)
    }
    return c.toDataURL('image/jpeg', 0.95).split(',')[1]
  }, blank)
  await page
    .getByLabel('Foto del sello')
    .setInputFiles({ name: 'Prueba.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(jpg, 'base64') })
}
try {
  await open()
  await photo(true)
  await page.getByText(/No se detectó tinta/).waitFor()
  await photo(false)
  const img = page.getByAltText('Sello sin fondo')
  await img.waitFor()
  const pixels = await img.evaluate(async (img) => {
    await img.decode()
    const canvas = document.createElement('canvas')
    const w = (canvas.width = img.naturalWidth),
      h = (canvas.height = img.naturalHeight)
    const ctx = canvas.getContext('2d')
    ctx.drawImage(img, 0, 0)
    const data = ctx.getImageData(0, 0, w, h).data
    let clear = 0,
      blue = 0
    for (let i = 0; i < data.length; i += 4) {
      if (!data[i + 3]) clear++
      if (data[i + 3] > 180 && data[i + 2] > data[i] + 60) blue++
    }
    return { w, h, clear, blue }
  })
  console.log(pixels)
  assert.ok(pixels.w < 360 && pixels.w > 300 && pixels.h < 180 && pixels.clear > 15000 && pixels.blue > 3000)
  await page.locator('.webStamps').screenshot({ path: 'tmp/stamps-web.png' })
  const png = page.waitForEvent('download')
  await page.getByTitle('Descargar PNG').click()
  assert.equal((await png).suggestedFilename(), 'Prueba.png')
  await page.getByLabel('Páginas a sellar').fill('1-4')
  await page.getByTitle('← 1 mm').click()
  const result = page.waitForEvent('download')
  await click('Descargar PDF sellado')
  await (await result).saveAs('tmp/web-stamped.pdf')
  const copy = await PDFDocument.load(await readFile('tmp/web-stamped.pdf'))
  assert.equal(copy.getPageCount(), 5)
  execFileSync(process.platform === 'win32' ? '.venv/Scripts/python.exe' : 'python3', [
    '-c',
    `
import pymupdf as fitz
import numpy as np
with fitz.open('tmp/web-stamped.pdf') as pdf:
    for i,page in enumerate(pdf):
        pix=page.get_pixmap()
        pixels=np.frombuffer(pix.samples,np.uint8).reshape(pix.height,pix.width,3).astype(int)
        y,x=np.where(pixels[:,:,2]-pixels[:,:,0]>60)
        if i==4:
            assert not len(x)
            continue
        assert abs(x.max()-(page.rect.width*.95-72/25.4))<4
        assert abs(y.max()-page.rect.height*.95)<4
        assert abs(x.max()-x.min()-page.rect.width*.25)<5
        assert (pixels[y.min():y.max(),x.min():x.max(),0]>240).mean()<.01
`,
  ])
  await page.setViewportSize({ width: 390, height: 820 })
  await open()
  await img.waitFor()
  await page.screenshot({ path: 'tmp/stamps-small.png' })
  page.once('dialog', (d) => d.accept('Nuevo'))
  await page.getByTitle('Renombrar sello').click()
  await page.getByText('Nuevo', { exact: true }).waitFor({ state: 'attached' })
  page.once('dialog', (d) => d.accept())
  await page.getByTitle('Eliminar sello').click()
  await img.waitFor({ state: 'detached' })
  assert.deepEqual(errors, [])
  console.log('Biblioteca, PNG y PDF OK', url)
} catch (e) {
  console.log(errors, (await page.locator('body').innerText()).slice(-500))
  throw e
} finally {
  await browser.close()
}
