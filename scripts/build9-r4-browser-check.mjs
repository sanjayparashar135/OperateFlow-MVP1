import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'

const BASE = process.env.OF_APP_URL ?? 'http://127.0.0.1:5173'
const OUT = join(process.cwd(), 'tmp', 'build9-r4-browser')
mkdirSync(OUT, { recursive: true })

const VIEWPORTS = [
  { name: '1366x768', width: 1366, height: 768 },
  { name: '1440x900', width: 1440, height: 900 },
  { name: '1920x1080', width: 1920, height: 1080 },
]

async function enterPersona(page, title) {
  await page.goto(BASE, { waitUntil: 'networkidle' })
  await page.getByRole('button', { name: new RegExp(title, 'i') }).first().click()
  await page.waitForURL(/dashboard|architect|admin|requests/, { timeout: 15000 })
}

async function overflow(page) {
  return page.evaluate(() => {
    const el = document.documentElement
    return {
      overflowX: el.scrollWidth > el.clientWidth + 1,
      scrollWidth: el.scrollWidth,
      clientWidth: el.clientWidth,
    }
  })
}

const results = []
const browser = await chromium.launch({ headless: true })

try {
  for (const vp of VIEWPORTS) {
    const context = await browser.newContext({
      viewport: { width: vp.width, height: vp.height },
    })
    const page = await context.newPage()

    // Requester dashboard
    await enterPersona(page, 'Requester')
    await page.goto(`${BASE}/dashboard`, { waitUntil: 'networkidle' })
    const requesterText = await page.locator('main').innerText()
    await page.screenshot({ path: join(OUT, `requester-dashboard-${vp.name}.png`) })
    results.push({
      viewport: vp.name,
      page: 'requester-dashboard',
      ...(await overflow(page)),
      hasIntakeCta: /Start Intelligent Intake|New request/i.test(requesterText),
      hasAwaiting: /Awaiting your input/i.test(requesterText),
      hasNotStarted: /Not started/i.test(requesterText),
      kpiHeavy: (requesterText.match(/Draft Requests|Submitted Requests|Pending Assessment/g) || []).length >= 3,
    })

    // Intake welcome
    await page.goto(`${BASE}/intake`, { waitUntil: 'networkidle' })
    const intakeText = await page.locator('main').innerText()
    await page.screenshot({ path: join(OUT, `intake-${vp.name}.png`) })
    results.push({
      viewport: vp.name,
      page: 'intake',
      ...(await overflow(page)),
      hasWelcome: /Start with a business need|Welcome/i.test(intakeText),
      hasStarters: /New system integration|Enhance an existing flow/i.test(intakeText),
      hasReviewSubmit: /Review & Submit/i.test(intakeText),
      hasFiveProgress: /of 5 areas addressed|details addressed/i.test(intakeText),
    })

    // Requests list
    await page.goto(`${BASE}/requests`, { waitUntil: 'networkidle' })
    const requestsText = await page.locator('main').innerText()
    await page.screenshot({ path: join(OUT, `requests-${vp.name}.png`) })
    results.push({
      viewport: vp.name,
      page: 'requests',
      ...(await overflow(page)),
      hasSort: /Sort:/i.test(requestsText),
      hasGoLive: /Go-live/i.test(requestsText),
      hasEffort: /Effort|Approved|Suggested/i.test(requestsText),
    })

    // Architect dashboard + queue
    await enterPersona(page, 'Solution Architect')
    await page.goto(`${BASE}/dashboard`, { waitUntil: 'networkidle' })
    const archDash = await page.locator('main').innerText()
    await page.screenshot({ path: join(OUT, `architect-dashboard-${vp.name}.png`) })
    results.push({
      viewport: vp.name,
      page: 'architect-dashboard',
      ...(await overflow(page)),
      hasNeeds: /Needs assessment/i.test(archDash),
      hasWorkbenchCta: /Open Architect Workbench/i.test(archDash),
    })

    await page.goto(`${BASE}/architect`, { waitUntil: 'networkidle' })
    const queueText = await page.locator('main').innerText()
    await page.screenshot({ path: join(OUT, `architect-queue-${vp.name}.png`) })
    results.push({
      viewport: vp.name,
      page: 'architect-queue',
      ...(await overflow(page)),
      hasCategories:
        /Needs Assessment/i.test(queueText) &&
        /In Progress/i.test(queueText) &&
        /Completed/i.test(queueText),
      hasSuggested: /Suggested/i.test(queueText),
      noPriority: !/\bPriority\b/.test(queueText),
    })

    const project = page.locator('main a[href^="/architect/"]').first()
    if (await project.count()) {
      await project.click()
      await page.waitForURL(/\/architect\//)
      const assessTab = page.getByRole('tab', { name: /Assessment/i })
      if (await assessTab.count()) await assessTab.click()
      await page.waitForTimeout(400)
      const assessText = await page.locator('main').innerText()
      const floatArtifact = /\d+\.\d{5,}/.test(assessText)
      await page.screenshot({ path: join(OUT, `architect-assessment-${vp.name}.png`) })
      results.push({
        viewport: vp.name,
        page: 'architect-assessment',
        ...(await overflow(page)),
        hasDocumentHeading: /AI-Assisted Assessment/i.test(assessText),
        floatArtifact,
      })

      const reqTab = page.getByRole('tab', { name: /Requirements/i })
      if (await reqTab.count()) await reqTab.click()
      await page.waitForTimeout(300)
      const convBtn = page.getByRole('button', { name: /intake conversation/i })
      if (await convBtn.count()) {
        await convBtn.click()
        await page.waitForTimeout(700)
        const drawerText = await page.getByRole('dialog').innerText().catch(async () => page.locator('aside').last().innerText())
        await page.screenshot({ path: join(OUT, `intake-conversation-${vp.name}.png`) })
        results.push({
          viewport: vp.name,
          page: 'intake-conversation',
          opened: /Original intake conversation|No conversation available|Requester|Assistant/i.test(drawerText),
          noSystemPrompt: !/system prompt|OPENAI|api key/i.test(drawerText),
        })
        await page.keyboard.press('Escape')
      }

      const estTab = page.getByRole('tab', { name: /Estimation/i })
      if (await estTab.count()) {
        await estTab.click()
        await page.waitForTimeout(300)
        const estText = await page.locator('main').innerText()
        results.push({
          viewport: vp.name,
          page: 'estimation-preserved',
          hasSuggested: /Suggested/i.test(estText),
          hasApprovedOrEffort: /Approved|effort|Phase/i.test(estText),
          floatArtifact: /\d+\.\d{5,}/.test(estText),
        })
      }
    }

    // Delivery persona dashboard
    await enterPersona(page, 'Project Manager')
    await page.goto(`${BASE}/dashboard`, { waitUntil: 'networkidle' })
    const pmText = await page.locator('main').innerText()
    results.push({
      viewport: vp.name,
      page: 'pm-dashboard',
      ...(await overflow(page)),
      hasApprovedOrAssessment: /Recently approved|Undergoing assessment/i.test(pmText),
    })

    await context.close()
  }
} finally {
  await browser.close()
}

const failed = results.filter((row) => {
  if (row.overflowX) return true
  if (row.page === 'requester-dashboard' && (!row.hasIntakeCta || row.kpiHeavy)) return true
  if (row.page === 'intake' && (!row.hasWelcome || !row.hasReviewSubmit)) return true
  if (row.page === 'architect-queue' && !row.hasCategories) return true
  if (row.floatArtifact) return true
  if (row.page === 'intake-conversation' && row.opened === false) return true
  return false
})

console.log(JSON.stringify({ outDir: OUT, results, failedCount: failed.length, failed }, null, 2))
if (failed.length) process.exit(1)
