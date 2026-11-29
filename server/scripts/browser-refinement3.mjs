/**
 * Browser validation for Build 8 Refinement 3.
 */
import { chromium } from 'playwright'

const APP_URL = process.env.APP_URL ?? 'http://127.0.0.1:5173'
const VIEWPORTS = [
  { width: 1366, height: 768, name: '1366x768' },
  { width: 1440, height: 900, name: '1440x900' },
  { width: 1920, height: 1080, name: '1920x1080' },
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

    await enterAs(page, /administrator/i)
    await page.waitForURL(/\/admin/, { timeout: 20000 })

    const backendNav = page.getByRole('link', {
      name: 'Backend Data Management',
    })
    await backendNav.waitFor({ timeout: 15000 })
    results.checks.hasBackendDataNav = await backendNav.isVisible()

    await page.goto(`${APP_URL}/admin/backend-data`, { waitUntil: 'networkidle' })
    await page.getByText('Database overview').waitFor({ timeout: 10000 })
    results.checks.backendDataPage =
      (await page.getByText('Database overview').count()) > 0 &&
      (await page.getByRole('button', { name: /Reset Demo Data/i }).count()) > 0

    await page.goto(`${APP_URL}/admin/observability`, {
      waitUntil: 'networkidle',
    })
    const firstTrace = page.locator('table tbody tr').first()
    if ((await firstTrace.count()) > 0) {
      await firstTrace.click()
      const drawer = page.getByRole('dialog', { name: /Trace detail/i })
      await drawer.waitFor({ timeout: 10000 })
      results.checks.traceDrawerOpen = await drawer.isVisible()
      results.checks.openDebugger =
        (await drawer.getByRole('link', { name: /Open AI Debugger/i }).count()) >
        0
      await page.keyboard.press('Escape')
      await drawer.waitFor({ state: 'hidden', timeout: 5000 })
      results.checks.traceDrawerEscapeCloses = true
    } else {
      results.checks.traceDrawerOpen = 'skipped-no-traces'
      results.checks.openDebugger = 'skipped-no-traces'
      results.checks.traceDrawerEscapeCloses = 'skipped-no-traces'
    }

    await page.goto(`${APP_URL}/`, { waitUntil: 'networkidle' })
    await enterAs(page, /requester/i)
    await page.waitForURL(/\/(dashboard|intake|requests)/, { timeout: 20000 })
    await page.goto(`${APP_URL}/requests`, { waitUntil: 'networkidle' })

    const discard = page.getByRole('button', { name: /^Discard$/i }).first()
    if ((await discard.count()) > 0) {
      await discard.click()
      const dialog = page.getByRole('dialog')
      await dialog.waitFor({ timeout: 5000 })
      results.checks.discardModalVisible = await dialog
        .getByText(/Discard this request/i)
        .isVisible()
      await dialog.getByRole('button', { name: /^Cancel$/i }).click()
      await dialog.waitFor({ state: 'hidden', timeout: 5000 })
      results.checks.discardCancelWorks = true
    } else {
      results.checks.discardModalVisible = 'skipped-no-drafts'
      results.checks.discardCancelWorks = 'skipped-no-drafts'
    }

    await page.goto(`${APP_URL}/intake`, { waitUntil: 'networkidle' })
    for (const viewport of VIEWPORTS) {
      await page.setViewportSize({
        width: viewport.width,
        height: viewport.height,
      })
      await page.waitForTimeout(300)
      const overflow = await measureOverflow(page)
      results.viewports[viewport.name] = overflow
    }
    results.checks.noHorizontalOverflow = Object.values(results.viewports).every(
      (item) => !item.overflow,
    )

    console.log(JSON.stringify(results, null, 2))
    const hardFail =
      results.pageErrors.length > 0 ||
      results.checks.hasBackendDataNav !== true ||
      results.checks.backendDataPage !== true ||
      results.checks.noHorizontalOverflow !== true
    if (hardFail) process.exitCode = 1
  } finally {
    await browser.close()
  }
}

run().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
