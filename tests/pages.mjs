import { chromium } from 'playwright'
import { PDFDocument } from 'pdf-lib'
import { readFile } from 'node:fs/promises'
import assert from 'node:assert/strict'
const url = process.env.PLIEGO_URL || 'http://127.0.0.1:5291/editor-pdf/'
const browser = await chromium.launch({ channel: 'chrome', headless: true })
const page = await browser.newPage({ viewport: { width: 1400, height: 920 } })
page.setDefaultTimeout(16000)
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
page.on('request', (r) => {
  if (r.method() !== 'GET' || r.url().includes('/api/')) errors.push(r.url())
})
page.on('response', (r) => {
  if (r.status() >= 400) errors.push(r.status() + ' ' + r.url())
})
const click = (name) => page.getByRole('button', { name, exact: true }).click()
try {
  await page.goto(url, { timeout: 45000 })
  await click('Probar con un ejemplo')
  await page.locator('.reading .raster img').first().waitFor()
  await page.locator('.readText').first().dblclick()
  await click('+ Anotar')
  await page.getByLabel('Texto de la nota').fill('Prueba local')
  await click('Guardar nota')
  await page.locator('.noteMark').waitFor()
  await page.getByTitle('Cerrar notas').click()
  await click('Editar copia')
  await page.getByLabel('Páginas del documento').fill('2,1')
  await page.getByLabel('Marca de agua').fill('Ejemplo')
  await page.getByLabel('Numerar páginas').check()
  const result = page.waitForEvent('download')
  await click('Descargar copia')
  const downloaded = await PDFDocument.load(await readFile(await (await result).path()))
  assert.equal(downloaded.getPageCount(), 2)
  await page.locator('header input[type=file]').setInputFiles('assets/demo.pdf')
  await page.getByText('demo.pdf', { exact: true }).first().waitFor()
  await page.locator('.tabBody:not([hidden]) .noteMark').waitFor()
  await page.setViewportSize({ width: 390, height: 800 })
  await page.locator('.tabBody:not([hidden]) .reading .raster img').first().waitFor()
  await page.screenshot({ path: 'tmp/pages-mobile.png' })
  assert.deepEqual(errors, [])
  console.log('Lectura, notas, copia PDF y pestañas OK', url)
} catch (e) {
  console.log(errors, (await page.locator('body').innerText()).slice(-500))
  throw e
} finally {
  await browser.close()
}
