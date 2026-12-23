import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'

const base = process.env.BASE_URL || 'http://127.0.0.1:3000'
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || undefined,
  timeout: 90000,
})
const errors = []
const context = await browser.newContext({
  viewport: { width: 1366, height: 900 },
  colorScheme: 'light',
})
const page = await context.newPage()
page.setDefaultTimeout(45000)
const viewer = await browser.newPage()
for (const p of [page, viewer]) {
  p.on('pageerror', (err) => {
    console.log(err)
    errors.push(err)
  })
  p.on('dialog', async (d) => {
    console.log(d.message())
    await d.accept()
  })
}
const button = (name, p = page) => p.getByRole('button', { name, exact: true })
const screenshot = async (key) => {
  if (process.env.SCREENSHOTS) await page.screenshot({ path: '../docs/' + key + '.png' })
}
const waitSaved = async () => page.locator('.save.saved').waitFor({ state: 'attached' })
async function download(label, ext) {
  const [file] = await Promise.all([
    page.waitForEvent('download'),
    button('Download ' + label).click(),
  ])
  assert(file.suggestedFilename().endsWith('.' + ext))
  const data = await readFile(await file.path())
  assert.equal(data.subarray(0, ext === 'pdf' ? 4 : 2).toString(), ext === 'pdf' ? '%PDF' : 'PK')
  if (process.env.EXPORT_DIR) await file.saveAs(join(process.env.EXPORT_DIR, 'sample.' + ext))
  console.log('PASS', file.suggestedFilename(), data.length, 'bytes')
}
async function share(check) {
  await waitSaved()
  await button('Share').click()
  const box = page.getByRole('checkbox')
  await box.click()
  await page.waitForFunction(() =>
    document.querySelector('[aria-label="File link"]').value.includes('#view='),
  )
  const url = await page.getByLabel('File link').inputValue()
  assert(url.startsWith(page.url() + '#view='))
  await viewer.goto(url)
  await check()
  assert.equal(await button('Share', viewer).count(), 0)
  await box.click()
  await page.waitForFunction(
    () => !document.querySelector('[aria-label="File link"]').value.includes('#view='),
  )
  await viewer.reload()
  await viewer.getByRole('alert').filter({ hasText: 'revoked' }).waitFor()
  await page.keyboard.press('Escape')
  console.log('PASS anonymous read-only link and revocation for', new URL(url).pathname.split('/')[1])
  await button('SyncSpace – Back to documents').click()
}
try {
  const response = await context.request.post(base + '/api/register', {
    headers: { Origin: base },
    data: { username: 'author_' + randomUUID().slice(0, 6), password: randomUUID() },
  })
  assert.equal(response.status(), 200)
  await page.goto(base)
  await button('Switch to dark mode').click()
  await page.reload()
  await button('Switch to light mode').waitFor()
  await page.locator('.empty').waitFor()
  await screenshot('dark')
  await button('Switch to light mode').click()
  console.log('PASS persisted theme')
  await button('Meeting notes').click()
  await page.locator('.connection.live').waitFor()
  await page.locator('.body h2').first().waitFor()
  await download('PDF', 'pdf')
  await share(async () => {
    await viewer.locator('.body h2').first().waitFor()
    assert.equal(await viewer.locator('.body').getAttribute('contenteditable'), 'false')
  })
  await button('New presentation').click()
  await page.getByLabel('File title').fill('Field study')
  await page.getByLabel('Slide title').fill('Life on the shoreline')
  await page.getByLabel('Slide body').fill('Marine habitats and the seasons')
  await button('Add slide').click()
  await page.getByLabel('Slide title').fill('Changing tides')
  await page
    .getByLabel('Slide body')
    .fill(
      'Compare the rock pools at low tide and high tide.\n\nRecord water depth and count the species present.',
    )
  await button('ocean theme').click()
  await waitSaved()
  await page.reload()
  await page.getByRole('button', { name: /^Slide 2 / }).click()
  assert.equal(await page.getByLabel('Slide title').inputValue(), 'Changing tides')
  await screenshot('slides')
  await button('Present').click()
  await page.getByText('Changing tides', { exact: true }).last().waitFor()
  await page.keyboard.press('ArrowLeft')
  await page.locator('.slide h1').filter({ hasText: 'Life on the shoreline' }).waitFor()
  await page.keyboard.press('Escape')
  await download('PowerPoint', 'pptx')
  await share(async () => {
    await viewer.getByRole('button', { name: /^Slide 2 / }).click()
    await viewer.locator('.slide h1').filter({ hasText: 'Changing tides' }).waitFor()
    assert.equal(await button('Add slide', viewer).count(), 0)
  })
  await button('New spreadsheet').click()
  await page.getByLabel('File title').fill('Field trip budget')
  await page.getByLabel('Cell A1').focus()
  await page.getByLabel('Cell A1').evaluate((input) => {
    const data = new DataTransfer()
    data.setData(
      'text/plain',
      'Item\tQuantity\tUnit price\tTotal\nTransport\t2\t90\t=B2*C2\nLunch\t12\t8\t=B3*C3\nEntry fee\t12\t4\t=B4*C4\nTotal\t\t\t=SUM(D2:D4)',
    )
    input.dispatchEvent(
      new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }),
    )
  })
  for (const addr of ['A1', 'B1', 'C1', 'D1', 'A5', 'D5']) {
    await page.locator('[data-cell="' + addr + '"]').click()
    await button('Bold').click()
    await button('Fill').click()
  }
  await waitSaved()
  await page.reload()
  await page.locator('[data-cell="D5"]').filter({ hasText: '324' }).waitFor()
  assert.equal(
    await page
      .locator('[data-cell="D5"]')
      .getAttribute('class')
      .then((v) => v.includes('both')),
    true,
  )
  await screenshot('sheets')
  await download('Excel', 'xlsx')
  await share(async () => {
    await viewer.locator('[data-cell="D5"]').filter({ hasText: '324' }).waitFor()
    assert((await viewer.getByLabel('Formula bar').isEditable()) === false)
  })
  await page.locator('.documents a').nth(2).waitFor()
  await screenshot('workspace')
  await page.setViewportSize({ width: 390, height: 844 })
  await screenshot('workspace-mobile')
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  assert.deepEqual(errors, [])
  console.log('PASS all file types and exports')
} catch (error) {
  console.log(
    (await page.locator('body').innerText()).slice(0, 650),
    (await viewer.locator('body').innerText()).slice(0, 260),
  )
  throw error
} finally {
  await browser.close()
}
