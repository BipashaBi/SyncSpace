// Run against the disposable development stack. Creates accounts and files.
import { chromium } from 'playwright'
import { randomUUID } from 'node:crypto'
import assert from 'node:assert/strict'

const base = process.env.BASE_URL || 'http://127.0.0.1:3000'
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || undefined,
  timeout: 90000,
})
const ctx = await browser.newContext({
  viewport: { width: 1366, height: 900 },
  colorScheme: 'light',
})
const credentials = { username: 'writer_' + randomUUID().slice(0, 7), password: randomUUID() }
const page = await ctx.newPage()
const errors = []
page.setDefaultTimeout(60000)
page.on('pageerror', (e) => {
  console.log(e)
  errors.push(e)
})
const button = (name) => page.getByRole('button', { name, exact: true })
const label = (name) => page.getByLabel(name, { exact: true })
const saved = () => page.getByText('Saved to account', { exact: true }).waitFor()
const toggle = async (name) => {
  await page.getByRole('switch', { name, exact: true }).click()
  await saved()
}
const select = async (name, value) => {
  await page.getByRole('combobox', { name, exact: true }).selectOption(value)
  await saved()
}
const shot = async (name, fullPage = true) => {
  if (!process.env.SCREENSHOTS) return
  await page.mouse.move(0, 0)
  await page.evaluate(() => document.fonts.ready)
  await page.screenshot({ path: '../docs/' + name + '.png', fullPage, animations: 'disabled' })
}
const path = '/account/editor'
async function api(session, url = path, method = 'GET', data = undefined, status = 200) {
  const response = await session.request.fetch(base + '/api' + url, {
    method,
    data,
    headers: { Origin: base },
    timeout: 90000,
  })
  assert.equal(response.status(), status, url)
  return response.json()
}
async function preferences() {
  await button('Editor Preferences').click()
  await saved()
}
async function fit() {
  assert(
    await page.evaluate(
      () =>
        document.documentElement.scrollWidth <= innerWidth &&
        [
          ...document.querySelectorAll(
            '.editor-tabs,.settings-layout aside, .workspace footer,.editor-card',
          ),
        ].every((el) => el.scrollWidth <= el.clientWidth + 1),
    ),
  )
}
try {
  await api(ctx, path, 'GET', undefined, 401)
  await api(ctx, '/register', 'POST', credentials)
  const initial = { version: 0, settings: null }
  assert.deepEqual(await api(ctx), initial)
  await api(ctx, '/account/profile', 'PUT', { version: 0, profile: { displayName: 'Alex Harper' } })
  await page.goto(base)
  await page.getByRole('button', { name: /^Account settings for / }).click()
  await page.getByRole('link', { name: 'Editor Preferences' }).click()
  await saved()
  await fit()
  await shot('editor-preferences')
  await page.setViewportSize({ width: 390, height: 844 })
  await fit()
  await shot('editor-preferences-mobile')
  await page.setViewportSize({ width: 1366, height: 900 })
  await select('Default font', 'Georgia')
  await select('Font size', '18')
  await select('Line spacing', 'relaxed')
  await select('Default zoom', '110')
  await select('Page size', 'LETTER')
  await toggle('Spell check')
  await toggle('Word count')
  await toggle('Reading time')
  await toggle('Show document outline')
  await toggle('Open in focus mode')
  await toggle('Collaborator cursors')
  await toggle('Typing indicator')
  const pref = await api(ctx)
  assert.equal(pref.settings.zoom, 110)
  assert.equal(pref.settings.pageSize, 'LETTER')
  assert.equal(pref.settings.spellcheck, false)
  await api(ctx, path, 'PUT', { ...pref, version: 0 }, 409)
  await api(ctx, path, 'PUT', { ...pref, settings: { ...pref.settings, zoom: 999 } }, 400)
  await api(ctx, path, 'PUT', { ...pref, settings: { ...pref.settings, font: 'unsupported' } }, 400)
  await api(ctx, path, 'PUT', { ...pref, settings: { ...pref.settings, extra: true } }, 400)
  const appearanceSave = page.waitForResponse(
    (r) => r.url().endsWith('/api/account/appearance') && r.request().method() === 'PUT',
  )
  await button('Switch to dark mode').click()
  await button('Switch to light mode').waitFor()
  await appearanceSave
  const appearance = await api(ctx, '/account/appearance')
  assert.equal(appearance.settings.mode, 'dark')
  assert.deepEqual(await api(ctx), pref)
  await button('Presentations').click()
  await select('Start presenting from', 'first')
  await shot('presentation-preferences')
  await toggle('Slide thumbnails')
  await button('Spreadsheets').click()
  await select('After pressing Enter', 'right')
  await toggle('Show formulas')
  await shot('spreadsheet-preferences')
  await toggle('Gridlines')
  const second = await browser.newContext()
  await api(second, '/login', 'POST', credentials)
  assert.deepEqual(await api(second), await api(ctx))
  const stranger = await browser.newContext()
  await api(stranger, '/register', 'POST', {
    ...credentials,
    username: 'other_' + randomUUID().slice(0, 7),
  })
  assert.deepEqual(await api(stranger), initial)
  await page.reload()
  await saved()
  assert.equal(await label('Default font').inputValue(), 'Georgia')
  console.log(
    'PASS private settings, separate revisions, invalid and stale saves, sessions and mobile layout',
  )

  await page.getByRole('link', { name: 'Back to workspace' }).click()
  await button('Meeting notes').click()
  await button('Exit focus').waitFor()
  await page.keyboard.press('Escape')
  await page.locator('.connection.live').waitFor()
  const body = page.locator('.body')
  await body.locator('h2').first().waitFor()
  assert.equal(await body.evaluate((el) => el.spellcheck), false)
  assert.equal(await label('Document title').evaluate((el) => el.spellcheck), false)
  assert.equal(await label('Document heading').evaluate((el) => el.spellcheck), false)
  assert.equal(await page.locator('.word-count,.read-time,.outline,.carets').count(), 0)
  assert.equal(await page.getByRole('button', { name: /^Reset zoom,/ }).innerText(), '110%')
  const style = () =>
    body.evaluate((el) => [
      getComputedStyle(el).fontFamily,
      getComputedStyle(el).fontSize,
      getComputedStyle(el).lineHeight,
    ])
  const screen = await style()
  assert.match(screen[0], /Georgia/)
  assert.equal(screen[1], '18px')
  assert(Math.abs(parseFloat(screen[2]) - 37.8) < 0.1)
  if (process.env.EXPORT_DIR) {
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      button('Download PDF').click(),
    ])
    await download.saveAs(process.env.EXPORT_DIR + '/editor-reading.pdf')
    await page.pdf({ path: process.env.EXPORT_DIR + '/editor-print.pdf', preferCSSPageSize: true })
  }
  await page.emulateMedia({ media: 'print' })
  assert.match((await style())[0], /Inter/)
  assert.equal((await style())[1], '16px')
  await page.emulateMedia({ media: 'screen' })
  await button('Zoom in').click()
  assert.equal(await page.getByRole('button', { name: /^Reset zoom,/ }).innerText(), '120%')
  const original = await body.innerText()
  await preferences()
  await toggle('Open in focus mode')
  await toggle('Word count')
  await button('Close preferences').click()
  await page.locator('.word-count').waitFor()
  assert.equal(await body.innerText(), original)
  await page.reload()
  await page.locator('.connection.live').waitFor()
  await page
    .getByRole('button', { name: /^Reset zoom,/ })
    .filter({ hasText: '110%' })
    .waitFor()
  await page.setViewportSize({ width: 390, height: 844 })
  await fit()
  await preferences()
  await fit()
  await page.keyboard.press('Escape')
  await page.setViewportSize({ width: 1366, height: 900 })
  await button('SyncSpace – Back to documents').click()
  console.log(
    'PASS document preferences, focus, spelling, typography, print, temporary zoom and in-file dialog',
  )

  await button('New presentation').click()
  await label('Slide title').fill('Intro')
  assert.equal(await label('Slide body').evaluate((el) => el.spellcheck), false)
  await button('Add slide').click()
  await label('Slide title').fill('Second')
  assert.equal(await page.locator('nav[aria-label="Slides"]').count(), 0)
  await button('Present').click()
  await page.locator('.slide h1').filter({ hasText: 'Intro' }).waitFor()
  await page.keyboard.press('Escape')
  await preferences()
  await toggle('Slide thumbnails')
  await button('Close preferences').click()
  await page.getByRole('button', { name: /^Slide 2 / }).click()
  assert.equal(await label('Slide title').inputValue(), 'Second')
  await button('SyncSpace – Back to documents').click()
  console.log('PASS slide thumbnails, spell check and show start')

  await button('New spreadsheet').click()
  await label('Cell A1').fill('=1+2')
  await label('Cell A1').press('Enter')
  await label('Cell B1').waitFor()
  const a1 = page.locator('[data-cell="A1"]')
  assert.equal(await a1.innerText(), '=1+2')
  assert.equal(await a1.evaluate((el) => getComputedStyle(el).borderRightColor), 'rgba(0, 0, 0, 0)')
  await label('Cell B1').press('Shift+Enter')
  await label('Cell A1').waitFor()
  await label('Formula bar').press('Enter')
  await label('Cell B1').waitFor()
  await preferences()
  await select('After pressing Enter', 'stay')
  await toggle('Show formulas')
  await button('Close preferences').click()
  assert.equal(await a1.innerText(), '3')
  await label('Cell B1').press('Enter')
  assert(await label('Cell B1').isVisible())
  await preferences()
  await button('Reset preferences').click()
  await button('Reset all editors').click()
  await saved()
  await button('Close preferences').click()
  await label('Cell B1').press('Enter')
  await label('Cell B2').waitFor()
  const reset = await api(ctx)
  assert.equal(reset.settings.font, 'Inter')
  assert.equal(reset.settings.zoom, 100)
  assert.equal(reset.settings.pageSize, 'A4')
  assert.equal(reset.settings.startSlide, 'current')
  assert.equal(reset.settings.enter, 'down')
  assert.deepEqual(await api(ctx, '/account/appearance'), appearance)
  assert.equal(await a1.innerText(), '3')
  const grid = page.locator('.grid-scroll')
  assert((await grid.locator('[data-cell]').count()) < 2000)
  await page.setViewportSize({ width: 390, height: 844 })
  await grid.evaluate((node) => {
    node.scrollTop = node.scrollHeight
  })
  await page.locator('[data-cell="B100"]').click()
  await label('Cell B100').fill('=A1+4')
  await label('Cell B100').press('Shift+Enter')
  await label('Cell B99').waitFor()
  assert.equal(await page.locator('[data-cell="B100"]').innerText(), '7')
  await grid.evaluate((node) => {
    node.scrollTop = 0
  })
  await a1.waitFor()
  assert.equal(await a1.innerText(), '3')
  await a1.click()
  await label('Cell A1').waitFor()
  console.log('PASS mobile scrolling, keyboard focus and formulas across off-screen rows')
  assert.deepEqual(errors, [])
  console.log(
    'PASS gridlines, formula display, Enter behavior and reset without changing files or appearance',
  )
} catch (error) {
  console.log(
    page.url(),
    (
      await page
        .locator('body')
        .innerText()
        .catch(() => '')
    ).slice(0, 650),
  )
  throw error
} finally {
  await browser.close()
}
