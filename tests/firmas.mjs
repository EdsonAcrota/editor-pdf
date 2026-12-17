import { chromium } from 'playwright'
import { readFile } from 'node:fs/promises'
import assert from 'node:assert/strict'
import { basename } from 'node:path'
const path = process.argv[2] || 'tmp/Firmado.pdf'
const browser = await chromium.launch({ channel: 'chrome', headless: true })
const page = await browser.newPage({ viewport: { width: 1440, height: 920 } })
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
page.setDefaultTimeout(10000)
const app = page.locator('.tabBody:not([hidden])')
const title = (name) => app.getByTitle(name, { exact: true })
try {
  await page.goto(process.env.PLIEGO_URL || 'http://127.0.0.1:5186/')
  await page.locator('input[multiple]').setInputFiles(path)
  await app.locator('.signedLabel').waitFor()
  await app.locator('.reading .raster img').first().waitFor()
  assert.equal(await app.locator('.pageMore').count(), 0)
  await page.keyboard.press('t')
  await app.locator('.reading').waitFor()
  await title('Editar una copia').click()
  await app.getByRole('button', { name: 'Cancelar' }).click()
  assert.equal(await page.locator('.docTabs>div').count(), 1)
  await title('Editar una copia').click()
  await app.getByRole('button', { name: 'Crear copia sin firma' }).click()
  await app.locator('.surface:not(.reading) .paper').first().waitFor()
  assert.equal(await page.locator('.docTabs>div').count(), 2)
  assert.equal(await app.locator('.signedLabel').count(), 0)
  await app.getByRole('button', { name: 'Añadir página' }).click()
  assert.equal(await app.locator('.pageItem').count(), 2)
  await page.locator('.docTabs').getByTitle(basename(path), { exact: true }).click()
  assert.equal(await app.locator('.pageItem').count(), 1)
  const download = page.waitForEvent('download')
  await title('Descargar original').click()
  const original = await download
  assert.ok((await readFile(await original.path())).equals(await readFile(path)))
  assert.deepEqual(errors, [])
  console.log('Original idéntico, edición separada en dos pestañas OK')
} catch (e) {
  console.log(errors, (await app.innerText()).slice(-500))
  throw e
} finally {
  await browser.close()
}
