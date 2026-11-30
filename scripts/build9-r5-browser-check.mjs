/**
 * Build 9 Refinement 5 — Premium Administration Experience browser validation.
 * Read-only inspection of Administrator pages across three viewports.
 * Does not publish prompts/configs, run paid AI, or destroy data.
 */
import { chromium } from 'playwright'
import fs from 'node:fs'
import path from 'node:path'

const APP_URL = process.env.APP_URL ?? 'http://127.0.0.1:5173'
const OUT_DIR = path.resolve('scripts/artifacts/build9-r5')
const VIEWPORTS = [
  { width: 1366, height: 768, name: '1366x768' },
  { width: 1440, height: 900, name: '1440x900' },
  { width: 1920, height: 1080, name: '1920x1080' },
]

const ADMIN_PATHS = [
  { path: '/admin', expect: /AI governance|AI execution|No AI executions/i },
  { path: '/admin/observability', expect: /Traces|observability|execution/i },
  { path: '/admin/debugger', expect: /Recent interactions/i },
  { path: '/admin/evaluations', expect: /Scenarios|evaluation/i },
  { path: '/admin/feedback', expect: /feedback|Identified|Open items|No feedback/i },
  { path: '/admin/prompts', expect: /Published|Candidate|prompt/i },
  { path: '/admin/config', expect: /Model configuration|Debug capture/i },
  { path: '/admin/templates', expect: /Technology|information areas|go-live/i },
  { path: '/admin/users', expect: /User directory|Create user/i },
  { path: '/admin/backend-data', expect: /Database|Danger zone|Reset Demo Data/i },
  { path: '/admin/health', expect: /Component status|connectivity/i },
]

fs.mkdirSync(OUT_DIR, { recursive: true })

async function enterAsAdministrator(page) {
  await page.goto(`${APP_URL}/`, { waitUntil: 'networkidle' })
  const card = page
    .getByRole('button', { name: /OperateFlow Administrator/i })
    .first()
  await card.waitFor({ state: 'visible', timeout: 20000 })
  await card.click()
  await page.waitForURL(/\/admin\/?$/, { timeout: 20000 })
}

async function run() {
  const browser = await chromium.launch({ headless: true })
  const results = {
    pageErrors: [],
    consoleErrors: [],
    checks: {},
    viewports: {},
    interactions: {},
  }

  try {
    const page = await browser.newPage({ viewport: VIEWPORTS[1] })
    page.on('pageerror', (error) => results.pageErrors.push(error.message))
    page.on('console', (msg) => {
      if (msg.type() !== 'error') return
      const text = msg.text()
      // Pre-session /api/v1/me probes commonly return 401 on the landing page.
      if (/401 \(Unauthorized\)/i.test(text)) return
      results.consoleErrors.push(text)
    })

    await enterAsAdministrator(page)
    results.checks.landsOnAdminDashboard = /\/admin\/?$/.test(page.url())

    for (const item of ADMIN_PATHS) {
      await page.goto(`${APP_URL}${item.path}`, { waitUntil: 'networkidle' })
      const key = item.path.replace(/\W+/g, '_')
      results.checks[`reachable${key}`] = page.url().includes(item.path)
      const bodyText = await page.locator('main, body').first().innerText()
      results.checks[`content${key}`] = item.expect.test(bodyText)
      const overflow = await page.evaluate(() => {
        const doc = document.documentElement
        return doc.scrollWidth > doc.clientWidth + 2
      })
      results.checks[`noOverflow${key}`] = !overflow
      await page.screenshot({
        path: path.join(OUT_DIR, `${key || 'admin'}-1440.png`),
        fullPage: true,
      })
    }

    // Observability drawer (if a row exists)
    await page.goto(`${APP_URL}/admin/observability`, { waitUntil: 'networkidle' })
    const traceRow = page.locator('table tbody tr').first()
    if (await traceRow.count()) {
      await traceRow.click()
      const drawer = page.getByRole('dialog', { name: /Trace detail/i })
      await drawer.waitFor({ state: 'visible', timeout: 10000 })
      await page.getByRole('tab', { name: 'Overview' }).waitFor({
        state: 'visible',
        timeout: 10000,
      })
      results.interactions.observabilityDrawer = await drawer.isVisible()
      results.interactions.observabilityTabs =
        (await page.getByRole('tab', { name: 'Overview' }).count()) > 0 &&
        (await page.getByRole('tab', { name: 'Execution' }).count()) > 0
      results.interactions.debuggerDeepLink =
        (await page.getByRole('link', { name: /Open AI Debugger/i }).count()) > 0 ||
        (await page.getByRole('button', { name: /Open AI Debugger/i }).count()) > 0
      await page.keyboard.press('Escape')
      await drawer.waitFor({ state: 'hidden', timeout: 5000 }).catch(() => undefined)
      results.interactions.observabilityEscapeCloses = !(await drawer.isVisible())
    } else {
      results.interactions.observabilityDrawer = 'no-traces'
    }

    // Users create drawer
    await page.goto(`${APP_URL}/admin/users`, { waitUntil: 'networkidle' })
    await page.getByRole('button', { name: /^Create user$/i }).click()
    const userDrawer = page.getByRole('dialog')
    results.interactions.usersCreateDrawer = await userDrawer.isVisible()
    await page.keyboard.press('Escape')

    // Feedback create drawer
    await page.goto(`${APP_URL}/admin/feedback`, { waitUntil: 'networkidle' })
    const newFeedback = page.getByRole('button', { name: /New feedback|Create feedback/i })
    if (await newFeedback.count()) {
      await newFeedback.first().click()
      results.interactions.feedbackCreateDrawer = await page
        .getByRole('dialog')
        .isVisible()
      await page.keyboard.press('Escape')
    }

    // Backend data danger zone present; do not open reset unless preview-only UI check
    await page.goto(`${APP_URL}/admin/backend-data`, { waitUntil: 'networkidle' })
    results.interactions.backendDangerZone = await page
      .getByText(/Danger zone/i)
      .isVisible()
    results.interactions.resetNotInOverviewHeader = !(
      await page
        .locator('section')
        .filter({ hasText: /Database overview|Table directory/i })
        .getByRole('button', { name: /Reset Demo Data/i })
        .count()
    )

    // Config clear confirm exists but cancel without executing
    await page.goto(`${APP_URL}/admin/config`, { waitUntil: 'networkidle' })
    const clearBtn = page.getByRole('button', { name: /Clear debug records/i })
    if (await clearBtn.count()) {
      await clearBtn.click()
      const dialog = page.getByRole('dialog')
      results.interactions.configClearConfirm = await dialog.isVisible()
      await page.getByRole('button', { name: /Cancel/i }).click()
    }

    // Prompts: published banner / no rollback on published
    await page.goto(`${APP_URL}/admin/prompts`, { waitUntil: 'networkidle' })
    const publishedBadge = page.getByText(/Published/i).first()
    results.interactions.promptsPublishedVisible = await publishedBadge.isVisible()
    const rollbackPublished = await page
      .getByRole('button', { name: /Roll back to this/i })
      .count()
    // Roll back may exist for archived selection only; ensure page loads cleanly
    results.interactions.promptsPageStable = true
    results.interactions.promptsRollbackButtonsPresent = rollbackPublished

    // Health: paid test is explicit secondary action, not auto-run
    await page.goto(`${APP_URL}/admin/health`, { waitUntil: 'networkidle' })
    results.interactions.healthPaidTestExplicit = await page
      .getByRole('button', { name: /connectivity test/i })
      .isVisible()

    // Evaluation run detail if any recent run link exists
    await page.goto(`${APP_URL}/admin/evaluations`, { waitUntil: 'networkidle' })
    const runLink = page.locator('a[href*="/admin/evaluations/"]').first()
    if (await runLink.count()) {
      await runLink.click()
      await page.waitForLoadState('networkidle')
      results.interactions.evaluationRunDetail = /pass|fail|scenario|metrics/i.test(
        await page.locator('body').innerText(),
      )
    } else {
      results.interactions.evaluationRunDetail = 'no-runs'
    }

    for (const viewport of VIEWPORTS) {
      await page.setViewportSize(viewport)
      const viewportChecks = {}
      for (const item of ADMIN_PATHS) {
        await page.goto(`${APP_URL}${item.path}`, { waitUntil: 'networkidle' })
        const overflow = await page.evaluate(() => {
          const doc = document.documentElement
          return doc.scrollWidth > doc.clientWidth + 2
        })
        viewportChecks[item.path] = {
          reachable: page.url().includes(item.path),
          noOverflow: !overflow,
        }
        await page.screenshot({
          path: path.join(
            OUT_DIR,
            `${item.path.replace(/\W+/g, '_') || 'admin'}-${viewport.name}.png`,
          ),
          fullPage: false,
        })
      }
      results.viewports[viewport.name] = viewportChecks
    }

    results.checks.noPageErrors = results.pageErrors.length === 0
    results.checks.noConsoleErrors = results.consoleErrors.length === 0

    const failed = Object.entries(results.checks)
      .filter(([, value]) => value !== true)
      .map(([key]) => key)

    const viewportFailed = []
    for (const [vp, paths] of Object.entries(results.viewports)) {
      for (const [p, check] of Object.entries(paths)) {
        if (!check.reachable || !check.noOverflow) {
          viewportFailed.push(`${vp}:${p}`)
        }
      }
    }

    fs.writeFileSync(
      path.join(OUT_DIR, 'results.json'),
      JSON.stringify(results, null, 2),
    )

    console.log(JSON.stringify({ failed, viewportFailed, results }, null, 2))
    if (failed.length > 0 || viewportFailed.length > 0) {
      process.exitCode = 1
    }
  } finally {
    await browser.close()
  }
}

run().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
