// Use a disposable stack. This creates test accounts and changes their preferences.
import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'

const base = process.env.BASE_URL || 'http://127.0.0.1:3000'
const path = '/account/appearance'
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || undefined,
  timeout: 90000,
})
const credentials = { username: 'writer_' + randomUUID().slice(0, 7), password: randomUUID() }
const ctx = await browser.newContext({ colorScheme: 'light', viewport: { width: 1366, height: 900 } })
const page = await ctx.newPage()
const errors = []
page.on('pageerror', (e) => {
  console.log(e)
  errors.push(e)
})
page.setDefaultTimeout(30000)
const button = (name, p = page) => p.getByRole('button', { name, exact: true })
const saved = (p = page) => p.getByText('Saved to account', { exact: true }).waitFor()
const label = (name) => page.getByLabel(name, { exact: true })
const choose = async (name) => {
  await button(name).click()
  await saved()
}
const dataset = (key) => page.locator('html').getAttribute('data-' + key)
const shot = async (key, fullPage = true) => {
  if (process.env.SCREENSHOTS) {
    await page.mouse.move(0, 0)
    await page.screenshot({ path: '../docs/' + key + '.png', fullPage, animations: 'disabled' })
  }
}
async function api(session, url = path, method = 'GET', data = undefined, status = 200) {
  const res = await session.request.fetch(base + '/api' + url, {
    headers: { Origin: base },
    method,
    data,
    timeout: 90000,
  })
  assert.equal(res.status(), status, url + ' ' + res.status())
  return res.json()
}
async function noOverflow() {
  assert(
    await page.evaluate(() => {
      const note = document.querySelector('.sync-note').getBoundingClientRect()
      const text = document.querySelector('.settings-content > p').getBoundingClientRect()
      return (
        document.documentElement.scrollWidth <= innerWidth &&
        (note.bottom <= text.top || text.bottom <= note.top)
      )
    }),
  )
}
try {
  await api(ctx, path, 'GET', undefined, 401)
  await api(ctx, '/register', 'POST', credentials)
  const initial = await api(ctx)
  assert.deepEqual(initial, { settings: null, version: 0 })
  await api(ctx, '/account/profile', 'PUT', { version: 0, profile: { displayName: 'Alex Harper' } })
  await page.goto(base)
  await page.getByRole('button', { name: /^Account settings for / }).click()
  await page.getByRole('link', { name: 'Appearance' }).click()
  await saved()
  assert.equal(await button('Neutral').getAttribute('aria-pressed'), 'true')
  assert.equal(await button('System').getAttribute('aria-pressed'), 'true')
  await page.evaluate(() => document.fonts.ready)
  await noOverflow()
  await shot('appearance')
  await page.setViewportSize({ width: 390, height: 844 })
  await noOverflow()
  await shot('appearance-mobile')
  await page.setViewportSize({ width: 1366, height: 900 })
  const choices = ['Neutral', 'Sky Blue', 'Ocean', 'Mint', 'Forest', 'Peach', 'Rose', 'Honey', 'Graphite']
  const accents = new Set()
  for (const name of choices) {
    await choose(name)
    accents.add(
      await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--sky')),
    )
  }
  assert.equal(accents.size, choices.length)
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.locator('html[data-theme="dark"]').waitFor()
  await choose('Mint')
  await shot('appearance-dark')
  await choose('Light')
  assert.equal(await dataset('theme'), 'light')
  assert.equal((await api(ctx)).settings.theme, 'mint')
  console.log('PASS nine presets, system changes, explicit mode and mobile layout')
  await button('Create theme').click()
  await label('Theme name').fill('Neutral')
  assert(await button('Save and use').isDisabled())
  await label('Theme name').fill('Ocean')
  assert(await button('Save and use').isDisabled())
  await label('Theme name').fill('Blue lagoon')
  await label('Accent').fill('#oops')
  assert(await button('Save and use').isDisabled())
  await label('Accent').fill('#13B9E7')
  await label('Light background').fill('#E9FAFF')
  await label('Dark background').fill('#07243A')
  const dialog = page.getByRole('dialog')
  await button('Dark', dialog).click()
  await shot('custom-theme', false)
  await choose('Save and use')
  await button('Edit theme').click()
  await label('Theme name').fill('Lagoon')
  await choose('Save and use')
  const stored = await api(ctx)
  assert.equal(stored.settings.custom.length, 1)
  assert.equal(stored.settings.custom[0].name, 'Lagoon')
  assert.equal(stored.settings.theme, stored.settings.custom[0].id)
  const invalid = structuredClone(stored)
  invalid.settings.custom[0].accent = 'not a color'
  await api(ctx, path, 'PUT', invalid, 400)
  await api(ctx, path, 'PUT', { ...stored, version: 0 }, 409)
  await page.reload()
  await saved()
  assert.equal(await button('Lagoon').getAttribute('aria-pressed'), 'true')
  await button('Create theme').click()
  await label('Theme name').fill('Dusk')
  await choose('Save and use')
  await choose('Lagoon')
  const tab = await ctx.newPage()
  await tab.goto(base + '/settings/appearance')
  await saved(tab)
  await label('Font').selectOption('mono')
  await tab.locator('html[data-font="mono"]').waitFor()
  await tab.close()

  await choose('Large')
  await choose('Compact')
  await page.getByRole('switch', { name: 'Higher contrast' }).click()
  await page.getByRole('switch', { name: 'Reduce motion' }).click()
  await saved()
  assert.equal(await dataset('font'), 'mono')
  assert.equal(await dataset('size'), 'large')
  assert.equal(await dataset('density'), 'compact')
  assert.equal(await dataset('contrast'), 'true')
  assert.equal(await dataset('motion'), 'reduce')
  await page.setViewportSize({ width: 320, height: 680 })
  await noOverflow()
  await page.setViewportSize({ width: 1366, height: 900 })
  await page.getByRole('link', { name: 'Back to workspace' }).click()
  await button('Meeting notes').click()
  await page.locator('.connection.live').waitFor()
  const documentText = page.locator('.body')
  await documentText.waitFor()
  assert.equal(await documentText.evaluate((el) => getComputedStyle(el).fontSize), '16px')
  assert.match(await documentText.evaluate((el) => getComputedStyle(el).fontFamily), /Inter/)
  assert.equal(await dataset('font'), 'mono')
  await button('SyncSpace – Back to documents').click()
  await page.getByRole('button', { name: /^Account settings for / }).click()
  await page.getByRole('link', { name: 'Appearance' }).click()
  await saved()
  console.log('PASS custom creation, editing, validation, reload, accessibility and spacing')
  const second = await browser.newContext()
  await api(second, '/login', 'POST', credentials)
  const otherPage = await second.newPage()
  await otherPage.goto(base + '/settings/appearance')
  await saved(otherPage)
  assert.equal(await button('Lagoon', otherPage).getAttribute('aria-pressed'), 'true')
  assert.equal(await otherPage.locator('html').getAttribute('data-size'), 'large')
  const stranger = await browser.newContext()
  await api(stranger, '/register', 'POST', {
    ...credentials,
    username: 'other_' + randomUUID().slice(0, 7),
  })
  assert.deepEqual(await api(stranger), initial)
  assert.equal((await api(ctx, '/account')).profile.displayName, 'Alex Harper')
  const latest = await api(second)
  await api(second, path, 'PUT', { ...latest, settings: { ...latest.settings, theme: 'peach' } })
  await button('Sky Blue').click()
  await button('Reload settings').click()
  await saved()
  assert.equal(await button('Peach').getAttribute('aria-pressed'), 'true')
  await page.route('**/api/account/appearance', (route) =>
    route.request().method() === 'PUT' ? route.abort() : route.continue(),
  )
  await button('Rose').click()
  await button('Retry').waitFor()
  await page.unroute('**/api/account/appearance')
  await choose('Retry')
  assert.equal((await api(ctx)).settings.theme, 'rose')
  await choose('Reset appearance')
  const reset = (await api(ctx)).settings
  assert.equal(reset.theme, 'neutral')
  assert.equal(reset.custom.length, 2)
  assert.equal(reset.mode, 'system')
  await choose('Lagoon')
  await button('Edit theme').click()
  await button('Delete').click()
  await choose('Delete theme')
  assert.equal((await api(ctx)).settings.theme, 'neutral')
  assert.equal((await api(ctx)).settings.custom.length, 1)
  assert.deepEqual(errors, [])
  console.log('PASS session sync, user isolation, conflict recovery, retry, reset and delete')
} finally {
  await browser.close()
}
