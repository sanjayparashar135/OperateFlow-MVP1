/**
 * Build 9 / Refinement 1 browser validation (Playwright).
 * Avoids finalizing or regenerating assessments on protected historical demo records.
 */
import { mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'

const APP_URL = process.env.APP_URL ?? 'http://127.0.0.1:5173'
const SCREEN_DIR =
  process.env.SCREEN_DIR ?? join(tmpdir(), 'operateflow-browser-screens')
mkdirSync(SCREEN_DIR, { recursive: true })
const VIEWPORTS = [
  { width: 1366, height: 768, name: '1366' },
  { width: 1440, height: 900, name: '1440' },
  { width: 1920, height: 1080, name: '1920' },
]

async function enterAs(page, personaPattern) {
  await page.goto(`${APP_URL}/`, { waitUntil: 'networkidle' })
  const select = page.locator('select').first()
  await select.waitFor({ timeout: 20000 })
  const options = await select.locator('option').allTextContents()
  const match = options.find((text) => personaPattern.test(text))
  if (!match) throw new Error(`Persona not found for ${personaPattern}`)
  await select.selectOption({ label: match.trim() })
  await page.getByRole('button', { name: /Enter Workspace/i }).click()
}

async function measureOverflow(page) {
  return page.evaluate(() => {
    const doc = document.documentElement
    return {
      scrollWidth: doc.scrollWidth,
      clientWidth: doc.clientWidth,
      overflow: doc.scrollWidth > doc.clientWidth + 1,
    }
  })
}

async function aboveFoldMetrics(page) {
  return page.evaluate(() => {
    const title = document.querySelector('h2')
    const suggested = Array.from(document.querySelectorAll('p')).find((node) =>
      /Suggested Effort/i.test(node.textContent ?? ''),
    )
    const tabs = document.querySelector('[role="tablist"]')
    const viewportHeight = window.innerHeight
    const inView = (el) => {
      if (!el) return false
      const rect = el.getBoundingClientRect()
      return rect.top >= 0 && rect.bottom <= viewportHeight + 4
    }
    return {
      titleVisible: inView(title),
      suggestedVisible: suggested ? inView(suggested) : false,
      tabsVisible: tabs ? inView(tabs) : false,
      titleText: title?.textContent?.trim() ?? null,
    }
  })
}

async function run() {
  const browser = await chromium.launch({ headless: true })
  const results = {
    pageErrors: [],
    consoleErrors: [],
    checks: {},
    viewports: {},
    aboveFold: {},
  }

  try {
    const page = await browser.newPage({ viewport: VIEWPORTS[1] })
    page.on('pageerror', (error) => results.pageErrors.push(error.message))
    page.on('console', (msg) => {
      if (msg.type() === 'error') results.consoleErrors.push(msg.text())
    })

    // Requester: polished submitted request detail
    await enterAs(page, /Alex Requester|requester/i)
    await page.waitForURL(/\/(dashboard|intake|requests)/, { timeout: 20000 })
    const pendingId = 'cmx296tda000qjo7ud35p0msb'
    await page.goto(`${APP_URL}/requests/${pendingId}`, {
      waitUntil: 'networkidle',
    })
    await page.waitForTimeout(1000)

    results.checks.requesterUsesBusinessTitle =
      (await page.locator('h2').first().textContent())?.trim().length > 0 &&
      !(await page.locator('h2').first().textContent())?.startsWith('OF-REQ-')
    results.checks.requesterSuggestedEffortVisible =
      (await page.getByText(/Suggested Effort/i).count()) > 0
    results.checks.requesterNoHistoricalAlgorithmCopy =
      (await page.getByText(/Indicative Historical Estimate/i).count()) === 0 &&
      (await page
        .getByText(/Based on \d+ previous finalized estimates/i)
        .count()) === 0 &&
      (await page.getByText(/Template v\d+/i).count()) === 0
    results.checks.requesterNoObsoleteIntakeGuidance =
      (await page
        .getByText(/Optional fields may remain unknown/i)
        .count()) === 0 &&
      (await page
        .getByText(/All information areas are optional/i)
        .count()) === 0
    results.checks.requesterHasOverviewTab =
      (await page.getByRole('tab', { name: 'Overview' }).count()) > 0
    results.checks.requesterHasEstimationTab =
      (await page.getByRole('tab', { name: 'Estimation' }).count()) > 0
    results.checks.requesterHasActivityTab =
      (await page.getByRole('tab', { name: 'Activity' }).count()) > 0
    results.checks.requesterProductDisclaimer =
      (await page
        .getByText(/Subject to architect approval|Awaiting Solution Architect/i)
        .count()) > 0

    await page.getByRole('tab', { name: 'Estimation' }).click()
    await page.waitForTimeout(300)
    results.checks.requesterEstimationTabWorks =
      (await page.getByText(/Suggested Effort|Approved Effort|Awaiting/i).count()) >
      0
    results.checks.requesterExplainsSuggestion =
      (await page
        .getByText(/assessed and approved in the past, the suggested effort/i)
        .count()) > 0 ||
      (await page.getByText(/No previously approved requests/i).count()) > 0
    results.checks.requesterNextStepGuidance =
      (await page
        .getByText(/Your Solution Architect will assess the specific requirements/i)
        .count()) > 0
    const refTable = page.locator('table', { hasText: 'Approved effort' })
    results.checks.requesterReferenceTable =
      (await refTable.count()) > 0
        ? (await refTable.first().locator('tbody tr').count()) > 0
        : 'no-references-for-request'
    results.checks.requesterReferenceKeysNotClickable =
      (await refTable.count()) > 0
        ? (await refTable.first().locator('button').count()) === 0
        : true
    results.checks.requesterNoAlgorithmTerms =
      (await page.getByText(/arithmetic|average of|semantic|AI-generated estimate/i).count()) ===
      0
    await page.screenshot({
      path: `${SCREEN_DIR}/requester-estimation-1440.png`,
      fullPage: false,
    })
    await page.getByRole('tab', { name: 'Activity' }).click()
    await page.waitForTimeout(300)
    results.checks.requesterActivityTabWorks =
      (await page
        .getByText(/Request activity|Request submitted|No recorded activity/i)
        .count()) > 0

    // Architect: queue + finalized workbench
    await page.goto(`${APP_URL}/`, { waitUntil: 'networkidle' })
    await enterAs(page, /solution architect|architect/i)
    await page.waitForURL(/\/(dashboard|architect|requests)/, { timeout: 20000 })
    await page.goto(`${APP_URL}/architect`, { waitUntil: 'networkidle' })
    results.checks.architectQueue =
      (await page.getByText(/Architect Workbench|Assessment queue|submitted/i).count()) >
        0 || (await page.locator('table').count()) > 0

    const finalizedLink = page
      .getByRole('link')
      .filter({ hasText: /Nightly Maximo|Workday|OF-REQ-00001|OF-REQ-00012/i })
      .first()
    if ((await finalizedLink.count()) > 0) {
      await finalizedLink.click()
      await page.waitForURL(/\/architect\//, { timeout: 15000 })
      await page.waitForTimeout(1500)

      results.checks.noHistoricalReferencePanel =
        (await page.getByText(/Historical Estimation Reference/i).count()) === 0
      results.checks.effortEstimationVisible =
        (await page.getByRole('tab', { name: 'Estimation' }).count()) > 0
      results.checks.aiAssistedAssessmentVisible =
        (await page.getByText(/AI-Assisted Assessment/i).count()) > 0
      results.checks.noAiSuggestedHoursLabel =
        (await page.getByText(/AI Suggested Hours/i).count()) === 0
      results.checks.noObsoleteRequirementsCopy =
        (await page
          .getByText(/Submitted technical details and acceptance criteria/i)
          .count()) === 0
      results.checks.noLargeFlowSidebar =
        (await page.getByText(/^Integration flows$/i).count()) === 0
      results.checks.workbenchTabsPresent =
        (await page.getByRole('tab', { name: 'Requirements' }).count()) > 0 &&
        (await page.getByRole('tab', { name: 'Assessment' }).count()) > 0 &&
        (await page.getByRole('tab', { name: 'Estimation' }).count()) > 0

      // Preserve editable state across tabs (finalized is read-only; still verify tab switch)
      await page.getByRole('tab', { name: 'Requirements' }).click()
      await page.waitForTimeout(200)
      results.checks.requirementsShowBusinessLogic =
        (await page.getByText(/Expected business logic/i).count()) > 0
      await page.getByRole('tab', { name: 'Assessment' }).click()
      await page.waitForTimeout(200)
      results.checks.assessmentFieldsVisible =
        (await page.getByText(/Solution approach/i).count()) > 0 &&
        (await page.getByText(/Assessment Notes/i).count()) > 0
      await page.getByRole('tab', { name: 'Estimation' }).click()
      await page.waitForTimeout(200)
      results.checks.estimationTableVisible =
        (await page.getByText(/Suggested Hours/i).count()) > 0 &&
        (await page.getByText(/Approved Hours|Architect Estimate/i).count()) > 0
      results.checks.estimationDetailsCollapsed =
        (await page.getByText(/Estimation Details/i).count()) > 0 &&
        (await page.getByText(/Historical average of the latest/i).count()) === 0
      results.checks.architectBasisVisible =
        (await page.getByText(/Basis for suggestion/i).count()) > 0
      await page.screenshot({
        path: `${SCREEN_DIR}/architect-estimation-1440.png`,
        fullPage: false,
      })
      await page.getByRole('button', { name: /Estimation Details/i }).click()
      await page.waitForTimeout(200)
      results.checks.estimationDetailsExpandable =
        (await page.getByText(/Historical average of the latest/i).count()) > 0
      results.checks.finalizedBadgeOrState =
        (await page.getByText(/finalized|Estimation Complete|Estimated|Approved Effort/i).count()) >
        0
      results.checks.noUseHistoricalAveragesLabel =
        (await page.getByText(/Use Historical Averages/i).count()) === 0
    } else {
      results.checks.noHistoricalReferencePanel = 'finalized-link-missing'
    }

    // Pending architect request: verify tab state preservation on editable draft
    const pendingArchitectId = 'cmx296tda000qjo7ud35p0msb'
    await page.goto(`${APP_URL}/architect/${pendingArchitectId}`, {
      waitUntil: 'networkidle',
    })
    await page.waitForTimeout(2000)
    const approach = page.locator('textarea').first()
    if ((await approach.count()) > 0 && (await approach.isEditable())) {
      const marker = `Refine1 tab preserve ${Date.now()}`
      await approach.fill(marker)
      await page.getByRole('tab', { name: 'Estimation' }).click()
      await page.waitForTimeout(200)
      await page.getByRole('tab', { name: 'Assessment' }).click()
      await page.waitForTimeout(200)
      const restored = await page.locator('textarea').first().inputValue()
      results.checks.tabSwitchPreservesUnsavedEdits = restored === marker
      // Clear local edit without saving to avoid mutating demo data
      await page.locator('textarea').first().fill('')
    } else {
      results.checks.tabSwitchPreservesUnsavedEdits =
        'editable-assessment-unavailable'
    }

    // Viewport + above-the-fold checks as requester, then architect
    await page.goto(`${APP_URL}/`, { waitUntil: 'networkidle' })
    await enterAs(page, /Alex Requester|requester/i)
    await page.waitForURL(/\/(dashboard|intake|requests)/, { timeout: 20000 })

    for (const viewport of VIEWPORTS) {
      await page.setViewportSize({
        width: viewport.width,
        height: viewport.height,
      })
      await page.goto(`${APP_URL}/requests/${pendingId}`, {
        waitUntil: 'networkidle',
      })
      await page.waitForTimeout(600)
      const requesterFold = await aboveFoldMetrics(page)
      const requesterOverflow = await measureOverflow(page)
      results.viewports[viewport.name] = {
        requester: requesterOverflow,
      }
      results.aboveFold[viewport.name] = {
        requester: requesterFold,
      }
    }

    await page.goto(`${APP_URL}/`, { waitUntil: 'networkidle' })
    await enterAs(page, /solution architect|architect/i)
    await page.waitForURL(/\/(dashboard|architect|requests)/, { timeout: 20000 })

    for (const viewport of VIEWPORTS) {
      await page.setViewportSize({
        width: viewport.width,
        height: viewport.height,
      })
      await page.goto(`${APP_URL}/architect/${pendingArchitectId}`, {
        waitUntil: 'networkidle',
      })
      await page.waitForTimeout(1500)
      const architectFold = await aboveFoldMetrics(page)
      const architectOverflow = await measureOverflow(page)
      results.viewports[viewport.name].architect = architectOverflow
      results.aboveFold[viewport.name].architect = architectFold
    }

    // Admin: RequestAssessmentAgent visible in prompt management
    await page.goto(`${APP_URL}/`, { waitUntil: 'networkidle' })
    await enterAs(page, /administrator/i)
    await page.waitForURL(/\/admin/, { timeout: 20000 })
    await page.goto(`${APP_URL}/admin/prompts`, { waitUntil: 'networkidle' })
    const agentSelect = page.locator('select').first()
    if ((await agentSelect.count()) > 0) {
      await agentSelect.selectOption('request_assessment').catch(() => undefined)
      await page.waitForTimeout(800)
    }
    results.checks.promptManagementShowsAssessmentAgent =
      (await page.getByText(/RequestAssessmentAgent|request_assessment|assessment-v1/i).count()) >
        0 ||
      ((await agentSelect.count()) > 0 &&
        (await agentSelect.locator('option[value="request_assessment"]').count()) >
          0)
  } finally {
    await browser.close()
  }

  console.log('BUILD9_BROWSER_VALIDATION_REPORT')
  console.log(JSON.stringify(results, null, 2))

  const aboveFoldFailed = Object.values(results.aboveFold).some(
    (entry) =>
      entry.requester?.titleVisible === false ||
      entry.requester?.suggestedVisible === false ||
      entry.requester?.tabsVisible === false ||
      entry.architect?.titleVisible === false ||
      entry.architect?.suggestedVisible === false ||
      entry.architect?.tabsVisible === false,
  )

  const failed =
    results.pageErrors.length > 0 ||
    results.checks.requesterNoHistoricalAlgorithmCopy === false ||
    results.checks.requesterNoObsoleteIntakeGuidance === false ||
    results.checks.noAiSuggestedHoursLabel === false ||
    results.checks.noObsoleteRequirementsCopy === false ||
    results.checks.tabSwitchPreservesUnsavedEdits === false ||
    aboveFoldFailed ||
    Object.values(results.viewports).some(
      (v) => v.requester?.overflow || v.architect?.overflow,
    )
  process.exit(failed ? 1 : 0)
}

run().catch((error) => {
  console.error(error)
  process.exit(1)
})
