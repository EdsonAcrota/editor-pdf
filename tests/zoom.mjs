import assert from 'node:assert/strict'
import { chromium } from 'playwright'

const browser = await chromium.launch({ channel: 'chrome', headless: true })
const page = await browser.newPage({ viewport: { width: 1430, height: 900 } })
page.setDefaultTimeout(10000)
const cdp = await page.context().newCDPSession(page)
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
const surface = page.locator('.surface')
const sheet = surface.locator('.sheetFrame').first()
const preview = page.getByTitle('Vista previa', { exact: true })
const wheel = (x, y, deltaY, modifiers = 2) =>
  cdp.send('Input.dispatchMouseEvent', { type: 'mouseWheel', x, y, deltaX: 0, deltaY, modifiers })
const layout = () =>
  page.evaluate(() => [
    devicePixelRatio,
    innerWidth,
    innerHeight,
    visualViewport.scale,
    document.querySelector('header').offsetHeight,
    document.querySelector('header').offsetWidth,
  ])

async function check(mode, sheet = surface.locator('.sheetFrame').first()) {
  await sheet.waitFor()
  const before = await sheet.boundingBox()
  const ui = await layout()
  const x = Math.round(before.x + before.width / 2)
  const y = Math.round(before.y + 330)
  await wheel(x, y, -120)
  await page.waitForFunction((w) => document.querySelector('.sheetFrame').offsetWidth > w + 1, before.width)
  const after = await sheet.boundingBox()
  assert.deepEqual(await layout(), ui)
  assert.ok(Math.abs(after.y + ((y - before.y) * after.height) / before.height - y) < 2)
  await wheel(x, y, 120)
  await page.waitForFunction(
    (w) => Math.abs(document.querySelector('.sheetFrame').offsetWidth - w) < 1,
    before.width,
  )
  assert.deepEqual(await layout(), ui)
  console.log(mode, before.width, after.width, (await sheet.boundingBox()).width)
}

try {
  await page.goto(process.env.PLIEGO_URL || 'http://127.0.0.1:5186/')
  await page.locator('.paper .raster img').first().waitFor()
  await page.locator('input[multiple]').setInputFiles('assets/demo.pdf')
  await page.locator('.reading .raster img').first().waitFor()
  await check('Lectura')
  const rect = await sheet.boundingBox()
  await wheel(rect.x + 200, rect.y + 200, 140, 0)
  await page.waitForFunction(() => document.querySelector('.reading').scrollTop > 10)
  assert.equal((await sheet.boundingBox()).width, rect.width)
  const second = surface.locator('.sheetFrame').nth(1)
  await second.evaluate((el) => el.scrollIntoView({ block: 'start' }))
  await page.waitForFunction(() => document.querySelector('.pager input').value === '2')
  await check('Segunda página', second)
  assert.equal(await page.locator('.pager input').inputValue(), '2')
  await preview.click()
  await page.locator('.surface:not(.reading) .sheetFrame').waitFor()
  await check('Vista previa')
  await preview.click()
  await check('Edición')
  assert.deepEqual(errors, [])
} catch (error) {
  console.log(errors, (await page.locator('body').innerText()).slice(0, 400))
  throw error
} finally {
  await browser.close()
}
