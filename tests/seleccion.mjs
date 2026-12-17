import { chromium } from 'playwright'
import { spawn, execFileSync } from 'node:child_process'
import { createInterface } from 'node:readline'
import { mkdtemp, readFile } from 'node:fs/promises'
import assert from 'node:assert/strict'

const dir = await mkdtemp('tmp/selection-')
const file = process.argv[2] || dir + '/fragmentos.pdf'
const python = '.venv/Scripts/python.exe'
const [width, height, boxes] = JSON.parse(
  execFileSync(
    python,
    [
      '-c',
      `
import pymupdf as f,json,sys
if sys.argv[2]=='sample':
 d=f.open()
 p=d.new_page(width=590,height=770)
 x=100
 for part,font in [('carries signi','tiro'),('fi','hebo'),('cant amounts of nutrients,','tiro')]:
  p.insert_text((x,350),part,fontname=font,fontsize=17)
  x+=f.get_text_length(part,fontname=font,fontsize=17)
 d.save(sys.argv[1])
d=f.open(sys.argv[1])
p=d[0]
words=p.get_text("words",flags=f.TEXTFLAGS_WORDS & ~f.TEXT_PRESERVE_LIGATURES)
i=next(i for i,b in enumerate(words) if b[4]=='significant' and words[i+1][4]=='amounts')
print(json.dumps([p.rect.width,p.rect.height,[w[:4] for w in words[i-1:i+2]]]))
`,
      file,
      process.argv[2] ? 'real' : 'sample',
    ],
    { encoding: 'utf8' },
  ),
)
const server = spawn(
  python,
  [
    '-u',
    '-c',
    [
      'import app,sys',
      'from waitress import create_server',
      'app.desktop=app.Desktop(sys.argv[1],[sys.argv[2]])',
      'server=create_server(app.app, host="127.0.0.1", port=0)',
      'print("http://127.0.0.1:"+str(server.effective_port)+"/#desktop="+app.desktop.token,flush=True)',
      'server.run()',
    ].join('\n'),
    dir,
    file,
  ],
  { stdio: ['ignore', 'pipe', 'inherit'] },
)
const browser = await chromium.launch({ channel: 'msedge', headless: true })
const page = await browser.newPage({ viewport: { width: 1920, height: 920 } })
page.setDefaultTimeout(30000)
await page.route('**/api/translate', (r) => r.fulfill({ json: { text: 'Prueba local' } }))
try {
  for await (const line of createInterface({ input: server.stdout })) {
    if (line.startsWith('http://')) {
      await page.goto(line)
      break
    }
  }
  const sheet = page.locator('.reading .sheetFrame').first()
  await sheet.locator('.raster img').waitFor()
  assert.equal(await page.locator('.pages:visible').count(), 0)
  await page.keyboard.press('Control+f')
  await page.getByLabel('Buscar texto').fill('carries')
  await page.locator('.reading .readHit').waitFor()
  await page.keyboard.press('Escape')
  await page.getByTitle('Vista previa', { exact: true }).click()
  await page.getByText('Volver a lectura', { exact: true }).click()
  await sheet.locator('.raster img').waitFor()
  const heightBefore = (await page.locator('.reading').boundingBox()).height
  await page.keyboard.press('F9')
  await page.locator('.focusRead').waitFor()
  assert.ok((await page.locator('.reading').boundingBox()).height > heightBefore + 60)
  await page.keyboard.press('F9')
  await page.locator('.readingApp header').waitFor()
  console.log('Lectura compacta, búsqueda, vista previa y F9 OK')
  for (const zoom of [100, 130, 160]) {
    if (zoom !== 100) for (let j = 0; j < 3; j++) await page.locator('.readZoom [title=Acercar]').click()
    await page.locator('.reading').evaluate((el, y) => {
      const frame = el.firstElementChild
      el.scrollTop = frame.offsetTop + y * frame.offsetHeight - el.clientHeight / 2
    }, boxes[1][1] / height)
    const rect = await sheet.boundingBox()
    for (const [index, ratio, expected] of [
      [1, 0.1, 'significant'],
      [1, 0.52, 'significant'],
      [1, 0.91, 'significant'],
      [0, 0.5, 'carries'],
      [2, 0.5, 'amounts'],
    ]) {
      const box = boxes[index]
      await page.mouse.dblclick(
        rect.x + (rect.width * (box[0] + (box[2] - box[0]) * ratio)) / width,
        rect.y + (rect.height * (box[1] + box[3])) / 2 / height,
      )
      assert.equal(await page.evaluate(() => window.getSelection().toString().trim()), expected)
      assert.equal(await page.locator('.gloss span').innerText(), expected)
    }
    console.log(zoom + '% · significant x3, carries, amounts OK')
  }
  const rect = await sheet.boundingBox()
  const y = rect.y + (rect.height * (boxes[1][1] + boxes[1][3])) / 2 / height
  await page.evaluate(() => window.getSelection().removeAllRanges())
  await page.mouse.move(rect.x + (rect.width * (boxes[0][0] + 0.2)) / width, y)
  await page.mouse.down()
  await page.mouse.move(rect.x + (rect.width * (boxes[2][2] - 0.2)) / width, y, { steps: 18 })
  await page.mouse.up()
  assert.equal(await page.locator('.gloss span').innerText(), 'carries significant amounts')
  await page.getByTitle('Anotar', { exact: true }).click()
  assert.equal(await page.locator('.noteForm blockquote').innerText(), 'carries significant amounts')
  console.log('Frase y cita completas OK')
  // Only save into the disposable fixture, never into a supplied document.
  if (!process.argv[2]) {
    const note = 'Revisar la sección de resultados'
    await page.locator('.noteForm textarea').fill(note)
    const write = page.waitForResponse('**/api/desktop/notes')
    await page.getByText('Guardar nota', { exact: true }).click()
    await page.locator('.notesPanel').waitFor({ state: 'hidden' })
    assert.equal((await (await write).json()).warning, '')
    const md = await readFile(dir + '/fragmentos.notas.md', 'utf8')
    assert.ok(md.includes(note) && md.includes('carries significant amounts'))
    for (const shortcut of [false, true]) {
      const saved = page.waitForResponse('**/api/desktop/save')
      if (shortcut) await page.keyboard.press('Control+s')
      else await page.getByTitle('Guardar cambios y notas en el PDF (Ctrl+S)').click()
      const result = await (await saved).json()
      assert.equal(result.count, 1, JSON.stringify(result))
    }
    execFileSync(python, ['-c', `import sys,pymupdf as f
d=f.open(sys.argv[1])
p=d[0]
a,=list(p.annots())
assert a.type[1]=='Highlight' and a.info['content']==sys.argv[2]
p.get_pixmap().save(sys.argv[3])`, file, note, dir + '/vista.png'])
    console.log('PDF, Markdown y Ctrl+S OK', dir)
    await page.getByTitle('Anotar', { exact: true }).click()
    const second = page.locator('.noteForm textarea')
    assert.equal(await second.inputValue(), '')
    await second.fill('Segunda nota')
    const savedNote = page.waitForResponse('**/api/desktop/notes')
    await second.press('Control+Enter')
    assert.ok((await savedNote).ok())
    await page.locator('.notesPanel').waitFor({ state: 'hidden' })
    await page.getByTitle('Anotar', { exact: true }).click()
    await page.locator('.noteForm').getByText('Cancelar').click()
    assert.equal(await page.locator('.notesPanel').count(), 0)
    await page.getByTitle('Notas', { exact: true }).click()
    assert.equal(await page.locator('.noteCards article').count(), 2)
    console.log('Dos notas consecutivas y cancelar sin abrir la lista OK')
    for (const action of ['create', 'edit']) {
      if (action === 'create') await page.locator('.noteList').getByText('Nueva', { exact: true }).click()
      else await page.getByTitle('Editar nota', { exact: true }).first().click()
      const text = 'Desde la lista ' + action
      await page.locator('.noteForm textarea').fill(text)
      const written = page.waitForResponse('**/api/desktop/notes')
      await page.getByText('Guardar nota', { exact: true }).click()
      assert.ok((await written).ok())
      assert.equal(await page.locator('.notesPanel').count(), 0)
      await page.getByTitle('Notas', { exact: true }).click()
      assert.equal(await page.locator('.noteCards article').count(), 3)
      assert.ok(await page.locator('.noteCards').getByText(text, { exact: true }).isVisible())
    }
    console.log('Nueva y Editar desde Mis notas cierran la tarjeta al guardar OK')
  }
} finally {
  server.kill()
  await browser.close()
}
