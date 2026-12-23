// Use a fresh browser profile per run, with Lighthouse's standard throttling.
import { spawnSync } from 'node:child_process'
import { mkdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { resolve } from 'node:path'
import { ReportUtils } from 'lighthouse/report/renderer/report-utils.js'

function displayScore(category) {
  if (category.categoryScoreDisplayMode === 'fraction') {
    const { numPassed, numPassableAudits } = ReportUtils.calculateCategoryFraction(category)
    return numPassed + '/' + numPassableAudits
  }
  return category.score === null ? 'Unavailable' : Math.round(category.score * 100)
}

const url = new URL(process.env.BASE_URL || 'http://localhost:3000')
if (
  url.pathname !== '/' ||
  url.search ||
  url.hash ||
  url.username ||
  url.password ||
  !['https:', 'http:'].includes(url.protocol)
) {
  throw Error('BASE_URL must be the workspace origin without a file path or access token.')
}
const directory = resolve(process.env.REPORT_DIR || 'reports')
mkdirSync(directory, { recursive: true })
const cli = fileURLToPath(import.meta.resolve('lighthouse/cli/index.js'))
const scores = {}
for (const device of ['mobile', 'desktop']) {
  const output = resolve(directory, device)
  const { status, error } = spawnSync(
    process.execPath,
    [
      cli,
      url.href,
      ...(device === 'desktop' ? ['--preset=desktop'] : []),
      '--only-categories=performance,accessibility,best-practices,seo,agentic-browsing',
      '--output=html',
      '--output=json',
      '--output-path=' + output,
      '--chrome-flags=' + (process.env.CHROME_FLAGS || '--headless'),
      '--quiet',
    ],
    { stdio: 'inherit' },
  )
  if (error || status !== 0) throw error || Error('Lighthouse failed on ' + device)
  const report = JSON.parse(readFileSync(output + '.report.json', 'utf8'))
  if (report.runtimeError || report.finalDisplayedUrl !== url.href) {
    throw Error(
      report.runtimeError?.message || 'Unexpected redirect to ' + report.finalDisplayedUrl,
    )
  }
  const { categories } = ReportUtils.prepareReportResult(report)
  scores[device] = Object.fromEntries(
    Object.entries(categories).map(([name, category]) => [name, displayScore(category)]),
  )
  const required = ['agent-accessibility-tree', 'cumulative-layout-shift', 'llms-txt', 'ard-schema']
  for (const id of required) {
    const result = report.audits[id]
    if (result?.score == null || !ReportUtils.showAsPassed(result)) {
      console.error(device + ' failed Agentic Browsing audit: ' + id)
      process.exitCode = 1
    }
  }
  for (const warning of report.runWarnings) console.warn(warning)
  console.log(output + '.report.html')
}
console.table(scores)
