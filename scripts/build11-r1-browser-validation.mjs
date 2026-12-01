/**
 * Build 11 Refinement 1 — browser validation with isolated fixtures + cleanup.
 * Captures viewport screenshots under scripts/artifacts/build11-r1 (outside Git intent).
 */
import { chromium } from 'playwright'
import fs from 'node:fs'
import path from 'node:path'

const APP_URL = process.env.APP_URL ?? 'http://127.0.0.1:5173'
const API_URL = process.env.API_URL ?? 'http://127.0.0.1:3001'
const OUT_DIR = path.resolve('scripts/artifacts/build11-r1')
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
      Origin: APP_URL,
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...(cookie ? { Cookie: cookie } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  })
  const json = await response.json().catch(() => null)
  if (!response.ok) {
    throw new Error(
      `${method} ${pathname} -> ${response.status}: ${JSON.stringify(json)}`,
    )
  }
  return {
    json,
    cookie: cookieHeader(
      response.headers.getSetCookie?.() ?? response.headers.get('set-cookie'),
    ),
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

async function getSessionCookie(page) {
  const cookies = await page.context().cookies(API_URL)
  return cookies.map((c) => `${c.name}=${c.value}`).join('; ')
}

async function shot(page, name) {
  const file = path.join(OUT_DIR, `${name}.png`)
  await page.screenshot({ path: file, fullPage: true })
  return file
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

async function prepareApprovedFlow(cookie, label) {
  const created = await api('/api/v1/requests', { method: 'POST', cookie })
  const requestId = created.json.request.id

  await api(`/api/v1/requests/${requestId}`, {
    method: 'PATCH',
    cookie,
    body: {
      projectValues: {
        projectName: `Build11 R1 ${label}`,
        projectCode: `PRJ-B11-${label}`,
        expectedGoLiveDate: '2027-10-01',
        expectedBusinessLogic: `Isolated Build 11 refinement fixture ${label}`,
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
        platform: label.startsWith('OMFT') ? 'OMFT' : 'OIC',
        requestType: 'NEW',
      },
    })
    flowId = flow.json.flow?.id ?? flow.json.request?.flows?.[0]?.id
  } else {
    await api(`/api/v1/requests/${requestId}/flows/${flowId}`, {
      method: 'PATCH',
      cookie,
      body: {
        name: `${label} Flow`,
        platform: label.startsWith('OMFT') ? 'OMFT' : 'OIC',
        requestType: 'NEW',
      },
    })
  }

  const submit = await api(`/api/v1/requests/${requestId}/submit`, {
    method: 'POST',
    cookie,
    body: { confirm: true },
  })
  flowId = submit.json.request?.flows?.[0]?.id ?? flowId
  return {
    requestId,
    flowId,
    publicId: submit.json.request.publicId,
  }
}

async function finalizeAsArchitect(cookie, flowId) {
  const loaded = await api(`/api/v1/architect/flows/${flowId}/assessment`, {
    cookie,
  })
  const a = loaded.json.assessment
  await api(`/api/v1/architect/flows/${flowId}/assessment/finalize`, {
    method: 'POST',
    cookie,
    body: {
      confirm: true,
      solutionApproach: 'Build11 R1 isolated solution approach',
      assumptions: '- Stable APIs',
      dependencies: '- ERP access',
      risksConstraints: '- Mapping gaps',
      discoveryHours: a.discoveryHours ?? 8,
      developmentHours: a.developmentHours ?? 40,
      sitHours: a.sitHours ?? 16,
      uatHours: a.uatHours ?? 16,
      productionHours: a.productionHours ?? 8,
    },
  })
}

async function approveAsRequester(cookie, requestId) {
  const detail = await api(`/api/v1/requests/${requestId}`, { cookie })
  const version =
    detail.json.request?.currentEstimationVersion ??
    detail.json.request?.approvedEstimationVersion
  await api(`/api/v1/requests/${requestId}/estimate/approve`, {
    method: 'POST',
    cookie,
    body: { estimationVersion: version, confirm: true },
  })
}

async function main() {
  const health = await fetch(`${API_URL}/api/v1/health`)
  if (!health.ok) throw new Error(`API unhealthy: ${health.status}`)

  const browser = await chromium.launch({ headless: true })
  const created = []
  const results = []

  // Prepare OIC approved fixture
  {
    const context = await browser.newContext({ viewport: VIEWPORTS[1] })
    const page = await context.newPage()
    await enterAsPersona(page, 'Requester')
    let cookie = await getSessionCookie(page)
    const prepared = await prepareApprovedFlow(cookie, 'OIC')
    created.push(prepared.requestId)

    await enterAsPersona(page, 'Solution Architect')
    cookie = await getSessionCookie(page)
    await finalizeAsArchitect(cookie, prepared.flowId)

    await enterAsPersona(page, 'Requester')
    cookie = await getSessionCookie(page)
    await approveAsRequester(cookie, prepared.requestId)

    await enterAsPersona(page, 'Project Manager')
    cookie = await getSessionCookie(page)

    await page.goto(`${APP_URL}/dashboard`, { waitUntil: 'networkidle' })
    await shot(page, 'pm-dashboard-1440')

    await page.goto(`${APP_URL}/delivery-planning`, { waitUntil: 'networkidle' })
    await shot(page, 'pm-planning-queue-1440')

    await page.goto(`${APP_URL}/delivery-planning/${prepared.flowId}`, {
      waitUntil: 'networkidle',
    })
    await page.getByText(/Recommended Resource/i).first().waitFor({ timeout: 30000 })
    // Wait briefly for AI generation if triggered
    await page.waitForTimeout(8000)
    await shot(page, 'pm-planning-detail-1440')

    const planning = await api(
      `/api/v1/delivery/flows/${prepared.flowId}/planning`,
      { cookie },
    )
    const recommendedId =
      planning.json.planning?.recommendation?.recommendedResourceId ??
      planning.json.planning?.candidates?.[0]?.resourceId
    const version =
      planning.json.planning?.flow?.approvedEstimationVersion ??
      planning.json.planning?.request?.approvedEstimationVersion
    const start =
      planning.json.planning?.candidates?.find((c) => c.resourceId === recommendedId)
        ?.availableStartDate ?? planning.json.planning?.candidates?.[0]?.availableStartDate

    await api(`/api/v1/delivery/flows/${prepared.flowId}/assign`, {
      method: 'POST',
      cookie,
      body: {
        resourceId: recommendedId,
        plannedStartDate: String(start).slice(0, 10),
        estimationVersion: version,
      },
    })

    await page.goto(`${APP_URL}/delivery-schedule`, { waitUntil: 'networkidle' })
    await shot(page, 'pm-schedule-1440')

    await page.goto(`${APP_URL}/resources`, { waitUntil: 'networkidle' })
    await shot(page, 'pm-resources-1440')

    results.push({
      scenario: 'OIC-assign',
      ok: true,
      publicId: prepared.publicId,
      recommendedId,
    })
    await context.close()
  }

  // Persona visibility + reset preview screenshots
  {
    const context = await browser.newContext({ viewport: VIEWPORTS[1] })
    const page = await context.newPage()

    await enterAsPersona(page, 'Requester')
    await page.goto(`${APP_URL}/requests/${created[0]}`, { waitUntil: 'networkidle' })
    const deliveryTab = page.getByRole('tab', { name: /Delivery/i })
    if (await deliveryTab.count()) {
      await deliveryTab.click()
      await shot(page, 'requester-delivery-1440')
    }

    await enterAsPersona(page, 'Developer')
    await page.goto(`${APP_URL}/my-assignments`, { waitUntil: 'networkidle' })
    await shot(page, 'developer-assignments-1440')

    await enterAsPersona(page, 'Development Lead')
    await page.goto(`${APP_URL}/delivery-work`, { waitUntil: 'networkidle' })
    await shot(page, 'lead-delivery-work-1440')

    await enterAsPersona(page, 'OperateFlow Administrator')
    await page.goto(`${APP_URL}/admin/backend-data`, { waitUntil: 'networkidle' })
    await shot(page, 'admin-backend-data-1440')

    const cookie = await getSessionCookie(page)
    const preview = await api(
      '/api/v1/admin/demo-data/resource-allocations/reset/preview',
      { cookie },
    )
    await api('/api/v1/admin/demo-data/resource-allocations/reset', {
      method: 'POST',
      cookie,
      body: { confirmation: 'RESET DEMO RESOURCE ALLOCATIONS' },
    })
    results.push({
      scenario: 'demo-reset',
      ok: true,
      preview: preview.json,
    })

    await cleanupFixture(created[0], cookie)
    await context.close()
  }

  // Viewport sweeps for key PM pages
  for (const vp of VIEWPORTS) {
    const context = await browser.newContext({ viewport: vp })
    const page = await context.newPage()
    await enterAsPersona(page, 'Project Manager')
    await page.goto(`${APP_URL}/delivery-planning`, { waitUntil: 'networkidle' })
    await shot(page, `queue-${vp.name}`)
    await page.goto(`${APP_URL}/delivery-schedule`, { waitUntil: 'networkidle' })
    await shot(page, `schedule-${vp.name}`)
    await page.goto(`${APP_URL}/dashboard`, { waitUntil: 'networkidle' })
    await shot(page, `dashboard-${vp.name}`)
    await context.close()
  }

  await browser.close()
  const reportPath = path.join(OUT_DIR, 'report.json')
  fs.writeFileSync(
    reportPath,
    JSON.stringify({ at: new Date().toISOString(), results }, null, 2),
  )
  console.log(JSON.stringify({ ok: results.every((r) => r.ok), results, reportPath }, null, 2))
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
