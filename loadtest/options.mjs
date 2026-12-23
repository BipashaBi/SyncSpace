// Run against the disposable development stack. Creates accounts and files.
import { chromium } from 'playwright'
import { randomUUID } from 'node:crypto'
import assert from 'node:assert/strict'

const base = process.env.BASE_URL || 'http://127.0.0.1:3000'
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || undefined,
  timeout: 90000,
})
const ctx = await browser.newContext({ viewport: { width: 1366, height: 900 }, colorScheme: 'light' })
const credentials = { username: 'writer_' + randomUUID().slice(0, 7), password: randomUUID() }
const page = await ctx.newPage()
const errors = []
page.setDefaultTimeout(30000)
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
const path = '/account/options'
async function api(session, url = path, method = 'GET', data = undefined, status = 200) {
  const response = await session.request.fetch(base + '/api' + url, {
    method,
    data,
    headers: { Origin: base },
    timeout: 90000,
  })
  assert.equal(response.status(), status, url)
  return status === 204 ? undefined : response.json()
}
const go = async (name) => {
  await page.getByRole('link', { name, exact: true }).click()
  await page.getByRole('heading', { name, exact: true }).waitFor()
}
page.on('dialog', (d) => d.accept())
try {
  await api(ctx, '/register', 'POST', credentials)
  await api(ctx, '/account/profile', 'PUT', { version: 0, profile: { displayName: 'Alex Harper' } })
  const other = await browser.newContext()
  const username = 'reader_' + randomUUID().slice(0, 6)
  await api(other, '/register', 'POST', { username, password: randomUUID() })
  const create = async (kind, title) =>
    api(ctx, '/documents', 'POST', { title, kind, blocks: [] }, 201)
  const doc = await create('document', 'Community garden proposal')
  await create('presentation', 'Spring field study')
  await create('spreadsheet', 'Equipment budget')
  const file = '/documents/' + doc.roomId
  await page.goto(base)
  await page.getByRole('button', { name: /^Account settings for / }).click()
  await go('Privacy & Sharing')
  await saved()
  await select('Invitation permission', 'viewer')
  await select('Link expiration', '7')
  const token = await api(ctx, file + '/link', 'PUT', { enabled: true })
  await button('Refresh links').click()
  await button('Revoke').waitFor()
  const links = await api(ctx, '/account/links')
  assert.equal(links[0].link, token)
  assert(links[0].expires)
  assert.deepEqual(await api(other, '/account/links'), [])
  await shot('privacy')
  await button('Revoke').click()
  await button('Revoke').waitFor({ state: 'hidden' })
  await api(other, file + '/view', 'POST', { token }, 404)
  console.log('PASS private link inventory and revocation')
  await go('Storage')
  await page.getByText('Equipment budget', { exact: true }).waitFor()
  const sample = Buffer.from('Planting calendar')
  await page
    .locator('input[type=file]')
    .setInputFiles({ name: 'Field notes.txt', mimeType: 'text/plain', buffer: sample })
  await page.getByText('Field notes.txt', { exact: true }).waitFor()
  const inventory = await api(ctx, '/account/storage')
  const upload = inventory.find((f) => f.kind === 'upload')
  assert.equal(upload.bytes, sample.length)
  assert.deepEqual(await api(other, '/account/storage'), [])
  const url = '/account/uploads/' + upload.id
  await api(other, url, 'GET', undefined, 404)
  const original = await ctx.request.get(base + '/api' + url)
  assert.deepEqual(await original.body(), sample)
  await button('Move to trash').click()
  await button('Trash (1)').click()
  await button('Restore').click()
  await button('Files (3)').click()
  await page.getByText('Equipment budget', { exact: true }).waitFor()
  await shot('storage')
  await page.setViewportSize({ width: 390, height: 844 })
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  await shot('storage-mobile')
  await page.setViewportSize({ width: 1366, height: 900 })
  await page
    .getByText('Community garden proposal', { exact: true })
    .locator('xpath=../..')
    .getByRole('link', { name: 'Open' })
    .click()
  await page.locator('.connection.live').waitFor()
  await button('Share').click()
  await label('Access').waitFor()
  assert.equal(await label('Access').inputValue(), 'viewer')
  assert.equal(
    await page.getByRole('combobox', { name: 'Link expiration', exact: true }).inputValue(),
    '7',
  )
  await label('Username').fill(username)
  await button('Invite').click()
  await label('Access for ' + username).waitFor()
  await page.keyboard.press('Escape')
  assert.equal((await api(other, '/account/inbox')).items[0].type, 'invitations')
  await api(other, file + '/comments', 'POST', { text: 'viewer comment' }, 403)
  await button('Comments').click()
  await label('New comment').fill('Please review this section, @' + username)
  await button('Post comment').click()
  await page.getByText('Please review this section, @' + username, { exact: true }).waitFor()
  await button('Close comments').click()
  assert.equal((await api(other, '/account/inbox')).items[0].type, 'mentions')
  await api(ctx, file + '/comments', 'POST', { text: 'One more note' })
  assert.equal((await api(other, '/account/inbox')).items[0].type, 'comments')
  await api(ctx, file + '/access', 'PUT', { username, role: 'editor' })
  await api(other, file + '/comments', 'POST', { text: 'The planting plan looks good.' })
  await page.keyboard.press('Alt+Shift+f')
  await button('Exit focus').waitFor()
  await page.keyboard.press('Escape')
  await button('SyncSpace – Back to documents').click()
  await page.getByRole('button', { name: /^Account settings for / }).click()
  await go('Notifications')
  await button('Mark read').waitFor()
  await shot('notifications')
  await toggle('Comments')
  await button('Mark all as read').click()
  await button('Mark read').waitFor({ state: 'hidden' })
  await api(other, file + '/comments', 'POST', { text: 'Quiet update' })
  const inbox = await api(ctx, '/account/inbox')
  assert.equal(inbox.items.length, 1)
  assert(inbox.items[0].read)
  console.log(
    'PASS uploads, recovery, persistent sharing defaults, invitations, private comments, mentions, inbox and opt-out',
  )
  await go('Accessibility')
  await toggle('Higher contrast')
  assert.equal(await page.locator('html').getAttribute('data-contrast'), 'true')
  await toggle('Quick shortcuts')
  await shot('accessibility')
  await go('Help & About')
  await page.getByText('Create and edit', { exact: true }).click()
  assert.equal(
    await page.getByRole('link', { name: 'GitHub repository' }).getAttribute('href'),
    'https://github.com/BipashaBi/SyncSpace',
  )
  await shot('help')
  await page.getByRole('link', { name: 'Back to workspace' }).click()
  await page.keyboard.press('/')
  assert(!(await label('Search all files').evaluate((el) => el === document.activeElement)))
  await api(ctx, '/account/storage/files/' + doc.roomId + '/trash', 'POST', undefined, 204)
  await api(other, file + '/comments', 'GET', undefined, 404)
  await api(ctx, '/account/storage/files/' + doc.roomId + '/restore', 'POST', undefined, 204)
  await api(other, file, 'GET', undefined, 404)
  assert.deepEqual(errors, [])
  console.log('PASS shortcuts, contrast, help and private restore')
} catch (e) {
  console.error(
    page.url(),
    (
      await page
        .locator('body')
        .innerText()
        .catch(() => '')
    ).slice(0, 1000),
  )
  throw e
} finally {
  await browser.close()
}
