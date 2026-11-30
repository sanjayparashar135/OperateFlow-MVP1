import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'

const BASE = process.env.OF_APP_URL ?? 'http://127.0.0.1:5173'
const OUT = join(process.cwd(), 'tmp', 'build9-r3-browser')
mkdirSync(OUT, { recursive: true })

const VIEWPORTS = [
  { name: '1366x768', width: 1366, height: 768 },
  { name: '1440x900', width: 1440, height: 900 },
  { name: '1920x1080', width: 1920, height: 1080 },
]

const PERSONAS = [
  'Requester',
  'Solution Architect',
  'Project Manager',
  'Development Lead',
  'Developer',
  'OperateFlow Administrator',
]

function overflowReport(metrics) {
  return {
    scrollWidth: metrics.scrollWidth,
    clientWidth: metrics.clientWidth,
    overflowX: metrics.scrollWidth > metrics.clientWidth + 1,
  }
}

async function measure(page) {
  return page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
    title: document.title,
    h1: document.querySelector('h1')?.textContent?.trim() ?? null,
    bodyTextSample: document.body.innerText.slice(0, 400),
  }))
}

async function enterPersona(page, title) {
  await page.goto(BASE, { waitUntil: 'networkidle' })
  const card = page.getByRole('button', { name: new RegExp(title, 'i') }).first()
  await card.waitFor({ state: 'visible', timeout: 15000 })
  await card.click()
  await page.waitForURL((url) => !url.pathname.endsWith('/') || url.pathname.includes('dashboard') || url.pathname.includes('admin'), {
    timeout: 15000,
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

    // Landing
    await page.goto(BASE, { waitUntil: 'networkidle' })
    for (const title of PERSONAS) {
      const visible = await page
        .getByRole('button', { name: new RegExp(title, 'i') })
        .first()
        .isVisible()
      if (!visible) throw new Error(`Landing missing persona card: ${title} @ ${vp.name}`)
    }
    const landing = await measure(page)
    await page.screenshot({
      path: join(OUT, `landing-${vp.name}.png`),
      fullPage: true,
    })
    results.push({
      viewport: vp.name,
      page: 'landing',
      ...overflowReport(landing),
      h1: landing.h1,
    })

    // Enter requester
    await enterPersona(page, 'Requester')
    const dash = await measure(page)
    await page.screenshot({ path: join(OUT, `requester-dashboard-${vp.name}.png`) })
    results.push({
      viewport: vp.name,
      page: 'requester-dashboard',
      path: page.url(),
      ...overflowReport(dash),
      h1: dash.h1,
      hasBell: await page.getByLabel('Notifications').count(),
      hasPersonaMenu: await page.getByLabel(/Active persona/i).count(),
    })

    // Requests list + draft progress language
    await page.goto(`${BASE}/requests`, { waitUntil: 'networkidle' })
    const requestsText = await page.locator('main').innerText()
    await page.screenshot({ path: join(OUT, `requests-${vp.name}.png`) })
    results.push({
      viewport: vp.name,
      page: 'requests',
      ...overflowReport(await measure(page)),
      mentionsPercentCompleteness: /\b100%\b/.test(requestsText) && /draft/i.test(requestsText),
      mentionsNotStarted: /Not started/i.test(requestsText),
      duplicateRequestsHeading:
        (await page.getByRole('heading', { name: 'Requests' }).count()) > 1,
    })

    // Unknown route -> not found
    await page.goto(`${BASE}/this-route-does-not-exist`, { waitUntil: 'networkidle' })
    const notFoundText = await page.locator('main').innerText()
    results.push({
      viewport: vp.name,
      page: 'not-found',
      path: page.url(),
      showsNotFound: /Page not found/i.test(notFoundText),
    })

    // Switch to architect via persona menu from requests if a request link exists
    await page.goto(`${BASE}/requests`, { waitUntil: 'networkidle' })
    const firstRequest = page.locator('main a[href^="/requests/"]').first()
    if (await firstRequest.count()) {
      await firstRequest.click()
      await page.waitForURL(/\/requests\//)
      const before = page.url()
      await page.getByLabel(/Active persona/i).click()
      await page.getByRole('option', { name: /Solution Architect/i }).click()
      await page.waitForTimeout(800)
      results.push({
        viewport: vp.name,
        page: 'persona-switch-context',
        from: before,
        to: page.url(),
        preservedToArchitect: /\/architect\//.test(page.url()),
      })
    } else {
      results.push({
        viewport: vp.name,
        page: 'persona-switch-context',
        skipped: 'no submitted/list request available',
      })
    }

    // Admin persona shell
    await enterPersona(page, 'OperateFlow Administrator')
    await page.screenshot({ path: join(OUT, `admin-${vp.name}.png`) })
    results.push({
      viewport: vp.name,
      page: 'admin-home',
      path: page.url(),
      ...overflowReport(await measure(page)),
      adminSidebar: await page.getByRole('navigation', { name: 'Primary' }).innerText(),
    })

    // Templates wording
    await page.goto(`${BASE}/admin/templates`, { waitUntil: 'networkidle' })
    const templateText = await page.locator('main').innerText()
    results.push({
      viewport: vp.name,
      page: 'admin-templates',
      hasTbdWording: /explicitly confirmed as TBD|value or explicit TBD/i.test(templateText),
      avoidsMustKnowAll: !/every value to be known/i.test(templateText),
    })

    // Prompts: published should not show rollback
    await page.goto(`${BASE}/admin/prompts`, { waitUntil: 'networkidle' })
    const publishedBtn = page.locator('button').filter({ hasText: 'PUBLISHED' }).first()
    if (await publishedBtn.count()) {
      await publishedBtn.click()
      await page.waitForTimeout(300)
    }
    const promptText = await page.locator('main').innerText()
    const hasRollback = /Roll back to this/i.test(promptText)
    const selectedPublished = /PUBLISHED/i.test(promptText)
    results.push({
      viewport: vp.name,
      page: 'admin-prompts',
      rollbackVisibleOnPublished: selectedPublished ? hasRollback : null,
    })

    await context.close()
  }
} finally {
  await browser.close()
}

const failed = results.filter((row) => {
  if (row.overflowX) return true
  if (row.page === 'landing' && !row.h1) return true
  if (row.page === 'requester-dashboard' && row.hasBell > 0) return true
  if (row.page === 'requester-dashboard' && row.hasPersonaMenu < 1) return true
  if (row.page === 'not-found' && !row.showsNotFound) return true
  if (row.page === 'admin-templates' && !row.hasTbdWording) return true
  if (row.page === 'admin-prompts' && row.rollbackVisibleOnPublished === true) return true
  if (row.page === 'requests' && row.duplicateRequestsHeading) return true
  return false
})

console.log(JSON.stringify({ outDir: OUT, results, failedCount: failed.length, failed }, null, 2))
if (failed.length) process.exit(1)
