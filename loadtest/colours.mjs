// Run against a disposable local database. Creates an account and a document.
import { chromium } from 'playwright'
import { randomUUID } from 'node:crypto'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { mkdir } from 'node:fs/promises'

const base = process.env.BASE_URL || 'http://127.0.0.1:3000'
const output = process.env.EXPORT_DIR
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || undefined,
  timeout: 90000,
})
const page = await browser.newPage({ colorScheme: 'dark', viewport: { width: 1280, height: 850 } })
const errors = []
page.on('pageerror', (e) => errors.push(e))
page.setDefaultTimeout(30000)
const button = (name) => page.getByRole('button', { name, exact: true })
const title = page.locator('#doc-title')
const body = page.locator('.body')
const heading = body.locator('h2')
const align = page.locator('button[data-alignment]')
const colour = page.locator('.colour-trigger')
const live = () => page.locator('.connection.live').waitFor()
const saved = () => page.locator('.save.saved').waitFor()
const css = (el, prop) => el.evaluate((node, p) => getComputedStyle(node)[p], prop)
const choose = async (name) => {
  await colour.click()
  await button(name).click()
}
async function cycle(el, values) {
  for (const expected of values) {
    await align.click()
    await page.locator('button[data-alignment="' + expected + '"]').waitFor()
    const result = await css(el, 'textAlign')
    assert.equal(result === 'start' ? 'left' : result, expected)
  }
}
async function verify(p) {
  const docTitle = p.locator('#doc-title')
  assert.equal(await css(docTitle, 'color'), 'rgb(3, 105, 161)')
  assert.equal(await css(docTitle, 'textAlign'), 'center')
  assert.equal(await css(p.locator('.body h2'), 'textAlign'), 'right')
  assert.equal(await css(p.locator('.body h2 span').first(), 'color'), 'rgb(4, 120, 87)')
  assert.equal(await css(p.locator('.body p').first(), 'textAlign'), 'justify')
  assert.equal(await css(p.locator('.body p span').first(), 'color'), 'rgb(136, 19, 55)')
  const dark = (await p.locator('html').getAttribute('data-theme')) === 'dark'
  assert.equal(await css(p.locator('.body p span').last(), 'color'),
    dark ? 'rgb(229, 231, 235)' : 'rgb(31, 41, 55)')
}
try {
  if (output) await mkdir(output, { recursive: true })
  const reg = await page.request.post(base + '/api/register', {
    headers: { Origin: base },
    data: { username: 'ink_' + randomUUID().slice(0, 8), password: randomUUID() },
  })
  assert.equal(reg.status(), 200)
  await page.goto(base)
  await button('Blank document').click()
  await live()
  await title.fill('The coastal garden')
  assert.equal(await css(page.locator('.paper'), 'backgroundColor'), 'rgb(30, 30, 30)')
  await button('Document heading colour').waitFor()
  await colour.focus()
  await page.keyboard.press('Enter')
  await page.keyboard.press('Tab')
  await page.keyboard.press('ArrowRight')
  assert.equal(
    await page.evaluate(() => document.activeElement.getAttribute('aria-label')),
    'Slate',
  )
  await page.keyboard.press('Escape')
  assert.equal(await page.locator('.colour-picker').count(), 0)
  await choose('Ocean')
  await cycle(title, ['right', 'center', 'justify', 'left', 'right', 'center'])
  assert.equal(await css(title, 'color'), 'rgb(3, 105, 161)')
  await saved()
  console.log('PASS neutral dark page, title palette and full alignment cycle')
  await title.press('Enter')
  await page.locator('.body:focus').waitFor()
  await page.keyboard.insertText('Plants for a windy balcony')
  await page.getByLabel('Text style', { exact: true }).selectOption('h2')
  await heading.waitFor()
  await button('Heading colour').waitFor()
  await choose('Teal')
  await cycle(heading, ['right', 'center', 'justify', 'left', 'right'])
  await saved()
  assert.equal(await css(heading.locator('span').first(), 'color'), 'rgb(4, 120, 87)')
  console.log('PASS heading at caret, alignment and colour')
  await page.keyboard.press('End')
  await page.keyboard.press('Enter')
  await button('Text colour').waitFor()
  await choose('Automatic')
  await page.keyboard.insertText('Rosemary')
  await page.keyboard.press('Home')
  await page.keyboard.press('Shift+End')
  await colour.click()
  const hex = page.getByLabel('Hex colour')
  await hex.fill('zzzzzz')
  assert(await button('Apply').isDisabled())
  await hex.fill('#881337')
  await hex.press('Enter')
  await page.keyboard.press('End')
  await choose('Automatic')
  await page.keyboard.insertText(
    ' thrives in sun and well-drained soil. Give it space near the sheltered wall and water only when the soil feels dry.',
  )
  await cycle(body.locator('p').first(), ['right', 'center', 'justify'])
  await saved()
  await verify(page)
  console.log('PASS custom colour, reset, title, heading and paragraph formatting')
  await body.locator('p span').first().dblclick()
  assert.equal(await page.evaluate(() => window.getSelection().toString().trim()), 'Rosemary')
  await page.evaluate(() => {
    window.EyeDropper = class {
      async open() {
        return { sRGBHex: '#1255aa' }
      }
    }
  })
  await choose('Eyedropper')
  assert.equal(await css(body.locator('p span').first(), 'color'), 'rgb(18, 85, 170)')
  await page.evaluate(() => {
    window.EyeDropper = undefined
  })
  await choose('Eyedropper')
  await page.locator('.colour-sampling').waitFor()
  await heading.locator('span').first().click()
  assert.equal(await css(body.locator('p span').first(), 'color'), 'rgb(4, 120, 87)')
  await choose('Burgundy')
  await saved()
  await verify(page)
  console.log('PASS mocked screen eyedropper and document sampling fallback')
  await page.reload()
  await live()
  await heading.waitFor()
  await verify(page)
  if (output) {
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      button('Download PDF').click(),
    ])
    await download.saveAs(join(output, 'colours.pdf'))
    await heading.click()
    await colour.click()
    await page.screenshot({ path: join(output, 'palette.png') })
    await page.keyboard.press('Escape')
  }
  await button('Share').click()
  await button('Create viewer link').click()
  const url = await page.getByLabel('Viewer link', { exact: true }).inputValue()
  const viewer = await browser.newPage({ colorScheme: 'light' })
  await viewer.goto(url)
  await viewer.locator('.body h2').waitFor()
  await verify(viewer)
  assert.equal(await viewer.locator('.colour-trigger').count(), 0)
  console.log('PASS reload, exported PDF when requested, read-only viewer and light theme')
  const mobile = await browser.newPage({
    isMobile: true,
    hasTouch: true,
    colorScheme: 'dark',
    storageState: await page.context().storageState(),
    viewport: { width: 360, height: 780 },
  })
  await mobile.goto(page.url())
  await mobile.locator('.connection.live').waitFor()
  await mobile.locator('.body h2').tap()
  await mobile.locator('.colour-trigger').tap()
  const box = await mobile.locator('.colour-picker').boundingBox()
  assert(box.x >= 0 && box.x + box.width <= 360 && box.y >= 0 && box.y + box.height <= 780)
  await mobile.getByRole('button', { name: 'Navy', exact: true }).tap()
  await mobile.locator('.save.saved').waitFor()
  await page.waitForFunction(
    () => getComputedStyle(document.querySelector('.body h2 span')).color === 'rgb(30, 58, 138)',
  )
  assert.deepEqual(errors, [])
  console.log('PASS touch palette fits and real-time colour sync')
} catch (error) {
  console.error(
    await body.innerHTML({ timeout: 1000 }).catch(() => ''),
    await page.locator('.notice').allTextContents(),
    errors,
  )
  throw error
} finally {
  await browser.close()
}
