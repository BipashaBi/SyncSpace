// Creates an isolated account and sample files on a disposable test stack.
import { chromium } from 'playwright'
import { randomUUID } from 'node:crypto'
import { createRequire } from 'node:module'
import assert from 'node:assert/strict'

const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || undefined,
  timeout: 90000,
})
const base = process.env.BASE_URL || 'http://127.0.0.1:3000'
const page = await browser.newPage({ viewport: { width: 1366, height: 900 }, colorScheme: 'light' })
page.setDefaultTimeout(60000)
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
const button = (name) => page.getByRole('button', { name, exact: true })
await page.addInitScript({ path: createRequire(import.meta.url).resolve('axe-core/axe.min.js') })

async function check(name) {
  await page.evaluate(() => document.fonts.ready)
  const result = await page.evaluate(async () => {
    const { violations } = await window.axe.run(document, {
      runOnly: {
        type: 'tag',
        values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'],
      },
      resultTypes: ['violations'],
    })
    return violations.map(({ id, nodes }) => [
      id,
      nodes.length,
      nodes.slice(0, 2).map((n) => [n.target, n.failureSummary]),
    ])
  })
  if (result.length) errors.push(name)
  console.log(name, result.length ? JSON.stringify(result) : 'PASS')
}
try {
  await page.goto(base)
  await button('Sign in').waitFor()
  await check('Sign in')
  await button('New here? Create an account').click()
  await button('Switch to dark mode').click()
  await page.setViewportSize({ width: 375, height: 812 })
  await check('Mobile registration in dark mode')
  await button('Switch to light mode').click()
  await page.getByLabel('Username').fill('audit_' + randomUUID().slice(0, 8))
  await page.getByLabel('Password').fill(randomUUID())
  await button('Create account').click()
  await page.locator('.empty').waitFor()
  await check('Mobile workspace')
  await page.setViewportSize({ width: 1366, height: 900 })
  await check('Workspace')
  for (const item of ['Meeting notes', 'New presentation', 'New spreadsheet']) {
    await button(item).click()
    await page.locator('.connection.live').waitFor()
    await check(item)
    await button('SyncSpace – Back to documents').click()
  }
  await page.getByRole('button', { name: /^Account settings for / }).click()
  await page.getByRole('link', { name: 'My Profile' }).click()
  const nav = page.getByRole('navigation', { name: 'Settings' })
  for (const item of [
    'My Profile',
    'Account & Security',
    'Appearance',
    'Editor Preferences',
    'Notifications',
    'Privacy & Sharing',
    'Storage',
    'Accessibility',
    'Help & About',
  ]) {
    await nav.getByRole('link', { name: item, exact: true }).click()
    await page.getByRole('heading', { name: item, exact: true }).waitFor()
    await page.locator('.settings-card[role=status]').waitFor({ state: 'hidden' })
    await check(item)
  }
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
}
