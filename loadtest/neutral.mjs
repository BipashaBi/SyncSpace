// Check rendered surfaces, including the pre-React sign-in form, on a disposable stack.
import { chromium } from 'playwright'
import { randomUUID } from 'node:crypto'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { mkdir } from 'node:fs/promises'

const base = process.env.BASE_URL || 'http://127.0.0.1:3000'
const output = process.env.EXPORT_DIR
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined })
const desktop = { width: 1366, height: 870 }
const page = await browser.newPage({ viewport: desktop, colorScheme: 'light' })
const errors = []
page.on('pageerror', (e) => errors.push(e))
const button = (name) => page.getByRole('button', { name, exact: true })
const shot = async (name) => {
  if (!output) return
  await page.mouse.move(0, 0)
  await page.evaluate(() => document.fonts.ready)
  await page.screenshot({ path: join(output, name + '.png'), animations: 'disabled' })
}
async function api(path, data, method = 'POST') {
  const r = await page.request.fetch(base + '/api/' + path, {
    method,
    data,
    headers: { Origin: base },
  })
  assert(r.ok(), path + ' ' + r.status())
  return r.json()
}
async function check(selector, property, hex) {
  const actual = await page
    .locator(selector)
    .first()
    .evaluate((el, p) => getComputedStyle(el)[p], property)
  const rgb =
    'rgb(' +
    hex
      .match(/../g)
      .map((x) => parseInt(x, 16))
      .join(', ') +
    ')'
  assert.equal(actual, rgb, selector + ' ' + property + ' expected ' + rgb + ', got ' + actual)
}
async function mode(dark) {
  const colorScheme = dark ? 'dark' : 'light'
  await page.emulateMedia({ colorScheme })
  await page
    .locator('html[data-palette="neutral"][data-theme="' + colorScheme + '"]')
    .waitFor({ state: 'attached' })
  return dark
    ? ['121212', '1e1e1e', 'e5e7eb', '9ca3af', '2e2e2e', '60a5fa', '111827']
    : ['f3f4f6', 'ffffff', '1f2937', '4b5563', 'e5e7eb', '2563eb', 'ffffff']
}
try {
  if (output) await mkdir(output, { recursive: true })
  await page.goto(base)
  await button('Sign in').waitFor()
  for (const dark of [false, true]) {
    const [base, panel, ink, muted, line, accent, onAccent] = await mode(dark)
    await check('.auth-page', 'backgroundColor', base)
    await check('.auth-card', 'backgroundColor', panel)
    await check('.auth-card', 'borderTopColor', line)
    await check('.auth-card h1', 'color', ink)
    await check('.auth-card p', 'color', muted)
    await check('.auth-card input', 'caretColor', accent)
    await check('.auth-card .primary', 'backgroundColor', accent)
    await check('.auth-card .primary', 'color', onAccent)
    await shot('signin-' + (dark ? 'dark' : 'light'))
  }
  console.log('PASS sign-in colours for both system modes')
  await api('register', { username: 'writer_' + randomUUID().slice(0, 7), password: randomUUID() })
  await api('account/profile', { version: 0, profile: { displayName: 'Alex Harper' } }, 'PUT')
  await api('documents', { kind: 'spreadsheet', title: 'Garden supplies' })
  await api('documents', { kind: 'presentation', title: 'Design review' })
  await api('documents', {
    kind: 'document',
    title: 'A garden for the library courtyard',
    blocks: [
      {
        text: 'The courtyard beside the library gets six hours of sunlight a day. With a few raised beds, it could be a place to grow herbs, meet friends and take a break between classes.',
      },
      { heading: true, text: 'The first planting' },
      {
        text: 'Start with two beds along the sunny wall. Mint and rosemary can grow in separate pots near the entrance, leaving room for tomatoes and beans.',
      },
      { heading: true, text: 'Weekly care' },
      {
        text: 'Six pairs of volunteers will share the watering rota. Each pair can leave a short note in the garden log about what has grown and what needs attention.',
      },
      { heading: true, text: 'Next steps' },
      {
        text: 'Measure the courtyard, confirm access to water and invite students to a planting day in March.',
      },
    ],
  })
  await page.goto(base)
  await page.locator('.documents a').nth(2).waitFor()
  for (const dark of [false, true]) {
    const [base, panel, ink, muted, line, accent] = await mode(dark)
    await check('html', 'backgroundColor', base)
    await check('.home .topbar', 'backgroundColor', panel)
    await check('.create-card', 'backgroundColor', panel)
    await check('.create-card', 'color', ink)
    await check('.documents time', 'color', muted)
    await check('.documents', 'borderTopColor', line)
    await check('.file-filter [aria-pressed=true]', 'color', accent)
    await shot('workspace-' + (dark ? 'dark' : 'light'))
  }
  await page.locator('.documents a').first().click()
  await page.locator('.connection.live').waitFor()
  await page.locator('.body h2').last().waitFor()
  await page.locator('#file-title').fill('Campus garden proposal')
  await page.locator('#file-title').blur()
  await page.locator('.save.saved').waitFor()
  for (const dark of [false, true]) {
    const [base, panel, ink, muted, line, accent, onAccent] = await mode(dark)
    await check('html', 'backgroundColor', base)
    for (const sel of ['.topbar', '.toolbar', '.body-paper', 'footer'])
      await check(sel, 'backgroundColor', panel)
    for (const sel of ['.body p span', '#doc-title', '.body h2']) await check(sel, 'color', ink)
    for (const sel of ['.body', '#doc-title', '#file-title']) await check(sel, 'caretColor', accent)
    await check('.toolbar .tools button:not(:disabled) svg', 'color', muted)
    await check('.toolbar', 'borderBottomColor', line)
    await check('.topbar .primary', 'color', onAccent)
    await check('.topbar .primary', 'backgroundColor', accent)
    await shot('document-' + (dark ? 'dark' : 'light'))
    await page.setViewportSize({ width: 390, height: 844 })
    assert(await page.evaluate(() => document.body.scrollWidth <= innerWidth))
    await check('.body-paper', 'backgroundColor', panel)
    await shot('mobile-' + (dark ? 'dark' : 'light'))
    await page.setViewportSize(desktop)
  }
  console.log('PASS workspace, editor and phone in both modes')
  await page.emulateMedia({ media: 'print' })
  await check('.body-paper', 'backgroundColor', 'ffffff')
  await check('.body p span', 'color', '1f2937')
  await page.emulateMedia({ media: 'screen' })
  if (output) {
    const [pdf] = await Promise.all([page.waitForEvent('download'), button('Download PDF').click()])
    await pdf.saveAs(join(output, 'neutral-print.pdf'))
  }
  await button('SyncSpace – Back to documents').click()
  await page.locator('.documents a').getByText('Garden supplies', { exact: true }).click()
  await page.locator('.connection.live').waitFor()
  await check('.grid-scroll', 'backgroundColor', '1e1e1e')
  await page.getByLabel('Cell A1', { exact: true }).focus()
  await check('.grid-scroll input', 'caretColor', '60a5fa')
  assert.deepEqual(errors, [])
  console.log('PASS print colours and dark spreadsheet')
} finally {
  await browser.close()
}
