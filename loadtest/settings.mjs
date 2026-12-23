// Run only against a disposable test stack. Uses independent browser sessions.
import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'

const base = process.env.BASE_URL || 'http://127.0.0.1:3000'
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || undefined,
  timeout: 90000,
})
const username = 'writer_' + randomUUID().slice(0, 7)
const password = randomUUID()
const replacement = randomUUID()
const errors = []
const desktop = await browser.newContext({
  viewport: { width: 1366, height: 900 },
  colorScheme: 'light',
})
const page = await desktop.newPage()
page.setDefaultTimeout(60000)
page.on('pageerror', (e) => errors.push(e))
page.on('dialog', (d) => d.accept())
const button = (name) => page.getByRole('button', { name, exact: true })
const label = (name) => page.getByLabel(name, { exact: true })
const shot = async (key) => {
  if (process.env.SCREENSHOTS)
    await page.screenshot({ path: '../docs/' + key + '.png', fullPage: true })
}
async function api(ctx, path, method = 'GET', data = undefined, status = 200) {
  const res = await ctx.request.fetch(base + '/api' + path, {
    method,
    data,
    headers: { Origin: base },
    timeout: 90000,
  })
  assert.equal(res.status(), status, path + ' ' + res.status())
  if (status !== 204) return res.json()
}
const credentials = { username, password }
try {
  await api(desktop, '/register', 'POST', credentials)
  const second = await browser.newContext({
    userAgent: 'Mozilla/5.0 (iPhone) AppleWebKit/605.1.15 Version/17.0 Mobile Safari/604.1',
  })
  await api(second, '/login', 'POST', credentials)
  const stranger = await browser.newContext()
  await api(stranger, '/account', 'GET', undefined, 401)
  await api(stranger, '/register', 'POST', {
    username: 'other_' + randomUUID().slice(0, 7),
    password,
  })
  const sessions = await api(desktop, '/account/sessions')
  assert.equal(sessions.length, 2)
  const token = (await desktop.cookies()).find((c) => c.name === 'syncspace').value
  assert(!JSON.stringify(sessions).includes(token))
  await api(stranger, '/account/sessions/' + sessions[1].id, 'DELETE', undefined, 404)
  const current = await api(desktop, '/account')
  assert(!('hash' in current) && !('googleSub' in current))
  for (const field of [
    { email: 'broken' },
    { photo: 'data:text/html,bad' },
    { bio: 'a'.repeat(301) },
    { username: 'other' },
  ]) {
    await api(desktop, '/account/profile', 'PUT', { profile: field, version: 0 }, 400)
  }
  await page.goto(base)
  await page.getByRole('button', { name: /^Account settings for / }).click()
  await page.getByRole('link', { name: 'My Profile' }).click()
  await label('Display name').fill('Alex Harper')
  assert((await label('Username').isEditable()) === false)
  await label('Contact email').fill('alex@example.org')
  await label('Bio').fill(
    'Design student working on a community garden with the campus sustainability team.',
  )
  await page.locator('input[type="file"]').setInputFiles('../frontend/public/favicon.png')
  await button('Change photo').waitFor()
  await button('Save changes').click()
  await page.getByText('Profile saved', { exact: true }).waitFor()
  const saved = await api(second, '/account')
  assert(saved.profile.photo.startsWith('data:image/jpeg;base64,'))
  assert.equal(saved.profile.displayName, 'Alex Harper')
  assert.equal(saved.profile.email, 'alex@example.org')
  assert.equal((await api(stranger, '/account')).profile.bio, '')
  await api(second, '/account/profile', 'PUT', { version: 0, profile: { bio: 'stale edit' } }, 409)
  await page.reload()
  await button('Change photo').waitFor()
  assert.equal(await label('Display name').inputValue(), 'Alex Harper')
  await button('Remove photo').click()
  await button('Save changes').click()
  await page.getByText('Profile saved', { exact: true }).waitFor()
  assert.equal((await api(second, '/account')).profile.photo, '')
  await shot('profile')
  await label('Display name').fill('Unsaved')
  await button('Cancel').click()
  assert.equal(await label('Display name').inputValue(), 'Alex Harper')
  await page.setViewportSize({ width: 390, height: 844 })
  await shot('profile-mobile')
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  console.log(
    'PASS private profile, validation, avatar upload/removal, cross-device persistence, stale edit and mobile layout',
  )
  await page.getByRole('link', { name: 'Account & Security' }).click()
  await page.getByText('Safari on iPhone').waitFor()
  await button('Switch to dark mode').click()
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  await shot('security-mobile')
  await page.setViewportSize({ width: 1366, height: 900 })
  await shot('security')
  const shared = await api(second, '/documents', 'POST', { title: 'Session check', blocks: [] }, 201)
  const live = await second.newPage()
  await live.goto(base + '/docs/' + shared.roomId)
  await live.locator('.connection.live').waitFor()
  await button('Sign out').click()
  await page.getByText('Session signed out.').waitFor()
  await live.getByRole('alert').filter({ hasText: 'Session expired' }).waitFor()
  assert.equal(await live.locator('.body').count(), 0)
  await live.close()
  await api(second, '/me', 'GET', undefined, 401)
  await api(second, '/login', 'POST', credentials)
  await button('Change password').click()
  await label('Current password').fill('wrong-password')
  await label('New password').fill(replacement)
  await label('Confirm new password').fill('mismatch')
  await button('Change password').click()
  await page.getByText('The new passwords do not match.').waitFor()
  await label('Confirm new password').fill(replacement)
  await button('Change password').click()
  await page.getByText('Your current password is incorrect.').waitFor()
  await label('Current password').fill(password)
  await button('Change password').click()
  await page.getByText('Password changed.', { exact: false }).waitFor()
  assert.notEqual((await desktop.cookies()).find((c) => c.name === 'syncspace').value, token)
  await api(second, '/me', 'GET', undefined, 401)
  await api(second, '/login', 'POST', credentials, 401)
  await api(second, '/login', 'POST', { username, password: replacement })
  await button('Sign out of all devices').click()
  await button('Sign in').waitFor()
  await api(desktop, '/me', 'GET', undefined, 401)
  await api(second, '/me', 'GET', undefined, 401)
  await api(stranger, '/me')
  assert.deepEqual(errors, [])
  console.log(
    'PASS isolated active sessions, single revocation, password change, session rotation and global sign-out',
  )
} finally {
  await browser.close()
}
