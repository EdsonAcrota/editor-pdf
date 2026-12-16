import { chromium } from 'playwright'
import { execFileSync } from 'node:child_process'
import { mkdir } from 'node:fs/promises'
import assert from 'node:assert/strict'
const dir = 'tmp/qa-translation/'
await mkdir(dir, { recursive: true })
const boxes = JSON.parse(
  execFileSync(
    '.venv/Scripts/python.exe',
    [
      '-c',
      `
import pymupdf as f,json
doc=f.open()
p=doc.new_page(width=610,height=830)
p.insert_text((38,70),'Flow and sediment transport',fontname='hebo',fontsize=22)
p.insert_text((38,125),'The river overflowed its banks, often after heavy rain.\\nThe water level rises several times a year.\\nThe river carries sediment to the sea.',fontname='tiro',fontsize=15,lineheight=1.3)
p.insert_text((38,235),'The  banks,  often  covered  with  trees,  are  steep.',fontname='cour',fontsize=14)
p.insert_text((38,275),'The model was validated in June.',fontname='tiro',fontsize=15)
print(json.dumps(p.get_text('words')))
doc.save('tmp/qa-translation/River.pdf')
`,
    ],
    { encoding: 'utf8' },
  ),
)
const browser = await chromium.launch({ channel: 'chrome', headless: true })
const page = await browser.newPage({ viewport: { width: 1920, height: 920 } })
page.setDefaultTimeout(16000)
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
const popup = page.locator('.gloss')
const frame = page.locator('.reading .sheetFrame').first()
async function point(word, index = 0, x = 0.4) {
  const b = boxes.filter((b) => b[4] === word)[index],
    rect = await frame.boundingBox()
  return [
    rect.x + ((b[0] + (b[2] - b[0]) * x) * rect.width) / 610,
    rect.y + (((b[1] + b[3]) / 2) * rect.height) / 830,
  ]
}
async function outside() {
  const p = await popup.boundingBox(),
    r = await page.locator('.reading').boundingBox()
  const sheet = await frame.boundingBox()
  const gap = p.x - sheet.x - sheet.width
  if (page.viewportSize().width > 1500) {
    assert.ok(gap >= 8 && gap <= 10, JSON.stringify({ p, r, sheet }))
  } else assert.ok(p.y >= r.y + r.height - 1, JSON.stringify({ p, r }))
}
try {
  await page.goto(process.env.PLIEGO_URL || 'http://127.0.0.1:5285/')
  await page.locator('input[multiple]').setInputFiles(dir + 'River.pdf')
  await page.locator('.reading .raster img').first().waitFor()
  const original = await frame.boundingBox()
  for (const [word, index, expected] of [
    ['banks,', 0, 'banks'],
    ['times', 0, 'times'],
    ['banks,', 1, 'banks'],
  ]) {
    await page.mouse.dblclick(...(await point(word, index)))
    await popup.waitFor()
    assert.equal(await popup.locator('span').innerText(), expected)
    await outside()
  }
  await page.mouse.dblclick(...(await point('validated')))
  await popup.locator('strong').filter({ hasText: /validad/i }).waitFor()
  assert.deepEqual(await frame.boundingBox(), original)
  const start = await point('The', 0, 0.02),
    end = await point('sea.', 0, 0.99)
  await page.mouse.move(...start)
  await page.mouse.down()
  await page.mouse.move(...end, { steps: 20 })
  await page.mouse.up()
  const text = await popup.locator('span').textContent()
  console.log(text)
  assert.equal(
    text,
    boxes
      .filter((b) => b[1] > 95 && b[1] < 200)
      .map((b) => b[4])
      .join(' '),
  )
  await popup.locator('strong').filter({ hasText: /río/i }).waitFor()
  console.log(await popup.locator('strong').innerText())
  await outside()
  await page.screenshot({ path: dir + 'paragraph.png' })
  await page.locator('.reading').evaluate((el) => (el.scrollTop += 30))
  await popup.waitFor()
  await page.setViewportSize({ width: 780, height: 800 })
  await outside()
  await page.screenshot({ path: dir + 'small.png' })
  assert.deepEqual(errors, [])
} catch (e) {
  console.error(await popup.allTextContents())
  await page.screenshot({ path: dir + 'fail.png' })
  throw e
} finally {
  await browser.close()
}
