// Use a disposable local instance. The two editor tabs share an account.
import { chromium } from 'playwright'
import { randomUUID } from 'node:crypto'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { mkdir } from 'node:fs/promises'

const base = process.env.BASE_URL || 'http://127.0.0.1:3000'
const output = process.env.EXPORT_DIR
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined })
const context = await browser.newContext({
  colorScheme: 'dark',
  viewport: { width: 1366, height: 800 },
})
const page = await context.newPage()
const second = await context.newPage()
const viewer = await browser.newPage({ viewport: { width: 390, height: 844 } })
const errors = []
for (const p of [page, second, viewer]) {
  p.on('pageerror', (e) => errors.push(e))
  p.setDefaultTimeout(30000)
}
const button = (name) => page.getByRole('button', { name, exact: true })
const tab = (p, title) => p.waitForFunction((t) => document.title === t, title)
const title = page.getByLabel('Document title', { exact: true })
const heading = page.getByLabel('Document heading', { exact: true })
const saved = (p) => p.locator('.save.saved').waitFor({ state: 'attached' })
const back = () => button('SyncSpace – Back to documents').click()
const shot = async (name) => {
  if (output) await page.screenshot({ path: join(output, name + '.png') })
}
const firstName = 'Campus survey'
const fileName = 'Mobility report'
const sheetHeading = 'How students travel to class'

try {
  if (output) await mkdir(output, { recursive: true })
  await page.goto(base)
  await tab(page, 'Sign in')
  await button('New here? Create an account').click()
  await tab(page, 'Create your account')
  await page.getByLabel('Username').fill('student_' + randomUUID().slice(0, 8))
  await page.locator('input[name=password]').fill(randomUUID())
  await button('Create account').click()
  await tab(page, 'SyncSpace')
  await page.goto(base + '/settings/profile')
  await tab(page, 'My Profile')
  await page.getByRole('link', { name: 'Appearance', exact: true }).click()
  await tab(page, 'Appearance')
  await page.getByRole('link', { name: 'Back to workspace' }).click()
  await tab(page, 'SyncSpace')
  console.log('PASS account, workspace and setting names')

  await button('Blank document').click()
  await saved(page)
  await tab(page, 'Untitled document')
  assert.equal(await heading.inputValue(), '')
  await title.fill(firstName)
  await tab(page, firstName)
  await title.press('Enter')
  assert(await heading.evaluate((el) => el === document.activeElement))
  assert.equal(await heading.inputValue(), '')
  await heading.fill(sheetHeading)
  await heading.press('Enter')
  await page.keyboard.insertText(
    'Most students walk to campus. The next survey will look at bike parking and safer routes for evening classes.',
  )
  await saved(page)
  await second.goto(page.url())
  await saved(second)
  await tab(second, firstName)
  await Promise.all([
    second.getByLabel('Document title', { exact: true }).fill(fileName),
    heading.fill('Travel to class'),
  ])
  await tab(page, fileName)
  await second.waitForFunction(
    () => document.querySelector('#doc-title')?.value === 'Travel to class',
  )
  await saved(second)
  await heading.fill(sheetHeading)
  await heading.press('Enter')
  await saved(page)
  await second.close()
  await page.reload()
  await saved(page)
  await tab(page, fileName)
  assert.equal(await heading.inputValue(), sheetHeading)
  assert.equal(await title.inputValue(), fileName)
  await page.locator('.outline').getByText(sheetHeading, { exact: true }).waitFor()
  await page.evaluate(() => document.fonts.ready)
  await shot('titles-desktop')
  console.log('PASS separate title and heading, keyboard, live editing, outline and reload')

  const [pdf] = await Promise.all([page.waitForEvent('download'), button('Download PDF').click()])
  assert.equal(pdf.suggestedFilename(), fileName + '.pdf')
  if (output) await pdf.saveAs(join(output, 'titles.pdf'))
  await button('Share').click()
  await button('Create viewer link').click()
  await viewer.goto(await page.getByLabel('Viewer link', { exact: true }).inputValue())
  await tab(viewer, fileName)
  assert.equal(await viewer.locator('#doc-title').inputValue(), sheetHeading)
  assert.equal(await viewer.locator('#doc-title').isEditable(), false)
  assert.equal(await viewer.locator('#file-title').isEditable(), false)
  await page.keyboard.press('Escape')
  for (const width of [320, 390, 600, 851, 1200]) {
    await page.setViewportSize({ width, height: 810 })
    const noOverflow = await page
      .locator('.topbar')
      .evaluate((el) => el.scrollWidth <= el.clientWidth)
    assert(noOverflow, 'header overflow at width ' + width)
    assert((await title.boundingBox()).width > 60)
    if (width === 390) await shot('titles-mobile')
  }
  await page.setViewportSize({ width: 1366, height: 800 })
  await back()
  await tab(page, 'SyncSpace')
  const card = page.locator('.documents a').getByText(fileName, { exact: true })
  await card.waitFor()
  assert.equal(await page.locator('.documents').getByText(sheetHeading, { exact: true }).count(), 0)
  console.log('PASS file list, PDF filename, shared viewer and responsive title')
  await card.click()
  await saved(page)
  await title.fill('')
  await saved(page)
  await page.reload()
  await saved(page)
  await tab(page, 'Untitled document')
  assert.equal(await heading.inputValue(), sheetHeading)
  await back()
  await button('Meeting notes').click()
  await saved(page)
  await tab(page, 'Meeting notes')
  await title.fill('April planning')
  await tab(page, 'April planning')
  assert.equal(await heading.inputValue(), 'Meeting notes')
  await back()
  for (const kind of ['presentation', 'spreadsheet']) {
    await button('New ' + kind).click()
    await saved(page)
    await tab(page, 'Untitled ' + kind)
    await page.getByLabel('File title', { exact: true }).fill('Travel ' + kind)
    await tab(page, 'Travel ' + kind)
    await saved(page)
    await page.reload()
    await tab(page, 'Travel ' + kind)
    await back()
    await tab(page, 'SyncSpace')
  }
  console.log('PASS cleared title, template, presentation and spreadsheet tabs')
  assert.deepEqual(errors, [])
} catch (error) {
  console.error(
    page.url(),
    await page.title(),
    (await page.locator('body').innerText()).slice(0, 470),
    errors,
  )
  await shot('titles-error')
  throw error
} finally {
  await browser.close()
}
