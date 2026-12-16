// Ejecutar con Pliego en el puerto 5193 o con PLIEGO_URL.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdir } from 'node:fs/promises'
import { resolve } from 'node:path'
import { chromium } from 'playwright'

const url = process.env.PLIEGO_URL || 'http://127.0.0.1:5193/'
const out = 'tmp/qa-sellos/'
await mkdir(out, { recursive: true })
const python = (code) =>
  execFileSync(resolve('.venv/Scripts/python.exe'), ['-X', 'utf8', '-c', code], { cwd: out })
python(`
import pymupdf as f
doc = f.open()
p = doc.new_page(width=420, height=200)
p.draw_rect(p.rect, color=None, fill=(.96,.96,.94))
blue = (.03,.21,.6)
p.draw_rect((65,50,355,150), color=blue, width=5)
p.draw_rect((71,56,349,144), color=blue, width=1)
p.insert_text((93,118), "REVISADO", fontname="hebo", fontsize=44, color=blue)
p.get_pixmap(matrix=f.Matrix(2,2)).save("Ejemplo.jpg")
`)
const browser = await chromium.launch({ channel: 'chrome', headless: true })
const page = await browser.newPage({ viewport: { width: 1440, height: 960 } })
page.setDefaultTimeout(15000)
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
const dialog = page.getByRole('dialog', { name: 'Herramientas PDF' })
const open = (name) => page.getByRole('toolbar').getByRole('button', { name, exact: true }).click()
const title = (name) => page.getByTitle(name, { exact: true }).click()
const range = dialog.getByPlaceholder('Todas las páginas')
const library = dialog.getByLabel('Sellos guardados')
async function apply() {
  await dialog.getByRole('button', { name: 'Aplicar al PDF' }).click()
  await dialog.waitFor({ state: 'hidden' })
}
async function download(button, name) {
  const pending = page.waitForEvent('download')
  await title(button)
  await (await pending).saveAs(out + name)
}

try {
  await page.goto(url)
  await page.locator('.paper .raster img').waitFor()
  await open('Sellos')
  await dialog.getByLabel('Foto del sello').setInputFiles(out + 'Ejemplo.jpg')
  await library.waitFor()
  await page.reload()
  await page.locator('.paper .raster img').waitFor()
  await open('Invertir orden')
  await title('Deshacer (Ctrl+Z)')
  await title('Rehacer (Ctrl+Y)')
  await open('Encabezado')
  await dialog.getByLabel('Texto del encabezado').fill('Archivo · {página} de {total}')
  await dialog.getByLabel('Posición').selectOption('right')
  await apply()
  await open('Sellos')
  assert.equal(await range.inputValue(), '3')
  await range.fill('1,3')
  await library.waitFor()
  page.once('dialog', (d) => d.accept('Revisado'))
  await title('Renombrar sello')
  await library.locator('option', { hasText: 'Revisado' }).waitFor({ state: 'attached' })
  await download('Descargar PNG', 'sello.png')
  await dialog.locator('.stampPreview .raster img').waitFor()
  await page.mouse.move(0, 0)
  await dialog.screenshot({ path: out + 'administrador.png' })
  await page.setViewportSize({ width: 390, height: 844 })
  assert.ok(await dialog.evaluate((el) => el.scrollWidth === el.clientWidth))
  await page.setViewportSize({ width: 1440, height: 960 })
  await apply()
  await open('Marca de agua')
  await dialog.getByRole('button', { name: 'Sello', exact: true }).click()
  assert.equal(await library.locator('option:checked').innerText(), 'Revisado')
  await range.fill('2')
  await apply()
  await download('Exportar PDF (Ctrl+S)', 'resultado.pdf')
  python(`
from PIL import Image
import pymupdf as f
with Image.open('sello.png') as im:
    assert im.mode == 'RGBA' and im.getextrema()[3] == (0,255)
with f.open('resultado.pdf') as doc:
    assert len(doc) == 3
    assert 'Materiales y acabados' in doc[0].get_text()
    assert 'Casa del Valle' in doc[2].get_text()
    for n, p in enumerate(doc, 1):
        assert f'Archivo · {n} de 3' in p.get_text()
        stamps = [a for a in p.get_image_info() if (a['width'],a['height']) == im.size]
        assert len(stamps) == 1
        width = f.Rect(stamps[0]['bbox']).width / p.rect.width
        assert abs(width - (.6 if n == 2 else .25)) < .001
`)
  await open('Sellos')
  page.once('dialog', (d) => d.accept())
  await title('Eliminar sello')
  await library.waitFor({ state: 'hidden' })
  assert.ok(await dialog.getByRole('button', { name: 'Aplicar al PDF' }).isDisabled())
  assert.deepEqual(errors, [])
  console.log('Orden, historial, encabezados, sellos, PNG y marca de agua verificados en Chrome.')
} finally {
  await browser.close()
}
