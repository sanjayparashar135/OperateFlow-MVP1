/**
 * Browser validation for Build 8 Refinement 2 — Administrator workspace.
 */
import { chromium } from 'playwright'

const APP_URL = process.env.APP_URL ?? 'http://127.0.0.1:5173'
const VIEWPORTS = [
  { width: 1366, height: 768, name: '1366x768' },
  { width: 1440, height: 900, name: '1440x900' },
  { width: 1920, height: 1080, name: '1920x1080' },
]

const ADMIN_PATHS = [
  '/admin',
  '/admin/observability',
  '/admin/debugger',
  '/admin/evaluations',
  '/admin/feedback',
  '/admin/prompts',
  '/admin/config',
  '/admin/templates',
  '/admin/users',
  '/admin/health',
]

async function enterAsAdministrator(page) {
  await page.goto(`${APP_URL}/`, { waitUntil: 'networkidle' })
  const select = page.locator('select').first()
  await select.waitFor({ timeout: 20000 })
  const options = await select.locator('option').allTextContents()
  const admin = options.find((text) => /administrator/i.test(text))
  if (!admin) throw new Error(`Administrator persona not found in ${options.join(', ')}`)
  await select.selectOption({ label: admin.trim() })
  await page.getByRole('button', { name: /Enter Workspace/i }).click()
  await page.waitForURL(/\/admin\/?$/, { timeout: 20000 })
}

async function run() {
  const browser = await chromium.launch({ headless: true })
  const results = {
    pageErrors: [],
    consoleErrors: [],
    checks: {},
    viewports: {},
  }

  try {
    const page = await browser.newPage({ viewport: VIEWPORTS[1] })
    page.on('pageerror', (error) => results.pageErrors.push(error.message))
    page.on('console', (msg) => {
      if (msg.type() === 'error') results.consoleErrors.push(msg.text())
    })

    await enterAsAdministrator(page)
    results.checks.landsOnAdminDashboard = /\/admin\/?$/.test(page.url())

    const nestedCards = await page
      .locator('aside nav[aria-label="Administration"]')
      .count()
    results.checks.noNestedAdminCard = nestedCards === 0

    const primaryNav = page.locator('aside nav[aria-label="Primary"]')
    await primaryNav.waitFor({ timeout: 10000 })
    const sectionLabels = await primaryNav
      .locator('p')
      .allTextContents()
    results.checks.hasOverviewSection = sectionLabels.some((text) =>
      /overview/i.test(text),
    )
    results.checks.hasAiOperationsSection = sectionLabels.some((text) =>
      /ai operations/i.test(text),
    )
    results.checks.hasAiImprovementSection = sectionLabels.some((text) =>
      /ai improvement/i.test(text),
    )
    results.checks.hasAdministrationSection = sectionLabels.some((text) =>
      /administration/i.test(text),
    )

    for (const path of ADMIN_PATHS) {
      await page.goto(`${APP_URL}${path}`, { waitUntil: 'networkidle' })
      const key = `reachable_${path.replace(/\W+/g, '_')}`
      results.checks[key] = page.url().includes(path)
      const overflow = await page.evaluate(() => {
        const doc = document.documentElement
        return doc.scrollWidth > doc.clientWidth + 2
      })
      results.checks[`noOverflow_${path.replace(/\W+/g, '_')}`] = !overflow
    }

    await page.goto(`${APP_URL}/admin/debugger`, { waitUntil: 'networkidle' })
    results.checks.debuggerHasRecentPanel = await page
      .getByText('Recent interactions')
      .isVisible()
    results.checks.debuggerHasTraceLookup = await page
      .getByLabel('Trace ID')
      .isVisible()

    await page.goto(`${APP_URL}/admin/templates`, { waitUntil: 'networkidle' })
    results.checks.templatesFiveAreas = await page
      .getByText('Five information areas')
      .isVisible()
    results.checks.templatesUsersSeparated = !(await page
      .getByRole('heading', { name: /^Users$/i })
      .isVisible()
      .catch(() => false))

    await page.goto(`${APP_URL}/admin/users`, { waitUntil: 'networkidle' })
    results.checks.usersPageVisible = await page
      .getByText(/Create and activate local OperateFlow users/i)
      .isVisible()

    await page.goto(`${APP_URL}/admin`, { waitUntil: 'networkidle' })
    results.checks.dashboardQuickActions =
      (await page.getByRole('link', { name: /Run Evaluation/i }).count()) > 0 &&
      (await page.getByRole('link', { name: /Inspect AI Trace/i }).count()) > 0 &&
      (await page.getByRole('link', { name: /Manage Prompts/i }).count()) > 0

    // Persona switch back to requester should leave admin workspace.
    const personaSelect = page.getByLabel('Switch demo persona')
    if (await personaSelect.count()) {
      const options = await personaSelect.locator('option').allTextContents()
      const requester = options.find((text) => /requester/i.test(text))
      if (requester) {
        await personaSelect.selectOption({ label: requester.trim() })
        await page.waitForURL(/\/dashboard/, { timeout: 20000 })
        results.checks.personaSwitchLeavesAdmin = /\/dashboard/.test(page.url())
        const adminLink = await page.getByRole('link', { name: /AI Administration/i }).count()
        results.checks.nonAdminCannotSeeAdminNav = adminLink === 0
      }
    }

    for (const viewport of VIEWPORTS) {
      await page.setViewportSize(viewport)
      await page.goto(`${APP_URL}/`, { waitUntil: 'networkidle' })
      await enterAsAdministrator(page)
      await page.locator('aside nav[aria-label="Primary"]').waitFor({
        state: 'visible',
        timeout: 10000,
      })
      const overflow = await page.evaluate(() => {
        const doc = document.documentElement
        const nav = document.querySelector('aside nav[aria-label="Primary"]')
        return {
          horizontal: doc.scrollWidth > doc.clientWidth + 2,
          sidebarVisible: Boolean(nav),
        }
      })
      results.viewports[viewport.name] = {
        noHorizontalOverflow: !overflow.horizontal,
        sidebarAccessible: overflow.sidebarVisible,
      }
    }

    results.checks.noPageErrors = results.pageErrors.length === 0
  } finally {
    await browser.close()
  }

  console.log('ADMIN_BROWSER_REPORT')
  console.log(JSON.stringify(results, null, 2))

  const failed = Object.entries(results.checks).filter(([, ok]) => !ok)
  const viewportFailed = Object.entries(results.viewports).flatMap(([name, values]) =>
    Object.entries(values)
      .filter(([, ok]) => !ok)
      .map(([key]) => `${name}.${key}`),
  )
  if (failed.length > 0 || viewportFailed.length > 0) {
    console.error(
      'Failed checks:',
      [...failed.map(([name]) => name), ...viewportFailed].join(', '),
    )
    process.exitCode = 1
  }
}

void run().catch((error) => {
  console.error(error instanceof Error ? error.message : error)
  process.exitCode = 1
})
