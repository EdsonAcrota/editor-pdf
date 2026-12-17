import { chromium } from 'playwright'
import { spawn } from 'node:child_process'
import { mkdtemp } from 'node:fs/promises'
import { createInterface } from 'node:readline'
import assert from 'node:assert/strict'
const dir = await mkdtemp('tmp/desktop-')
const browser = await chromium.launch({ channel: 'msedge', headless: true })
const server = spawn(
  '.venv/Scripts/python.exe',
  [
    '-u',
    '-c',
    [
      'import app,sys',
      'from waitress import create_server',
      'app.desktop=app.Desktop(sys.argv[1],["assets/demo.pdf"])',
      'server=create_server(app.app, host="127.0.0.1", port=0)',
      'print("http://127.0.0.1:"+str(server.effective_port)+"/#desktop="+app.desktop.token,flush=True)',
      'server.run()',
    ].join('\n'),
    dir,
  ],
  { stdio: ['ignore', 'pipe', 'inherit'] },
)
const errors = []
let page
const button = (name) => page.getByRole('button', { name, exact: true }).first()
const click = (name) => button(name).click()
const open = async (url) => {
  page = await browser.newPage({ viewport: { width: 1460, height: 925 } })
  page.setDefaultTimeout(14000)
  page.on('pageerror', (err) => errors.push(err.message))
  await page.goto(url)
  await page.locator('.reading .raster img').first().waitFor()
}
try {
  let url
  for await (const line of createInterface({ input: server.stdout })) {
    if (line.startsWith('http://')) {
      url = line
      break
    }
  }
  assert.ok(url)
  await open(url)
  await page.getByTitle('Página 2', { exact: true }).click()
  await page.waitForFunction(() => document.querySelector('.pager input').value === '2')
  await click('+ Anotar')
  await page.getByLabel('Texto de la nota').fill('Recordar capítulo')
  await click('Guardar nota')
  await page.getByText('Recordar capítulo').waitFor()
  await page.getByTitle('Cerrar notas').click()
  await page.getByTitle('Herramientas PDF').first().click()
  await click('Editar texto')
  await click('Añadir página')
  await page.getByText('Borrador local guardado').waitFor()
  await page.context().close()
  await open(url)
  await page.waitForFunction(() => document.querySelector('.pager input').value === '2')
  await click('Notas · 1')
  await page.getByText('Recordar capítulo').waitFor()
  await click('Inicio')
  await page.getByText('Recuperar cambios').waitFor()
  await page.screenshot({ path: 'tmp/home400.png' })
  await page.locator('.homeRow button').first().click()
  await page.locator('.tabBody:not([hidden]) .surface:not(.reading)').waitFor()
  assert.equal(await page.locator('.tabBody:not([hidden]) .pageItem').count(), 4)
  assert.deepEqual(errors, [])
  console.log('Archivo de inicio, historial, posición, nota y recuperación de cuatro páginas OK')
} catch (e) {
  if (page && !page.isClosed()) {
    console.log(errors, (await page.locator('body').innerText()).slice(-480))
    await page.screenshot({ path: 'tmp/desktop-error.png' })
  }
  throw e
} finally {
  server.kill()
  await browser.close()
}
