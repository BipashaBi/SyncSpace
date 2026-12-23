import { chromium } from 'playwright'
import { randomUUID } from 'node:crypto'
import { strict as assert } from 'node:assert'

const base = process.env.BASE_URL || 'http://127.0.0.1:3000'
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || undefined,
  timeout: 90000,
})
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 950 } })
  const errors = []
  page.on('pageerror', (err) => errors.push(err))
  const button = (name) => page.getByRole('button', { name, exact: true })
  const screenshot = async (key) => {
    if (process.env.SCREENSHOTS) await page.screenshot({ path: '../docs/' + key + '.png' })
  }
  const username = 'writer_' + randomUUID().slice(0, 6)
  const password = randomUUID()
  const credentials = async () => {
    await page.getByLabel('Username').fill(username)
    await page.getByLabel('Password').fill(password)
  }
  await page.goto(base)
  await button('New here? Create an account').waitFor()
  await screenshot('signin')
  await button('New here? Create an account').click()
  await credentials()
  await button('Create account').click()
  await page.getByRole('button', { name: /^Account settings for / }).click()
  await button('Sign out').click()
  await credentials()
  await button('Sign in').click()
  await page.locator('.empty').waitFor()
  await screenshot('library')
  await button('Project proposal').click()
  await page.locator('.connection.live').waitFor()
  assert.equal(await page.locator('.body h2').count(), 4)
  await page.locator('#doc-title').fill('Campus garden proposal')
  const edit = async (index, text) => {
    await page.locator('.body p').nth(index).click()
    await page.keyboard.press('Home')
    await page.keyboard.press('Shift+End')
    await page.keyboard.insertText(text)
  }
  await edit(0, 'Student sustainability group  ·  Spring semester')
  await edit(
    1,
    'Turn the courtyard beside the library into a shared garden. Six raised beds will give students a place to grow herbs and vegetables between classes.',
  )
  await edit(2, 'Recruit 12 volunteers to care for the garden in pairs.')
  await button('Bulleted list').click()
  await page.keyboard.press('Enter')
  await page.keyboard.insertText('Host a planting workshop during orientation week.')
  await page.keyboard.press('Enter')
  await page.keyboard.insertText('Deliver the first harvest to the campus pantry in May.')
  await edit(
    2,
    'Start with the sunny half of the courtyard. The facilities team will check the water supply and leave the main path clear for wheelchair access.',
  )
  await edit(
    3,
    'Build the beds in February, sow the first seeds in March and review the planting plan after the first harvest.',
  )
  await page.locator('.save.saved').waitFor()
  await page.reload()
  await page.locator('.connection.live').waitFor()
  assert.equal(await page.locator('.body li').count(), 3)
  await page.mouse.move(600, 15)
  await screenshot('editor')
  await button('Share').click()
  await page.getByText('Share document', { exact: true }).waitFor()
  await screenshot('share')
  await page.keyboard.press('Escape')
  await page.setViewportSize({ width: 390, height: 844 })
  await page.locator('.outline').waitFor({ state: 'hidden' })
  await screenshot('phone')
  await page.setViewportSize({ width: 1280, height: 850 })
  await page.locator('.body p').first().click()
  await page.keyboard.press('Home')
  await page.keyboard.press('Shift+End')
  await button('Bold').click()
  await page.getByLabel('Font', { exact: true }).selectOption('Georgia')
  await page.locator('.save.saved').waitFor()
  await page.reload()
  await page.locator('.connection.live').waitFor()
  assert.ok((await page.locator('.body strong').first().getAttribute('style')).includes('Georgia'))
  const literal = '<b>Just text</b>'
  await page.locator('.body').click()
  await page.keyboard.press('Control+End')
  await page.evaluate((text) => {
    const data = new DataTransfer()
    data.setData('text/plain', text)
    data.setData('text/html', '<b>HTML</b>')
    document
      .querySelector('.body')
      .dispatchEvent(
        new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }),
      )
  }, literal)
  await page.getByText(literal, { exact: false }).first().waitFor()
  await page.locator('.save.saved').waitFor()
  await page.reload()
  await page.locator('.connection.live').waitFor()
  assert((await page.locator('.body').innerText()).includes(literal))
  assert.equal(await page.locator('.body b').count(), 0)
  assert.deepEqual(errors, [])
  console.log(
    'PASS registration, sign out, login, template, formatted lists, mobile layout, bold, font, plain-text paste and persistence',
  )
} finally {
  await browser.close()
}
