import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'

const BASE = process.env.OF_APP_URL ?? 'http://127.0.0.1:5173'
const OUT = join(process.cwd(), 'tmp', 'build9-r3-browser')
mkdirSync(OUT, { recursive: true })

const browser = await chromium.launch({ headless: true })
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
const findings = []

try {
  await page.goto(BASE, { waitUntil: 'networkidle' })
  await page.getByRole('button', { name: /Requester/i }).first().click()
  await page.waitForURL('**/dashboard')

  await page.goto(`${BASE}/requests`, { waitUntil: 'networkidle' })
  const sn = page.locator('main button.of-mono-id, main button').filter({ hasText: /^INC|REQ|SN/i }).first()
  const snAlt = page.getByRole('button').filter({ hasText: /INC|OF-|SN-/i }).first()
  const snButton = (await sn.count()) ? sn : snAlt

  // Prefer any ServiceNow-looking link in the SN column by scanning buttons in table
  const snCandidate = page.locator('table button').filter({ hasText: /.+/ }).nth(0)
  const jiraCandidate = page.locator('table button').filter({ hasText: /-/ }).nth(1)

  // Open first integration-looking identifier in ServiceNow column if present
  const allButtons = page.locator('table tbody tr td button')
  const count = await allButtons.count()
  let opened = null
  for (let i = 0; i < count; i += 1) {
    const text = (await allButtons.nth(i).innerText()).trim()
    if (/^[A-Z]+[A-Z0-9-]*\d+/.test(text) || text.startsWith('INC') || text.includes('-')) {
      await allButtons.nth(i).click()
      opened = text
      break
    }
  }

  if (opened) {
    await page.waitForTimeout(600)
    const drawer = page.getByRole('dialog')
    const drawerText = (await drawer.count())
      ? await drawer.innerText()
      : await page.locator('aside').last().innerText()
    await page.screenshot({ path: join(OUT, 'integration-drawer-1440x900.png') })
    findings.push({
      opened,
      hasSimulated: /Simulated integration/i.test(drawerText),
      dumpsCamelCaseIds: /\brequestId\b|\bserviceNowId\b|\bestimationBreakdown\b/.test(drawerText),
      hasBusinessTitle: drawerText.split('\n').length > 3,
      sample: drawerText.slice(0, 500),
    })
    await page.keyboard.press('Escape')
    // close via button if still open
    const close = page.getByLabel('Close')
    if (await close.count()) await close.first().click()
  } else {
    findings.push({ skipped: 'no integration identifiers on requests list' })
  }

  // Architect assessment finalized / pending
  await page.goto(BASE, { waitUntil: 'networkidle' })
  await page.getByRole('button', { name: /Solution Architect/i }).first().click()
  await page.waitForURL(/dashboard|architect/)
  await page.goto(`${BASE}/architect`, { waitUntil: 'networkidle' })
  const architectText = await page.locator('main').innerText()
  findings.push({
    page: 'architect-queue',
    hasPriorityColumn: /\bPriority\b/.test(architectText),
    hasBusinessRequestType: /New development|Enhancement/.test(architectText),
    hasRawNEW: /(^|\n)NEW(\n|$)/.test(architectText),
  })
  await page.screenshot({ path: join(OUT, 'architect-queue-1440x900.png') })

  const firstProject = page.locator('main a[href^="/architect/"]').first()
  if (await firstProject.count()) {
    await firstProject.click()
    await page.waitForURL(/\/architect\//)
    const assessTab = page.getByRole('tab', { name: /Assessment/i })
    if (await assessTab.count()) await assessTab.click()
    await page.waitForTimeout(400)
    const assessText = await page.locator('main').innerText()
    const finalized = /Assessment finalized|finalized and read-only/i.test(assessText)
    findings.push({
      page: 'architect-assessment',
      finalized,
      contradictoryReview: finalized && /Review and refine the assessment before finalizing/i.test(assessText),
      hasReadonlyBlocks: await page.locator('.of-readonly').count(),
    })
    await page.screenshot({ path: join(OUT, 'architect-assessment-1440x900.png') })

    const estTab = page.getByRole('tab', { name: /Estimation/i })
    if (await estTab.count()) await estTab.click()
    await page.waitForTimeout(300)
    const estText = await page.locator('main').innerText()
    findings.push({
      page: 'architect-estimation',
      hasSuggestedOrApproved: /Suggested|Approved|effort/i.test(estText),
      hasReference: /Reference/i.test(estText),
    })
    await page.screenshot({ path: join(OUT, 'architect-estimation-1440x900.png') })
  }
} finally {
  await browser.close()
}

const failed = findings.filter((row) => {
  if (row.dumpsCamelCaseIds) return true
  if (row.hasPriorityColumn) return true
  if (row.contradictoryReview) return true
  if (row.hasSimulated === false) return true
  return false
})

console.log(JSON.stringify({ findings, failedCount: failed.length, failed }, null, 2))
if (failed.length) process.exit(1)
