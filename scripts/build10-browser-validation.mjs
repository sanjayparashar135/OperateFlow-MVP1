/**
 * Build 10 — Requester approval browser validation (isolated fixtures).
 * Scenarios A/B/C + viewport screenshots. Artifacts outside Git.
 */
import { chromium } from 'playwright'
import fs from 'node:fs'
import path from 'node:path'

const APP_URL = process.env.APP_URL ?? 'http://127.0.0.1:5173'
const API_URL = process.env.API_URL ?? 'http://127.0.0.1:3001'
const OUT_DIR = path.resolve('scripts/artifacts/build10')
const VIEWPORTS = [
  { width: 1366, height: 768, name: '1366x768' },
  { width: 1440, height: 900, name: '1440x900' },
  { width: 1920, height: 1080, name: '1920x1080' },
]

fs.mkdirSync(OUT_DIR, { recursive: true })

function cookieHeader(setCookie) {
  if (!setCookie) return ''
  const values = Array.isArray(setCookie) ? setCookie : [setCookie]
  return values.map((v) => String(v).split(';')[0]).join('; ')
}

async function api(pathname, { method = 'GET', cookie = '', body } = {}) {
  const response = await fetch(`${API_URL}${pathname}`, {
    method,
    headers: {
      Accept: 'application/json',
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...(cookie ? { Cookie: cookie, Origin: APP_URL } : { Origin: APP_URL }),
    },
    body: body ? JSON.stringify(body) : undefined,
  })
  const text = await response.text()
  let json = null
  try {
    json = text ? JSON.parse(text) : null
  } catch {
    json = { raw: text }
  }
  if (!response.ok) {
    throw new Error(
      `${method} ${pathname} -> ${response.status}: ${JSON.stringify(json)}`,
    )
  }
  return {
    json,
    cookie: cookieHeader(response.headers.getSetCookie?.() ?? response.headers.get('set-cookie')),
  }
}

async function enterAsPersona(page, title) {
  await page.goto(`${APP_URL}/`, { waitUntil: 'networkidle' })
  const option = page
    .getByRole('option', { name: new RegExp(`^${title}\\b`, 'i') })
    .first()
  await option.waitFor({ state: 'visible', timeout: 20000 })
  await option.click()
  const enter = page.getByRole('button', { name: /^Enter Workspace$/i })
  await enter.waitFor({ state: 'visible', timeout: 10000 })
  await Promise.all([
    page.waitForURL((url) => {
      const p = url.pathname.replace(/\/$/, '') || '/'
      return p !== '/'
    }, { timeout: 20000 }),
    enter.click(),
  ])
  await page.waitForLoadState('networkidle')
  await page.getByRole('navigation').first().waitFor({ state: 'visible', timeout: 15000 })
}

async function shot(page, name) {
  const file = path.join(OUT_DIR, `${name}.png`)
  await page.screenshot({ path: file, fullPage: true })
  return file
}

async function loginDemo(title) {
  // Demo persona selection establishes a session via the UI; for API we use
  // the same cookie jar from Playwright context after enterAsPersona.
  return title
}

async function prepareSubmittedFlow(cookie, label) {
  const created = await api('/api/v1/requests', {
    method: 'POST',
    cookie,
  })
  const requestId = created.json.request.id
  // Fill via draft update endpoint if available; otherwise Prisma is not used here.
  // Use AI/intake path is heavy — patch project values through admin is not allowed.
  // Prefer PUT draft fields if exposed.
  await api(`/api/v1/requests/${requestId}`, {
    method: 'PATCH',
    cookie,
    body: {
      projectValues: {
        projectName: `Build10 Browser ${label}`,
        projectCode: `PRJ-B10-${label}`,
        expectedGoLiveDate: '2027-10-01',
        expectedBusinessLogic: `Browser validation scenario ${label}`,
        _businessLogicResolution: 'PROVIDED',
      },
    },
  })

  const detail = await api(`/api/v1/requests/${requestId}`, { cookie })
  let flowId = detail.json.request?.flows?.[0]?.id
  if (!flowId) {
    const flow = await api(`/api/v1/requests/${requestId}/flows`, {
      method: 'POST',
      cookie,
      body: {
        name: `${label} Flow`,
        platform: 'OIC',
        requestType: 'NEW',
      },
    })
    flowId = flow.json.flow?.id ?? flow.json.request?.flows?.[0]?.id
  }

  const submit = await api(`/api/v1/requests/${requestId}/submit`, {
    method: 'POST',
    cookie,
    body: { confirm: true },
  })
  const flows = submit.json.request?.flows ?? []
  flowId = flows[0]?.id ?? flowId
  return { requestId, flowId, publicId: submit.json.request.publicId }
}

async function finalizeAsArchitect(cookie, flowId, extras = {}) {
  const loaded = await api(`/api/v1/architect/flows/${flowId}/assessment`, {
    cookie,
  })
  const a = loaded.json.assessment
  return api(`/api/v1/architect/flows/${flowId}/assessment/finalize`, {
    method: 'POST',
    cookie,
    body: {
      confirm: true,
      solutionApproach: 'Browser validation solution approach',
      assumptions: '- Stable APIs',
      dependencies: '- ERP access',
      risksConstraints: '- Mapping gaps',
      discoveryHours: a.discoveryHours ?? 8,
      developmentHours: a.developmentHours ?? 40,
      sitHours: a.sitHours ?? 16,
      uatHours: a.uatHours ?? 16,
      productionHours: a.productionHours ?? 8,
      ...extras,
    },
  })
}

async function getSessionCookie(page) {
  const cookies = await page.context().cookies(API_URL)
  return cookies.map((c) => `${c.name}=${c.value}`).join('; ')
}

async function cleanupFixture(requestId, cookie) {
  if (!requestId) return
  try {
    await api(`/api/v1/admin/demo-data/business-requests/${requestId}/delete`, {
      method: 'POST',
      cookie,
    })
  } catch (error) {
    console.warn(`Fixture cleanup failed for ${requestId}: ${error.message}`)
  }
}

async function main() {
  const health = await fetch(`${API_URL}/api/v1/health`)
  if (!health.ok) throw new Error(`API unhealthy: ${health.status}`)

  const browser = await chromium.launch({ headless: true })
  const results = []
  const createdRequestIds = []
  let adminCookie = ''

  // --- Scenario A: approve ---
  {
    const context = await browser.newContext({ viewport: VIEWPORTS[1] })
    const page = await context.newPage()
    await enterAsPersona(page, 'Requester')
    let cookie = await getSessionCookie(page)
    // Switch to create via API with requester cookie — may fail if demo mode uses different auth.
    // Prefer UI-driven if API draft create fails.
    let requestId
    let flowId
    let publicId
    try {
      const prepared = await prepareSubmittedFlow(cookie, 'A')
      requestId = prepared.requestId
      flowId = prepared.flowId
      publicId = prepared.publicId
      createdRequestIds.push(requestId)
    } catch (error) {
      results.push({ scenario: 'A', ok: false, error: `prepare failed: ${error.message}` })
      await context.close()
      throw error
    }

    await enterAsPersona(page, 'Solution Architect')
    cookie = await getSessionCookie(page)
    await finalizeAsArchitect(cookie, flowId)

    await enterAsPersona(page, 'Requester')
    await page.goto(`${APP_URL}/dashboard`, { waitUntil: 'networkidle' })
    await page.getByText(/Awaiting Your Approval/i).first().waitFor({ timeout: 15000 })
    await shot(page, 'A-dashboard-awaiting-approval')
    await page.goto(`${APP_URL}/requests/${requestId}`, { waitUntil: 'networkidle' })
    await page.getByRole('tab', { name: /Estimation/i }).click()
    await page.getByText(/Awaiting Your Approval/i).first().waitFor({ timeout: 15000 })
    await shot(page, 'A-estimation-awaiting')
    await page.getByRole('button', { name: /^Approve Estimate$/i }).click()
    await page.getByRole('button', { name: /^Approve Estimate$/i }).last().click()
    await page.getByText(/Ready for Delivery Planning/i).first().waitFor({ timeout: 15000 })
    await shot(page, 'A-approved')

    await enterAsPersona(page, 'Project Manager')
    await page.goto(`${APP_URL}/dashboard`, { waitUntil: 'networkidle' })
    await page.getByText(/Ready for Delivery Planning/i).first().waitFor({ timeout: 15000 })
    await shot(page, 'A-pm-ready')
    results.push({ scenario: 'A', ok: true, requestId, publicId })
    await context.close()
  }

  // --- Scenario B: revision cycle ---
  {
    const context = await browser.newContext({ viewport: VIEWPORTS[1] })
    const page = await context.newPage()
    await enterAsPersona(page, 'Requester')
    let cookie = await getSessionCookie(page)
    const prepared = await prepareSubmittedFlow(cookie, 'B')
    createdRequestIds.push(prepared.requestId)
    await enterAsPersona(page, 'Solution Architect')
    cookie = await getSessionCookie(page)
    await finalizeAsArchitect(cookie, prepared.flowId)

    await enterAsPersona(page, 'Requester')
    await page.goto(`${APP_URL}/requests/${prepared.requestId}`, {
      waitUntil: 'networkidle',
    })
    await page.getByRole('tab', { name: /Estimation/i }).click()
    await page.getByRole('button', { name: /^Request Revision$/i }).click()
    await page.locator('#revision-reason').fill(
      'Please reconsider discovery effort for parallel systems.',
    )
    await page
      .getByRole('button', { name: /^Submit Revision Request$/i })
      .click()
    await page.getByText(/Revision Requested/i).first().waitFor({ timeout: 15000 })
    await shot(page, 'B-revision-requested')

    await enterAsPersona(page, 'Solution Architect')
    await page.goto(`${APP_URL}/architect`, { waitUntil: 'networkidle' })
    await page.getByText(/Revision Requested/i).first().waitFor({ timeout: 15000 })
    await shot(page, 'B-architect-queue')
    cookie = await getSessionCookie(page)
    await finalizeAsArchitect(cookie, prepared.flowId, {
      architectRevisionResponse:
        'Increased discovery coverage to address parallel system validation.',
      estimationAdjustmentReason:
        'Adjusted discovery hours after requester revision feedback.',
      discoveryHours: 12,
      developmentHours: 40,
      sitHours: 16,
      uatHours: 16,
      productionHours: 8,
    })

    await enterAsPersona(page, 'Requester')
    await page.goto(`${APP_URL}/requests/${prepared.requestId}`, {
      waitUntil: 'networkidle',
    })
    await page.getByRole('tab', { name: /Estimation/i }).click()
    await page.getByText(/Awaiting Your Approval/i).first().waitFor({ timeout: 15000 })
    await page.getByRole('button', { name: /^Approve Estimate$/i }).click()
    await page.getByRole('button', { name: /^Approve Estimate$/i }).last().click()
    await page.getByText(/Ready for Delivery Planning/i).first().waitFor({ timeout: 15000 })
    await shot(page, 'B-approved-after-revision')
    results.push({ scenario: 'B', ok: true, requestId: prepared.requestId })
    await context.close()
  }

  // --- Scenario C: withdraw ---
  {
    const context = await browser.newContext({ viewport: VIEWPORTS[1] })
    const page = await context.newPage()
    await enterAsPersona(page, 'Requester')
    let cookie = await getSessionCookie(page)
    const prepared = await prepareSubmittedFlow(cookie, 'C')
    createdRequestIds.push(prepared.requestId)
    await enterAsPersona(page, 'Solution Architect')
    cookie = await getSessionCookie(page)
    await finalizeAsArchitect(cookie, prepared.flowId)

    await enterAsPersona(page, 'Requester')
    await page.goto(`${APP_URL}/requests/${prepared.requestId}`, {
      waitUntil: 'networkidle',
    })
    await page.getByRole('tab', { name: /Estimation/i }).click()
    await page.getByRole('button', { name: /^Withdraw Request$/i }).click()
    await page
      .locator('#withdraw-reason')
      .fill('Business priority changed; delivery is no longer required.')
    await page.getByRole('button', { name: /^Withdraw Request$/i }).last().click()
    await page.getByText(/Withdrawn/i).first().waitFor({ timeout: 15000 })
    await shot(page, 'C-withdrawn')
    results.push({ scenario: 'C', ok: true, requestId: prepared.requestId })
    await context.close()
  }

  // Viewport smoke for requester dashboard
  for (const vp of VIEWPORTS) {
    const context = await browser.newContext({ viewport: vp })
    const page = await context.newPage()
    await enterAsPersona(page, 'Requester')
    await page.goto(`${APP_URL}/dashboard`, { waitUntil: 'networkidle' })
    await shot(page, `viewport-requester-dashboard-${vp.name}`)
    await context.close()
  }

  // Reliable cleanup via Administrator demo-data deletion.
  {
    const context = await browser.newContext({ viewport: VIEWPORTS[1] })
    const page = await context.newPage()
    await enterAsPersona(page, 'OperateFlow Administrator')
    adminCookie = await getSessionCookie(page)
    for (const id of createdRequestIds) {
      await cleanupFixture(id, adminCookie)
    }
    await context.close()
  }

  await browser.close()
  const reportPath = path.join(OUT_DIR, 'report.json')
  fs.writeFileSync(reportPath, JSON.stringify({ at: new Date().toISOString(), results, cleanedIds: createdRequestIds }, null, 2))
  console.log(JSON.stringify({ ok: results.every((r) => r.ok), results, reportPath }, null, 2))
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
