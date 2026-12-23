// Run against a disposable local stack. Each context has distinct cookies and storage.
import { chromium } from 'playwright'
import { strict as assert } from 'node:assert'
import { setTimeout as sleep } from 'node:timers/promises'
import { randomUUID } from 'node:crypto'

const base = process.env.BASE_URL || 'http://127.0.0.1:3000'
const delay = Number(process.env.OFFLINE_MS ?? 30000)
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || undefined,
  timeout: 90000,
})
const pages = [],
  errors = []
const runId = randomUUID().slice(0, 8)
const button = (page, name) => page.getByRole('button', { name, exact: true })
const body = (page) => page.locator('.body')
const saved = (page) => page.locator('.save.saved').waitFor({ state: 'attached' })
const ready = (page) => page.locator('.connection.live').waitFor()
const value = (page) => body(page).innerText()
async function user(index) {
  const context = await browser.newContext()
  const name = 'student' + index + '_' + runId
  const res = await context.request.post(base + '/api/register', {
    timeout: 90000,
    headers: { Origin: base },
    data: { username: name, password: randomUUID() },
  })
  assert.equal(res.status(), 200)
  const page = await context.newPage()
  page.setDefaultTimeout(60000)
  page.on('pageerror', (e) => errors.push(e))
  pages.push(page)
  return { name, page }
}
async function end(page) {
  await body(page).click()
  await page.keyboard.press('Control+End')
}
async function contains(page, token) {
  await page.waitForFunction((t) => document.querySelector('.body')?.innerText.includes(t), token)
}
async function insert(page, token) {
  await end(page)
  await page.keyboard.insertText(token)
  await contains(page, token)
}
async function consistent(clients, tokens) {
  for (const page of clients) {
    for (const token of tokens) await contains(page, token)
    await saved(page)
  }
  const texts = await Promise.all(clients.map(value))
  for (const text of texts) {
    assert.equal(text, texts[0])
    for (const token of tokens)
      assert.equal(text.split(token).length - 1, 1, 'missing or repeated ' + token)
  }
  return texts[0]
}
try {
  const { page: a } = await user(1),
    { name: second, page: b } = await user(2),
    { name: third, page: c } = await user(3)
  await a.goto(base)
  await button(a, 'Blank document').click()
  await ready(a)
  const url = a.url()
  await a.locator('#doc-title').fill('Concurrent notes')
  await insert(a, 'Shared line.')
  await saved(a)
  await button(a, 'Share').click()
  for (const name of [second, third]) {
    await a.getByLabel('Username').fill(name)
    await button(a, 'Invite').click()
    await a.getByLabel('Access for ' + name).waitFor()
  }
  await a.keyboard.press('Escape')
  await Promise.all(
    [b, c].map(async (p) => {
      await p.goto(url)
      await ready(p)
      await contains(p, 'Shared line.')
    }),
  )
  console.log('Three accounts opened the same private document.')
  const tokens = ['Shared line.', ' [blue]', ' [red]', ' [green]']
  await Promise.all(pages.map(end))
  await Promise.all(pages.map((p, i) => p.keyboard.insertText(tokens[i + 1])))
  const first = await consistent(pages, tokens)
  assert.equal(first.length, tokens.join('').length)
  console.log('Same-line insertions converged:', JSON.stringify(first))

  await b.context().setOffline(true)
  await b.locator('.offline-note').waitFor()
  const start = Date.now()
  const offline = ' Offline paragraph survives.'
  await end(b)
  await b.keyboard.press('Enter')
  await b.keyboard.insertText(offline)
  await contains(b, offline.trim())
  const online = ' Online edits survive.'
  await insert(c, online)
  await contains(a, online)
  await sleep(Math.max(0, delay - (Date.now() - start)))
  await b.context().setOffline(false)
  await ready(b)
  tokens.push(online.trim(), offline.trim())
  const result = await consistent(pages, tokens)
  console.log('Offline merge after', Date.now() - start, 'ms:', JSON.stringify(result))
  await Promise.all(
    pages.map(async (p) => {
      await p.reload()
      await ready(p)
    }),
  )
  assert.equal(await consistent(pages, tokens), result)
  console.log('All three reloaded documents exactly match.')

  // Reload after an offline edit, before a server acknowledgement.
  await b.context().setOffline(true)
  await b.locator('.offline-note').waitFor()
  await insert(b, ' Recovered from storage.')
  await b.waitForFunction(async () => {
    const db = await new Promise((resolve) => {
      const r = indexedDB.open('syncspace-outbox')
      r.onsuccess = () => resolve(r.result)
    })
    try {
      return await new Promise((resolve) => {
        const r = db.transaction('updates').objectStore('updates').count()
        r.onsuccess = () => resolve(r.result > 0)
      })
    } finally {
      db.close()
    }
  })
  await b.goto('about:blank')
  await b.context().setOffline(false)
  await b.goto(url)
  await ready(b)
  tokens.push('Recovered from storage.')
  await consistent(pages, tokens)
  console.log('Browser outbox survived leaving and reopening the document.')

  await button(a, 'Share').click()
  await a.getByLabel('Access for ' + third).selectOption('viewer')
  await c.getByText('View only', { exact: true }).waitFor()
  assert.equal(await body(c).getAttribute('contenteditable'), 'false')
  await a.getByLabel('Access for ' + third).selectOption('remove')
  await c.getByText(/document is private/).waitFor()
  await c.reload()
  await c.getByText(/document is private/).waitFor()
  assert.equal(await body(c).count(), 0)
  console.log('Live downgrade, revocation and denied reopen passed.')
  assert.deepEqual(errors, [])
} catch (err) {
  for (const page of pages)
    console.error(
      page.url(),
      (
        await page
          .locator('body')
          .innerText({ timeout: 3000 })
          .catch(() => '')
      ).slice(-550),
    )
  console.error(errors)
  throw err
} finally {
  await browser.close()
}
