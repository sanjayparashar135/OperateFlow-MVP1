import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'

const BASE = 'http://127.0.0.1:5173'
const OUT = join(process.cwd(), 'tmp', 'build9-r4-browser')
mkdirSync(OUT, { recursive: true })

const browser = await chromium.launch({ headless: true })
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
const findings = []

try {
  await page.goto(BASE, { waitUntil: 'networkidle' })
  await page.getByRole('button', { name: /Solution Architect/i }).first().click()
  await page.waitForURL(/dashboard|architect/)

  await page.goto(`${BASE}/architect`, { waitUntil: 'networkidle' })
  await page.getByRole('button', { name: /^All/i }).click()
  await page.waitForTimeout(300)
  const queueText = await page.locator('main').innerText()
  findings.push({
    page: 'architect-queue-all',
    hasSuggestedCol: /Suggested/i.test(queueText),
    hasApprovedCol: /Approved/i.test(queueText),
    hasGoLive: /Go-live/i.test(queueText),
    rowCount: await page.locator('main table tbody tr').count(),
  })
  await page.screenshot({ path: join(OUT, 'architect-queue-all-1440x900.png') })

  const link = page.locator('main a[href^="/architect/"]').first()
  if (await link.count()) {
    await link.click()
    await page.waitForURL(/\/architect\//)

    // Requirements + conversation
    const reqTab = page.getByRole('tab', { name: /Requirements/i })
    if (await reqTab.count()) await reqTab.click()
    await page.waitForTimeout(300)
    const convBtn = page.getByRole('button', { name: /intake conversation/i })
    findings.push({ hasConversationButton: (await convBtn.count()) > 0 })
    if (await convBtn.count()) {
      await convBtn.click()
      await page.waitForTimeout(800)
      const drawer = page.getByRole('dialog').or(page.locator('aside').last())
      const text = await drawer.innerText()
      await page.screenshot({ path: join(OUT, 'intake-conversation-1440x900.png') })
      findings.push({
        page: 'conversation',
        opened: /Original intake conversation|No conversation available|Requester|Assistant/i.test(text),
        noSecrets: !/system prompt|OPENAI_API_KEY|api key/i.test(text),
      })
      await page.keyboard.press('Escape')
      const close = page.getByLabel('Close')
      if (await close.count()) await close.first().click()
    }

    const assessTab = page.getByRole('tab', { name: /Assessment/i })
    if (await assessTab.count()) await assessTab.click()
    await page.waitForTimeout(400)
    const assessText = await page.locator('main').innerText()
    await page.screenshot({ path: join(OUT, 'architect-assessment-1440x900.png') })
    findings.push({
      page: 'assessment',
      documentHeading: /AI-Assisted Assessment/i.test(assessText),
      floatArtifact: /\d+\.\d{5,}/.test(assessText),
      readonlyOrEditable:
        /Assessment finalized|Solution approach|Assumptions/i.test(assessText),
    })

    const estTab = page.getByRole('tab', { name: /Estimation/i })
    if (await estTab.count()) await estTab.click()
    await page.waitForTimeout(400)
    const estText = await page.locator('main').innerText()
    await page.screenshot({ path: join(OUT, 'architect-estimation-1440x900.png') })
    findings.push({
      page: 'estimation',
      hasSuggested: /Suggested/i.test(estText),
      hasReferenceOrPhase: /Reference|Phase|Approved|justification/i.test(estText),
      floatArtifact: /\d+\.\d{5,}/.test(estText),
    })
  }

  // Request detail overview + conversation as requester
  await page.goto(BASE, { waitUntil: 'networkidle' })
  await page.getByRole('button', { name: /Requester/i }).first().click()
  await page.waitForURL(/dashboard/)
  await page.goto(`${BASE}/requests`, { waitUntil: 'networkidle' })
  const submitted = page.locator('main a[href^="/requests/"]').filter({ hasText: /.+/ }).first()
  // Prefer a non-untitled if possible
  const viewLinks = page.locator('main table tbody tr')
  const n = await viewLinks.count()
  let openedDetail = false
  for (let i = 0; i < n; i += 1) {
    const rowText = await viewLinks.nth(i).innerText()
    if (/Estimation Complete|Assessment in Progress|Submitted/i.test(rowText)) {
      await viewLinks.nth(i).locator('a').first().click()
      openedDetail = true
      break
    }
  }
  if (!openedDetail && (await submitted.count())) {
    await submitted.click()
  }
  if (page.url().includes('/requests/')) {
    await page.waitForTimeout(500)
    const detailText = await page.locator('main').innerText()
    await page.screenshot({ path: join(OUT, 'request-detail-1440x900.png') })
    findings.push({
      page: 'request-detail',
      hasFacts: /Technology|Request type|Project code|Go-live|Requester/i.test(detailText),
      hasEffortSummary: /Suggested|Approved|Target Go-Live|Go-live/i.test(detailText),
      hasConversation: /intake conversation/i.test(detailText),
      floatArtifact: /\d+\.\d{5,}/.test(detailText),
    })
    const activity = page.getByRole('tab', { name: /Activity/i })
    if (await activity.count()) {
      await activity.click()
      await page.waitForTimeout(300)
      const actText = await page.locator('main').innerText()
      findings.push({
        page: 'activity',
        hasEvents: /submitted|approved|ServiceNow|Jira|Assessment/i.test(actText),
      })
    }
  }
} finally {
  await browser.close()
}

const failed = findings.filter(
  (f) =>
    f.floatArtifact ||
    f.opened === false ||
    f.hasSuggestedCol === false ||
    f.documentHeading === false ||
    f.hasFacts === false,
)
console.log(JSON.stringify({ findings, failedCount: failed.length, failed }, null, 2))
if (failed.length) process.exit(1)
