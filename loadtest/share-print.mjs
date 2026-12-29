// Use a disposable local database. Creates one file and two accounts.
import { chromium } from 'playwright'
import { randomUUID } from 'node:crypto'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { mkdir, writeFile } from 'node:fs/promises'

const base = process.env.BASE_URL || 'http://127.0.0.1:3000'
const output = process.env.EXPORT_DIR
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined })
const errors = []
async function tab(width = 1280) {
  const page = await browser.newPage({ viewport: { width, height: 900 }, colorScheme: 'light' })
  page.setDefaultTimeout(45000)
  page.on('pageerror', (e) => errors.push(e))
  return page
}
const user = () => ({ username: 'test_' + randomUUID().slice(0, 8), password: randomUUID() })
const button = (p, name) => p.getByRole('button', { name, exact: true })
const label = (p, name) => p.getByLabel(name, { exact: true })
const live = (p) => p.locator('.connection.live').waitFor()
const saved = (p) => p.locator('.save.saved').waitFor()
const owner = await tab()
const guest = await tab(390)
const editor = await tab()
const call = async (p, path, opts = {}, status = 200) => {
  const result = await p.request.fetch(base + '/api' + path, {
    ...opts,
    headers: { Origin: base, ...opts.headers },
  })
  assert.equal(result.status(), status, path)
  return result.json()
}
async function printPage(p, file) {
  await p.evaluate(() => document.fonts.ready)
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
  if (file === 'long') await button(p, 'Print or save as PDF').click()
  else await p.keyboard.press('Control+p')
  const preview = await popup
  await p.waitForFunction(() => window.printedPDF)
  const data = await p.evaluate(() => window.printedPDF)
  const bytes = Buffer.from(data.split(',')[1], 'base64')
  assert.equal(bytes.subarray(0, 4).toString(), '%PDF')
  assert(bytes.includes('/Print'))
  await writeFile(join(output, file + '.pdf'), bytes)
  if (!preview.isClosed()) await preview.close()
  await p.bringToFront()
  await p.pdf({
    path: join(output, file + '-menu.pdf'),
    preferCSSPageSize: true,
    displayHeaderFooter: false,
  })
}
try {
  if (output) await mkdir(output, { recursive: true })
  await call(owner, '/register', { method: 'POST', data: user() })
  await owner.goto(base)
  await button(owner, 'Blank document').click()
  await live(owner)
  await owner.locator('#doc-title').fill('TEST FILE')
  await owner.locator('.body').click()
  await owner.keyboard.press('Control+i')
  await owner.keyboard.press('Control+u')
  await owner.keyboard.insertText('Hey there, this is a Lorem Ipsum check!!')
  await owner.locator('.body .italic.underline').waitFor()
  await saved(owner)
  if (output) {
    await printPage(owner, 'sample-print')
    const [download] = await Promise.all([
      owner.waitForEvent('download'),
      button(owner, 'Download PDF').click(),
    ])
    await download.saveAs(join(output, 'sample-export.pdf'))
  }
  const original = owner.url()
  const endpoint = '/documents/' + original.split('/').pop()
  await button(owner, 'Share').click()
  await button(owner, 'Create viewer link').click()
  const view = await label(owner, 'Viewer link').inputValue()
  await owner.getByLabel('Link expiration').selectOption('7')
  await button(owner, 'Create editor link').click()
  const edit = await label(owner, 'Editor link').inputValue()
  assert(view.startsWith(original + '#view=') && edit.startsWith(original + '#edit='))
  assert.notEqual(view.split('=')[1], edit.split('=')[1])
  const inventory = await call(owner, '/account/links')
  assert.equal(inventory.length, 2)
  assert(inventory.find((item) => item.role === 'editor').expires)
  assert(!inventory.find((item) => item.role === 'viewer').expires)
  for (const item of inventory)
    assert.equal(item.link, (item.role === 'editor' ? edit : view).split('=')[1])
  await owner.context().grantPermissions(['clipboard-read', 'clipboard-write'])
  await owner.bringToFront()
  for (const [role, url] of [
    ['viewer', view],
    ['editor', edit],
  ]) {
    await button(owner, 'Copy ' + role + ' link').click()
    await button(owner, 'Copied ' + role + ' link').waitFor()
    assert.equal(await owner.evaluate(() => navigator.clipboard.readText()), url)
  }
  if (output) {
    await owner.locator('.share-dialog').screenshot({ path: join(output, 'dialog.png') })
    await owner.setViewportSize({ width: 375, height: 812 })
    assert(await owner.locator('.share-dialog').evaluate((el) => el.scrollWidth <= el.clientWidth))
    await owner.setViewportSize({ width: 1280, height: 900 })
  }
  await guest.goto(view)
  await guest.locator('.body .italic').waitFor()
  assert.equal(await guest.locator('.body').getAttribute('contenteditable'), 'false')
  if (output) await printPage(guest, 'visitor')
  await editor.goto(edit)
  await button(editor, 'New here? Create an account').click()
  const account = user()
  await label(editor, 'Username').fill(account.username)
  await label(editor, 'Password').fill(account.password)
  await button(editor, 'Create account').click()
  await live(editor)
  assert.equal(await button(editor, 'Share').count(), 0)
  assert.equal(await button(editor, 'Comments').count(), 0)
  await call(editor, endpoint, {}, 404)
  await call(editor, endpoint, { headers: { 'X-SyncSpace-Edit': view.split('=')[1] } }, 404)
  await call(
    editor,
    endpoint + '/view',
    { method: 'POST', data: { token: edit.split('=')[1] } },
    404,
  )
  assert.deepEqual(await call(editor, '/account/links'), [])
  await editor.locator('.body').click()
  await editor.keyboard.press('Control+End')
  await editor.keyboard.insertText(' Live edit')
  await owner
    .locator('.body')
    .getByText(/Live edit/)
    .first()
    .waitFor()
  await saved(editor)
  await editor.reload()
  await live(editor)
  console.log(
    'PASS distinct links, clipboard, public viewer, signed-in editor, reconnect and saved changes',
  )
  owner.once('dialog', (d) => d.accept())
  await button(owner, 'Revoke editor link').click()
  await editor.getByRole('alert').filter({ hasText: 'revoked' }).waitFor()
  await guest.reload()
  await guest
    .locator('.body')
    .getByText(/Live edit/)
    .first()
    .waitFor()
  assert.equal((await call(owner, '/account/links')).length, 1)
  await button(owner, 'Create editor link').click()
  const next = await label(owner, 'Editor link').inputValue()
  assert.notEqual(next, edit)
  await editor.goto(next)
  await live(editor)
  owner.once('dialog', (d) => d.accept())
  await button(owner, 'Revoke viewer link').click()
  await button(owner, 'Create viewer link').waitFor()
  await guest.reload()
  await guest.getByRole('alert').filter({ hasText: 'revoked' }).waitFor()
  await live(editor)
  await owner.keyboard.press('Escape')
  console.log('PASS revoking either link preserves the other')
  if (output) {
    await owner.locator('.body').click()
    await owner.keyboard.press('Control+End')
    await owner.keyboard.press('Enter')
    await owner.keyboard.insertText(
      Array.from(
        { length: 130 },
        (_, i) => 'Line ' + (i + 1) + ' of a longer printed document.',
      ).join('\n'),
    )
    await owner
      .locator('.body')
      .getByText(/Line 130/)
      .first()
      .waitFor()
    await saved(owner)
    await printPage(owner, 'long')
  }
  assert.deepEqual(errors, [])
} catch (err) {
  if (output)
    for (const [i, p] of [owner, guest, editor].entries())
      await p.screenshot({ path: join(output, 'error' + i + '.png') })
  throw err
} finally {
  await browser.close()
}
