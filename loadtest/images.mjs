// Run against a disposable local database. Creates two accounts and a document.
import { chromium } from 'playwright'
import { randomUUID } from 'node:crypto'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { mkdir, readFile, writeFile } from 'node:fs/promises'

const base = process.env.BASE_URL || 'http://127.0.0.1:3000'
const output = process.env.EXPORT_DIR
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || undefined,
  timeout: 90000,
})
const errors = []
async function tab(width = 1366) {
  const p = await browser.newPage({ viewport: { width, height: 840 }, colorScheme: 'light' })
  p.setDefaultTimeout(45000)
  p.on('pageerror', (e) => {
    errors.push(e)
    console.error(e.stack)
  })
  return p
}
const owner = await tab()
const button = (page, name) => page.getByRole('button', { name, exact: true })
const click = (name) => button(owner, name).click()
const saved = () => owner.locator('.save.saved').waitFor()
const user = async (page) => {
  const req = await page.request.post(base + '/api/register', {
    headers: { Origin: base },
    data: { username: 'user_' + randomUUID().slice(0, 8), password: randomUUID() },
  })
  assert.equal(req.status(), 200)
}
const shot = async (name) => {
  if (output) await owner.screenshot({ path: join(output, name + '.png') })
}
const images = owner.locator('.body .doc-image img')
async function sample(format) {
  return owner.evaluate((format) => {
    const c = document.createElement('canvas')
    c.width = 320
    c.height = 200
    const ctx = c.getContext('2d')
    ctx.fillStyle = '#cdeefa'
    ctx.fillRect(0, 0, 320, 200)
    ctx.fillStyle = '#368bb5'
    ctx.fillRect(34, 94, 65, 106)
    ctx.fillRect(127, 68, 65, 132)
    ctx.fillRect(220, 23, 65, 177)
    const mime = 'image/' + format
    return c.toDataURL(mime).split(',')[1]
  }, format)
}
async function transfer(action, format) {
  await owner.locator('.body p').last().click()
  await owner.keyboard.press('End')
  await owner.evaluate(
    ({ action, format, bytes }) => {
      const mime = 'image/' + format
      const blob = Uint8Array.from(atob(bytes), (str) => str.charCodeAt(0))
      const data = new DataTransfer()
      data.items.add(new File([blob], action + '.' + format, { type: mime }))
      const el = document.querySelector('.body')
      const rect = el.querySelector('p:last-child').getBoundingClientRect()
      if (action === 'paste') {
        el.dispatchEvent(
          new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }),
        )
      } else {
        el.dispatchEvent(
          new DragEvent('drop', {
            clientX: rect.left + 3,
            clientY: rect.top + 2,
            dataTransfer: data,
            bubbles: true,
            cancelable: true,
          }),
        )
      }
    },
    { action, format, bytes: await sample(format) },
  )
}
async function print(p) {
  // Capture the real print blob without depending on a system PDF viewer.
  await p.evaluate(() => {
    const create = URL.createObjectURL.bind(URL)
    URL.createObjectURL = (blob) => {
      if (blob.type === 'application/pdf') {
        const reader = new FileReader()
        reader.onload = () => {
          window.printedPDF = reader.result
        }
        reader.readAsDataURL(blob)
      }
      return create(blob)
    }
    window.printedPDF = null
  })
  const popup = p.waitForEvent('popup')
  await p.keyboard.press('Control+p')
  const preview = await popup
  await p.waitForFunction(() => window.printedPDF)
  const data = await p.evaluate(() => window.printedPDF)
  const bytes = Buffer.from(data.split(',')[1], 'base64')
  assert.equal(bytes.subarray(0, 4).toString(), '%PDF')
  assert(bytes.includes('/Print'))
  assert(bytes.includes(Buffer.from('/Subtype /Image')))
  if (output) await writeFile(join(output, 'image-print.pdf'), bytes)
  if (!preview.isClosed()) await preview.close()
  await p.bringToFront()
}
try {
  if (output) await mkdir(output, { recursive: true })
  await user(owner)
  await owner.goto(base)
  await click('Blank document')
  await owner.locator('.connection.live').waitFor()
  await owner.locator('#doc-title').fill('Library visits')
  await owner.locator('#doc-title').press('Enter')
  await owner.keyboard.insertText('The student survey')
  await owner.keyboard.press('Enter')
  const path = base + '/api/documents/' + owner.url().split('/').pop() + '/attachments'
  const choose = owner.waitForEvent('filechooser')
  await click('Insert image')
  const response = owner.waitForResponse((r) => r.url().includes('inline=1'))
  await (
    await choose
  ).setFiles({
    name: 'picker.png',
    mimeType: 'image/png',
    buffer: Buffer.from(await sample('png'), 'base64'),
  })
  const upload = await response
  assert.equal(upload.status(), 201)
  const url = path + '/' + (await upload.json()).id
  await images.first().waitFor()
  await saved()
  await owner.keyboard.insertText(
    'Visits increased over the spring term. Our busiest days were in April and May before the final exams.',
  )
  await images.first().click()
  await click('Align image right')
  await click('Wrap text')
  await click('Image details')
  await owner.getByLabel('Caption', { exact: true }).fill('Weekly visits')
  await owner.getByLabel('Alternative text').fill('Three bars show increasing visits.')
  await click('Save details')
  const handle = owner.locator('.image-handle.sw')
  const bounds = await handle.boundingBox()
  const x = bounds.x + 12,
    y = bounds.y + 12
  await owner.mouse.move(x, y)
  await owner.mouse.down()
  await owner.mouse.move(x + 75, y - 30, { steps: 6 })
  await owner.mouse.up()
  await owner.waitForFunction(() => Number(document.querySelector('.doc-image').dataset.width) < 60)
  await saved()
  await shot('image')
  await owner.reload()
  await owner.locator('.connection.live').waitFor()
  await images.first().waitFor()
  assert.equal(await images.first().getAttribute('alt'), 'Three bars show increasing visits.')
  assert.equal(await owner.locator('figcaption').innerText(), 'Weekly visits')
  await owner.locator('.doc-image[data-align="right"][data-wrap="true"]').waitFor()
  assert.equal((await owner.request.delete(url, { headers: { Origin: base } })).status(), 409)
  console.log(
    'PASS inserting, resizing, wrapping, caption, alternative text, persistence and deletion guard',
  )
  const [pdf] = await Promise.all([owner.waitForEvent('download'), click('Download PDF')])
  const file = await readFile(await pdf.path())
  assert(file.includes(Buffer.from('/Subtype /Image')))
  if (output) await pdf.saveAs(join(output, 'images.pdf'))
  await print(owner)
  console.log('PASS PDF download and Ctrl+P with embedded image')
  await click('Share')
  await click('Create viewer link')
  const view = await owner.getByLabel('Viewer link', { exact: true }).inputValue()
  await click('Create editor link')
  const edit = await owner.getByLabel('Editor link', { exact: true }).inputValue()
  await click('Close')
  const guest = await tab(360)
  await guest.goto(view)
  await guest.locator('.body img').waitFor()
  assert.equal(await guest.locator('.body img').evaluate((n) => n.naturalWidth), 320)
  assert.equal(await button(guest, 'Insert image').count(), 0)
  assert.equal(await guest.locator('body').evaluate((el) => el.scrollWidth <= innerWidth), true)
  assert.equal((await guest.request.get(url)).status(), 404)
  const editor = await tab(360)
  await user(editor)
  await editor.goto(edit)
  await editor.locator('.connection.live').waitFor()
  await editor.locator('.body img').click()
  await button(editor, 'Align image center').click()
  await owner.locator('.doc-image[data-align="center"][data-wrap="false"]').waitFor()
  assert.equal(await editor.locator('body').evaluate((el) => el.scrollWidth <= innerWidth), true)
  if (output) await editor.screenshot({ path: join(output, 'mobile.png') })
  console.log('PASS mobile viewer and editor link, unauthorised access blocked and live alignment')
  await transfer('paste', 'jpeg')
  await images.nth(1).waitFor()
  await saved()
  await transfer('drop', 'png')
  await images.nth(2).waitFor()
  await saved()
  await editor.locator('.body img').nth(2).waitFor()
  await click('Attachments (3)')
  await click('Insert picker.png into document')
  await images.nth(3).waitFor()
  await saved()
  await images.last().click()
  await click('Remove image from page')
  await images.nth(3).waitFor({ state: 'detached' })
  await saved()
  await button(owner, 'Attachments (3)').waitFor()
  const invalid = await owner.request.post(path + '?name=fake.png&inline=1', {
    headers: { Origin: base, 'Content-Type': 'image/png' },
    data: '<svg></svg>',
  })
  assert.equal(invalid.status(), 400)
  console.log('PASS JPEG paste, PNG drop, reuse, removal and rejection of invalid image')
  assert.deepEqual(errors, [])
} catch (e) {
  console.error(
    await owner.locator('.notice, [role=alert]').allTextContents(),
    (
      await owner
        .locator('.body')
        .innerHTML({ timeout: 500 })
        .catch(() => '')
    ).slice(0, 320),
  )
  await shot('images-failure')
  throw e
} finally {
  await browser.close()
}
