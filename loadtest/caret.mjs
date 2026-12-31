// Run against a disposable instance. Creates a user, a theme and three files.
import { chromium } from 'playwright'
import { randomUUID } from 'node:crypto'
import assert from 'node:assert/strict'

const base = process.env.BASE_URL || 'http://127.0.0.1:3000'
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || undefined,
  timeout: 90000,
})
const page = await browser.newPage({ colorScheme: 'light' })
page.setDefaultTimeout(45000)
const button = (name) => page.getByRole('button', { name, exact: true })
const field = (name) => page.getByLabel(name, { exact: true })
const saved = () => page.getByText('Saved to account', { exact: true }).waitFor()
const back = () => button('SyncSpace – Back to documents').click()
const blue = 'rgb(37, 99, 235)'
const custom = 'rgb(19, 185, 231)'
const black = 'rgb(0, 0, 0)'

async function check(locator, color) {
  await locator.focus()
  const state = await locator.evaluate((el) => ({
    focused: document.activeElement === el,
    caret: getComputedStyle(el).caretColor,
    hint: el.getAttribute('placeholder'),
  }))
  assert.deepEqual(state, { focused: true, caret: color, hint: null })
}

try {
  await page.goto(base)
  await button('New here? Create an account').waitFor()
  await check(field('Username'), blue)
  await button('Switch to dark mode').click()
  await check(field('Password'), 'rgb(96, 165, 250)')
  await button('Switch to light mode').click()
  await button('New here? Create an account').click()
  await page.locator('#password-help').waitFor()
  await field('Username').fill('caret_' + randomUUID().slice(0, 8))
  await field('Password').fill(randomUUID())
  await button('Create account').click()
  await button('Blank document').waitFor()
  await page.goto(base + '/settings/appearance')
  await saved()
  await button('Create theme').click()
  await field('Theme name').fill('Lagoon')
  await field('Accent').fill('#13B9E7')
  await button('Save and use').click()
  await saved()
  await page.getByRole('link', { name: 'Back to workspace' }).click()
  await button('Blank document').click()
  const body = page.locator('.body')
  await page.locator('.body:focus').waitFor()
  assert.equal(await body.textContent(), '')
  assert.equal(await page.locator('.writing .placeholder').count(), 0)
  assert.equal(await page.locator('.typing').textContent(), '')
  await check(body, custom)
  await page.keyboard.type('First')
  await page.keyboard.press('Enter')
  await page.keyboard.type('Second')
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.locator('html[data-theme="dark"]').waitFor({ state: 'attached' })
  await check(body, black)
  const background = (el) => el.evaluate((node) => getComputedStyle(node).backgroundColor)
  assert.equal(await background(page.locator('.paper')), 'rgb(255, 255, 255)')
  assert.equal(await background(body.locator('p').last()), 'rgba(0, 0, 0, 0)')
  await page.keyboard.press('ArrowUp')
  assert.equal(await background(body.locator('p').first()), 'rgba(0, 0, 0, 0)')
  await check(field('Document heading'), black)
  assert.equal(await background(field('Document heading')), 'rgba(0, 0, 0, 0)')
  await page.locator('.save.saved').waitFor({ state: 'attached' })
  await page.reload()
  await page.locator('.connection.live').waitFor()
  assert.deepEqual(await body.locator('p').allTextContents(), ['First', 'Second'])
  assert.equal(await page.locator('.body:focus').count(), 0)
  console.log('PASS sign-in, custom accent, blank page focus, system dark mode and saved content')

  await page.emulateMedia({ colorScheme: 'light' })
  await page.goto(base + '/settings/appearance')
  await saved()
  await button('Edit theme').click()
  await field('Accent').fill('#FFFFFF')
  await button('Save and use').click()
  await saved()
  await page.goto(base + '/settings/profile')
  await check(field('Contact email'), black)
  await page.getByRole('link', { name: 'Back to workspace' }).click()
  await button('New presentation').click()
  await check(field('Slide title'), black)
  await check(field('Slide body'), black)
  await back()
  await button('New spreadsheet').click()
  await check(field('Formula bar'), black)
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.locator('html[data-theme="dark"]').waitFor({ state: 'attached' })
  await check(field('Cell A1'), black)
  assert.equal(await background(page.locator('.grid-scroll')), 'rgb(255, 255, 255)')
  assert.equal(await background(field('Cell A1')), 'rgba(0, 0, 0, 0)')
  await field('Cell A1').fill('42')
  assert.equal(await field('Formula bar').inputValue(), '42')
  console.log('PASS white accent, profile, slide fields, spreadsheet cell and formula bar')

  const mobile = await browser.newPage({
    isMobile: true,
    hasTouch: true,
    viewport: { width: 390, height: 844 },
    storageState: await page.context().storageState(),
    colorScheme: 'dark',
  })
  await mobile.goto(base)
  await mobile.getByRole('button', { name: 'Blank document' }).click()
  await mobile.locator('.body[contenteditable=true]').waitFor()
  assert.equal(await mobile.locator('.body:focus').count(), 0)
  await mobile.locator('.body p').first().tap()
  assert.equal(await mobile.locator('.body:focus').count(), 1)
  await check(mobile.locator('.body'), black)
  await mobile.keyboard.insertText('Mobile')
  assert.equal(await mobile.locator('.body').textContent(), 'Mobile')
  console.log('PASS mobile tap to focus and typing')
} finally {
  await browser.close()
}
