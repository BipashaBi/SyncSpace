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
  p.setDefaultTimeout(40000)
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
let sequence = 0
async function sample(format) {
  return owner.evaluate(
    ({ format, n }) => {
      const c = document.createElement('canvas')
      c.width = 320
      c.height = 200
      const ctx = c.getContext('2d')
      const colors = ['#0d719e', '#0c887a', '#445a86']
      const idx = n % 3
      ctx.fillStyle = ['#e3f3fb', '#e0f6f1', '#edf1fa'][idx]
      ctx.fillRect(0, 0, 320, 200)
      ctx.fillStyle = colors[idx]
      const levels = [
        [38, 49, 40, 72],
        [45, 56, 72, 78],
        [62, 85, 76, 92],
        [55, 62, 50, 57],
        [53, 58, 77, 51],
        [75, 62, 81, 90],
      ][n % 6]
      for (let j = 0; j < 4; j++) ctx.fillRect(30 + j * 70, 174 - levels[j], 46, levels[j])
      ctx.font = 'bold 22px Arial'
      ctx.fillText(n < 3 ? 'Walking' : 'Shuttle', 30, 43)
      const mime = 'image/' + format
      return c.toDataURL(mime).split(',')[1]
    },
    { format, n: sequence++ },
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
  if (output) await writeFile(join(output, 'page-print.pdf'), bytes)
  if (!preview.isClosed()) await preview.close()
  await p.bringToFront()
}
try {
  if (output) await mkdir(output, { recursive: true })
  owner.on('dialog', async (d) => {
    console.log('Alert', d.message())
    await d.dismiss()
  })
  await user(owner)
  await owner.goto(base)
  await click('Blank document')
  await owner.locator('.connection.live').waitFor()
  const body = owner.locator('.body')
  const title = owner.locator('#doc-title')
  const layout = async (label) => {
    await click('Page layout')
    await click(label)
  }
  const fill = async (name, str) => owner.getByLabel(name, { exact: true }).fill(str)
  const type = async (el, str) => {
    await el.click()
    await owner.keyboard.insertText(str)
  }
  await title.fill('Campus mobility')
  await title.press('Enter')
  await owner.keyboard.insertText('Travel to campus increased during the spring term.')
  await owner.keyboard.press('Enter')
  await click('Insert table')
  await click('3 rows by 3 columns')
  const cells = body.locator('td')
  for (const [i, label] of ['January', 'February', 'March'].entries())
    await type(body.locator('th').nth(i), label)
  await cells.first().click()
  const bytes = async (fmt) => Buffer.from(await sample(fmt === 'jpg' ? 'jpeg' : fmt), 'base64')
  async function choose(ext) {
    const picker = owner.waitForEvent('filechooser')
    await click('Insert image')
    await (
      await picker
    ).setFiles({ name: 'survey.' + ext, mimeType: 'image/' + ext, buffer: await bytes(ext) })
  }
  async function paste(cell, ext, immediate) {
    await cell.evaluate(
      (target, { ext, bytes, immediate }) => {
        // Deliberately paste in the same event turn as the new caret, before
        // selectionchange can update the editor's cached insertion position.
        if (immediate) window.getSelection().collapse(target.querySelector('p'), 0)
        const data = new DataTransfer()
        const file = new File(
          [Uint8Array.from(atob(bytes), (s) => s.charCodeAt(0))],
          'copied.' + ext,
          { type: 'image/' + ext },
        )
        data.items.add(file)
        document
          .querySelector('.body')
          .dispatchEvent(
            new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }),
          )
      },
      { ext, bytes: (await bytes(ext)).toString('base64'), immediate },
    )
  }
  for (const [i, ext] of ['jpg', 'png', 'jpeg', 'jpeg', 'jpg', 'png'].entries()) {
    const cell = cells.nth(i)
    if (i !== 2) await cell.click()
    if (i === 0 || i === 3 || i === 5) await choose(ext)
    else await paste(cell, ext, i === 2)
    await cell.locator('img').waitFor()
    await saved()
  }
  console.log('PASS PNG, JPG and JPEG from both picker and clipboard inside cells')
  await cells.first().locator('img').click()
  await owner.getByLabel('Image width').fill('72')
  await cells.first().locator('[data-width="72"]').waitFor()
  const handle = await cells.first().locator('.image-handle.se').boundingBox()
  await owner.mouse.move(handle.x + 12, handle.y + 12)
  await owner.mouse.down()
  await owner.mouse.move(handle.x + 34, handle.y + 24, { steps: 4 })
  await owner.mouse.up()
  const scaled = Number(await cells.first().locator('.doc-image').getAttribute('data-width'))
  assert(scaled > 76 && scaled < 100)
  await click('Finish editing image')
  await saved()
  await shot('table-images')
  await body.locator(':scope >p').last().click()
  await owner.keyboard.press('End')
  await click('Page layout')
  await shot('page-tools')
  await click('Two columns')
  const grid = body.locator('.page-grid').first()
  const panes = grid.locator('.page-pane')
  await type(
    panes.first().locator('p').first(),
    'More people walked to campus after the new crossing opened in February.',
  )
  await type(
    panes.nth(1).locator('p').first(),
    'The afternoon shuttle had the most passengers on rainy days.',
  )
  await saved()
  await body.locator(':scope >p').last().click()
  await layout('Section on next page')
  await body.locator('.section-break').waitFor()
  await type(body.locator(':scope >p').last(), 'Next steps')
  await layout('Right sidebar')
  await type(
    body.locator('.page-grid').last().locator('.page-pane').first().locator('p'),
    'Extend the evening shuttle service and improve cycle parking at the library.',
  )
  await type(
    body.locator('.page-grid').last().locator('.page-pane').last().locator('p'),
    'Priority area',
  )
  await body.locator(':scope >p').last().click()
  await layout('Callout box')
  await type(
    body.locator('.page-grid[data-layout=box] p'),
    'Pilot a later service for four weeks and review evening ridership each Friday.',
  )
  await saved()
  console.log('PASS editable columns, section break and sidebar')
  await layout('Cover page')
  await click('Accent')
  await fill('Cover title', 'Making campus easier to reach')
  await fill('Subtitle', 'A student travel survey')
  await fill('Author or date', 'Campus planning team')
  await click('Header & footer')
  await fill('Header', 'Research brief')
  await fill('Footer', 'Mobility study')
  await owner.getByLabel('Show page numbers').check()
  await click('Letterhead')
  await fill('Organisation or name', 'Student Council')
  await fill('Contact details', 'Planning and research')
  await click('Apply changes')
  await owner.locator('.cover-paper').waitFor()
  await saved()
  await owner.reload()
  await owner.locator('.connection.live').waitFor()
  await body.locator('td img').nth(5).waitFor()
  assert.equal(Number(await cells.first().locator('.doc-image').getAttribute('data-width')), scaled)
  assert.match(await body.innerText(), /Priority area/)
  assert.match(await owner.locator('.cover-paper').innerText(), /easier to reach/)
  assert.match(await owner.locator('.running-header').innerText(), /Student Council/)
  await shot('cover')
  await owner.locator('.body-paper').evaluate((el) => {
    const parent = el.closest('.scroll')
    parent.scrollTop += el.getBoundingClientRect().top - parent.getBoundingClientRect().top - 14
  })
  await shot('layout-document')
  console.log('PASS reload, image scaling, letterhead, cover and header')
  await click('Share')
  await click('Create viewer link')
  const view = await owner.getByLabel('Viewer link', { exact: true }).inputValue()
  await click('Close')
  const guest = await tab(360)
  await guest.goto(view)
  await guest.locator('.body td img').nth(5).waitFor()
  assert.equal(await guest.locator('.page-grid').count(), 3)
  assert.equal(await button(guest, 'Page layout').count(), 0)
  assert.equal(await guest.locator('body').evaluate((el) => el.scrollWidth <= innerWidth), true)
  assert.match(await guest.locator('.running-footer').innerText(), /Mobility study/)
  console.log('PASS view-only link and phone layout')
  const [pdf] = await Promise.all([owner.waitForEvent('download'), click('Download PDF')])
  if (output) await pdf.saveAs(join(output, 'page-layout.pdf'))
  const data = await readFile(await pdf.path())
  assert(data.includes(Buffer.from('/Subtype /Image')))
  assert(data.includes(Buffer.from('/Count 3')))
  await print(owner)
  console.log('PASS PDF and Ctrl+P')
  await owner.context().grantPermissions(['clipboard-read', 'clipboard-write'], { origin: base })
  await owner.bringToFront()
  await body.locator('th').first().click()
  await owner.keyboard.press('End')
  await owner.evaluate(
    async (bytes) => {
      const b = Uint8Array.from(atob(bytes), (c) => c.charCodeAt(0))
      await navigator.clipboard.write([
        new ClipboardItem({ 'image/png': new Blob([b], { type: 'image/png' }) }),
      ])
    },
    await sample('png'),
  )
  await owner.keyboard.press('Control+v')
  await body.locator('th img').first().waitFor()
  await saved()
  assert.match(await body.locator('th').first().innerText(), /January/)
  console.log('PASS native Ctrl+V in a populated header cell')
  await panes.first().locator('p').first().click()
  await layout('Three columns')
  await body.locator('.page-grid[data-layout=three]').waitFor()
  await saved()
  await body.locator('.page-grid[data-layout=three] p').first().click()
  await layout('One column')
  await body.locator('.page-grid[data-layout=three]').waitFor({ state: 'detached' })
  await saved()
  assert.match(await body.innerText(), /More people/)
  await layout('Letterhead')
  await owner.getByRole('combobox', { name: 'Logo', exact: true }).selectOption({ index: 1 })
  await click('Apply changes')
  await owner.locator('.running-header img').waitFor()
  await saved()
  await owner.reload()
  await owner.locator('.running-header img').waitFor()
  await body.locator('th img').first().waitFor()
  assert.match(await body.innerText(), /afternoon shuttle/)
  const [logoPDF] = await Promise.all([owner.waitForEvent('download'), click('Download PDF')])
  if (output) await logoPDF.saveAs(join(output, 'letterhead-logo.pdf'))
  assert((await readFile(await logoPDF.path())).includes(Buffer.from('/Subtype /Image')))
  console.log('PASS three columns, unwrap and letterhead logo after reload')
  await body.locator(':scope > p').last().click()
  await layout('Continuous section')
  await body.locator('[data-break=continuous]').waitFor()
  await body.locator('[data-break=continuous] button').click()
  await body.locator('[data-break=continuous]').waitFor({ state: 'detached' })
  await body.locator(':scope > p').last().click()
  await layout('Page break')
  await body.locator('[data-break=page]').waitFor()
  await saved()
  console.log('PASS inserting and removing breaks')
  assert.deepEqual(errors, [])
} catch (e) {
  console.log(
    await owner.locator('.notice, [role=alert]').allTextContents(),
    (
      await owner
        .locator('.body')
        .innerText({ timeout: 1000 })
        .catch(() => '')
    ).slice(0, 300),
  )
  await shot('page-failure')
  throw e
} finally {
  await browser.close()
}
