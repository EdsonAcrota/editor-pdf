import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdir } from 'node:fs/promises'
const url = process.env.PLIEGO_URL || 'http://127.0.0.1:5281/'
const dir = 'tmp/qa-lectura/'
await mkdir(dir, { recursive: true })
const py = (code) => execFileSync('.venv/Scripts/python.exe', ['-c', code])
py(`
import pymupdf as f
d=f.open()
p=d.new_page(width=842,height=595)
p.insert_text((20,100),'House and water',fontsize=20)
p.insert_text((500,100),'Derecha')
p.draw_rect((20,130,190,155))
p.draw_rect((230,130,244,144))
p.draw_line((300,150),(410,150))
d.save('tmp/qa-lectura/Plano.pdf')
`)
const browser = await chromium.launch({ channel: 'chrome', headless: true })
const page = await browser.newPage({ viewport: { width: 1440, height: 920 } })
page.setDefaultTimeout(9000)
const failures = []
page.on('pageerror', (e) => failures.push(e.message))
const app = page.locator('.tabBody:not([hidden])')
const title = (name) => app.getByTitle(name, { exact: true })
const btn = (name) => app.getByRole('button', { name, exact: true })
const click = (name) => btn(name).click()
const snap = (name) => page.screenshot({ path: dir + name + '.png' })
const upload = async (files) => {
  await app.locator('input[multiple]').setInputFiles(files)
  await app.locator('.reading .raster img').first().waitFor()
}
try {
  await page.goto(url)
  await page.locator('.paper .raster img').first().waitFor()
  await upload(['assets/demo.pdf', dir + 'Plano.pdf'])
  assert.equal(await page.locator('.docTabs>div').count(), 2)
  await snap('lectura')
  await app.locator('.reading').evaluate((el) => (el.scrollTop = el.scrollHeight))
  await page.waitForFunction(
    () => document.querySelector('.tabBody:not([hidden]) .pager input')?.value === '3',
  )
  await title('Desfijar páginas').click()
  await title('Página 1').click()
  await title('Mostrar páginas').click()
  await title('Fijar páginas').click()
  await app.locator('.reading .raster img').first().waitFor()
  await page.locator('.docTabs').getByText('Plano.pdf').click()
  const line = app.locator('.readText').filter({ hasText: 'House and water' }).first()
  await line.dblclick({ position: { x: 8, y: 12 } })
  await app.locator('.gloss strong').filter({ hasText: 'casa' }).waitFor()
  assert.equal(await app.locator('.gloss a[href*="google"]').count(), 0)
  await snap('traducir')
  await page.evaluate(() => {
    Object.defineProperty(window, 'Translator', {
      configurable: true,
      value: {
        create: async ({ sourceLanguage, targetLanguage }) => ({
          translate: async (text) => [sourceLanguage, targetLanguage, text.trim()].join('-'),
          destroy() {},
        }),
      },
    })
    window.speechSynthesis.speak = (utterance) => {
      window.testVoice = utterance.lang
    }
  })
  await line.click({ clickCount: 3, position: { x: 8, y: 12 } })
  await app.getByText('en-es-House and water', { exact: true }).waitFor()
  await title('Escuchar en español').click()
  assert.equal(await page.evaluate(() => window.testVoice), 'es-ES')
  await title('Escuchar en inglés').click()
  assert.equal(await page.evaluate(() => window.testVoice), 'en-US')
  await page.locator('.docTabs').getByText('demo.pdf').click()
  page.once('dialog', (d) => d.accept('Revisar portada'))
  await click('+ Anotar')
  await app.getByText('Revisar portada', { exact: false }).first().waitFor()
  await page.reload()
  await page.locator('.paper .raster img').first().waitFor()
  await upload(['assets/demo.pdf', dir + 'Plano.pdf'])
  await click('Notas · 1')
  await app.getByText('Revisar portada', { exact: false }).first().waitFor()
  const download = page.waitForEvent('download')
  await click('Exportar JSON')
  await (await download).saveAs(dir + 'notas.json')
  page.once('dialog', (d) => d.accept())
  await title('Eliminar nota').click()
  await btn('Notas · 0').waitFor()
  await app.locator('.noteList input').setInputFiles(dir + 'notas.json')
  await btn('Notas · 1').waitFor()
  await page.locator('.docTabs').getByText('Plano.pdf').click()
  await click('Medir')
  const frame = app.locator('.reading .sheetFrame').first()
  const mark = async (x, y) => frame.click({ position: { x, y } })
  await mark(80, 150)
  await mark(180, 150)
  await app.getByLabel('Distancia real').fill('5')
  await click('Fijar escala')
  await mark(80, 160)
  await mark(280, 160)
  await app.getByText('10 m', { exact: true }).waitFor()
  const handle = app.locator('.measureHandle')
  const bounds = await handle.boundingBox()
  await page.mouse.move(bounds.x + 15, bounds.y + 12)
  await page.mouse.down()
  await page.mouse.move(bounds.x - 110, bounds.y + 150, { steps: 6 })
  await page.mouse.up()
  assert.ok((await handle.boundingBox()).x < bounds.x - 100)
  await title('Minimizar').click()
  await title('Expandir').click()
  await snap('medir')
  await title('Cerrar medición').click()
  await app.locator('.drawerToggle').click()
  await snap('panel')
  await title('Estructura, tablas y formularios').click()
  await click('Formularios')
  await click('Detectar campos de esta página')
  await app.getByLabel('Nombre de campo').first().waitFor()
  assert.equal(await app.getByLabel('Nombre de campo').count(), 3)
  await snap('campos')
  await click('Aplicar cambios')
  await title('Deshacer (Ctrl+Z)').click()
  await click('Dividir hojas')
  await click('Aplicar al PDF')
  await page.waitForFunction(() => document.querySelectorAll('.tabBody:not([hidden]) .pageItem').length === 2)
  if (await app.locator('.drawerToggle').isVisible()) await app.locator('.drawerToggle').click()
  await click('Recortar')
  await app.locator('.cropFrame img').waitFor()
  await snap('recortar')
  await click('Aplicar al PDF')
  await app.locator('.cropFrame').waitFor({ state: 'hidden' })
  if (await app.locator('.drawerToggle').isVisible()) await app.locator('.drawerToggle').click()
  await click('Tamaño de página')
  await app.getByLabel('Papel de destino').selectOption('A3')
  await click('Aplicar al PDF')
  await app.getByLabel('Papel de destino').waitFor({ state: 'hidden' })
  assert.deepEqual(failures, [])
  console.log('Lectura, selección, notas, pestañas, medición, formularios, división, recorte y formato OK')
} catch (e) {
  await snap('error')
  console.log(failures)
  throw e
} finally {
  await browser.close()
}
