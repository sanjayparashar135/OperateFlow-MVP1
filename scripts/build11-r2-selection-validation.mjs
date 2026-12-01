/**
 * Build 11 Refinement 2 — selection/sync browser validation (isolated fixtures).
 */
import { chromium } from 'playwright'
import fs from 'node:fs'
import path from 'node:path'

const APP_URL = process.env.APP_URL ?? 'http://127.0.0.1:5173'
const API_URL = process.env.API_URL ?? 'http://127.0.0.1:3001'
const OUT_DIR = path.resolve('scripts/artifacts/build11-r2')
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
    console.warn(`cleanup failed: ${error.message}`)
  }
}

async function prepareApproved(cookie, label) {
  const created = await api('/api/v1/requests', { method: 'POST', cookie })
  const requestId = created.json.request.id
  await api(`/api/v1/requests/${requestId}`, {
    method: 'PATCH',
    cookie,
    body: {
      projectValues: {
        projectName: `Build11 R2 ${label}`,
        projectCode: `PRJ-B11-${label}`,
        expectedGoLiveDate: '2027-10-01',
        expectedBusinessLogic: `Selection sync fixture ${label}`,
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
      body: { name: `${label} Flow`, platform: 'OIC', requestType: 'NEW' },
    })
    flowId = flow.json.flow?.id ?? flow.json.request?.flows?.[0]?.id
  } else {
    await api(`/api/v1/requests/${requestId}/flows/${flowId}`, {
      method: 'PATCH',
      cookie,
      body: { name: `${label} Flow`, platform: 'OIC', requestType: 'NEW' },
    })
  }
  const submit = await api(`/api/v1/requests/${requestId}/submit`, {
    method: 'POST',
    cookie,
    body: { confirm: true },
  })
  flowId = submit.json.request?.flows?.[0]?.id ?? flowId
  return { requestId, flowId, publicId: submit.json.request.publicId }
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
      solutionApproach: 'Build11 R2 selection approach',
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
  const version = detail.json.request?.currentEstimationVersion
  await api(`/api/v1/requests/${requestId}/estimate/approve`, {
    method: 'POST',
    cookie,
    body: { estimationVersion: version, confirm: true },
  })
}

function assert(condition, message) {
  if (!condition) throw new Error(message)
}

async function main() {
  const health = await fetch(`${API_URL}/api/v1/health`)
  if (!health.ok) throw new Error(`API unhealthy: ${health.status}`)

  const browser = await chromium.launch({ headless: true })
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  const page = await context.newPage()
  const results = []

  await enterAsPersona(page, 'Requester')
  let cookie = await getSessionCookie(page)
  const prepared = await prepareApproved(cookie, 'SEL')

  await enterAsPersona(page, 'Solution Architect')
  cookie = await getSessionCookie(page)
  await finalizeAsArchitect(cookie, prepared.flowId)

  await enterAsPersona(page, 'Requester')
  cookie = await getSessionCookie(page)
  await approveAsRequester(cookie, prepared.requestId)

  await enterAsPersona(page, 'Project Manager')
  cookie = await getSessionCookie(page)

  const planning = await api(
    `/api/v1/delivery/flows/${prepared.flowId}/planning`,
    { cookie },
  )
  const recommendedId =
    planning.json.planning?.selection?.recommendedResourceId ??
    planning.json.planning?.candidates?.[0]?.resourceId
  const recommended = planning.json.planning.candidates.find(
    (c) => c.resourceId === recommendedId,
  )
  assert(recommended, 'expected a recommended candidate')
  assert(
    /Riley/i.test(recommended.name),
    `expected Riley when genuinely available, got ${recommended.name}`,
  )

  await page.goto(`${APP_URL}/delivery-planning/${prepared.flowId}`, {
    waitUntil: 'networkidle',
  })
  await page.getByText(/Recommended Resource/i).first().waitFor({ timeout: 20000 })
  await page.getByText(/Selected developer/i).first().waitFor({ timeout: 30000 })
  await page.getByText(recommended.name).first().waitFor({ timeout: 10000 })
  await page.getByText('Selected').first().waitFor({ timeout: 10000 })

  const selectedDeveloper = await page
    .locator('text=Selected developer')
    .locator('xpath=..')
    .locator('p')
    .nth(1)
    .innerText()
  assert(
    selectedDeveloper.includes(recommended.name),
    `selected developer mismatch: ${selectedDeveloper}`,
  )

  const confirmBtn = page.getByRole('button', { name: /^Confirm Assignment$/i })
  await confirmBtn.waitFor({ state: 'visible', timeout: 15000 })
  assert(await confirmBtn.isEnabled(), 'Confirm Assignment should be enabled')

  await page.screenshot({
    path: path.join(OUT_DIR, 'recommended-auto-selected.png'),
    fullPage: true,
  })

  // Switch to first alternative via radio
  const radios = page.locator('input[type="radio"][name="delivery-resource"]')
  const radioCount = await radios.count()
  assert(radioCount > 0, 'expected alternative radio controls')
  const altName = await radios.nth(0).evaluate((el) => {
    const row = el.closest('tr')
    return row?.querySelector('button')?.textContent?.trim() ?? ''
  })
  await radios.nth(0).check()
  await page.getByText(/Alternative/i).first().waitFor({ timeout: 15000 })
  const altSelected = await page
    .locator('text=Selected developer')
    .locator('xpath=..')
    .locator('p')
    .nth(1)
    .innerText()
  assert(
    altSelected.includes(altName.split(/\s+/)[0]),
    `alternative selection not reflected: ${altSelected} vs ${altName}`,
  )
  await page.getByRole('button', { name: /Use recommended resource/i }).waitFor({
    state: 'visible',
    timeout: 10000,
  })
  await page.screenshot({
    path: path.join(OUT_DIR, 'alternative-selected.png'),
    fullPage: true,
  })

  // Return to recommended
  await page.getByRole('button', { name: /Use recommended resource/i }).click()
  await page.getByText('Selected').first().waitFor({ timeout: 15000 })
  const restored = await page
    .locator('text=Selected developer')
    .locator('xpath=..')
    .locator('p')
    .nth(1)
    .innerText()
  assert(
    restored.includes(recommended.name),
    `did not restore recommended: ${restored}`,
  )

  // Confirm assignment through dialog
  await confirmBtn.click()
  const dialog = page.getByRole('dialog')
  await dialog.waitFor({ state: 'visible', timeout: 10000 })
  const dialogText = await dialog.innerText()
  assert(
    dialogText.includes(recommended.name),
    `dialog missing selected developer: ${dialogText}`,
  )
  await dialog.getByRole('button', { name: /^Confirm Assignment$/i }).click()
  await page.waitForURL(/\/delivery-planning\/?$/, { timeout: 20000 })

  const after = await api(`/api/v1/delivery/flows/${prepared.flowId}/planning`, {
    cookie,
  })
  assert(
    after.json.planning?.selection?.isAssigned === true,
    'flow should be assigned',
  )
  assert(
    after.json.planning?.selection?.selectedResourceId === recommendedId ||
      after.json.planning?.flow?.deliveryPlan?.resourceId === recommendedId,
    'assigned resource should match recommendation',
  )

  results.push({
    scenario: 'selection-sync',
    ok: true,
    publicId: prepared.publicId,
    recommended: recommended.name,
    recommendedId,
  })

  // Reset + cleanup
  await enterAsPersona(page, 'OperateFlow Administrator')
  cookie = await getSessionCookie(page)
  await api('/api/v1/admin/demo-data/resource-allocations/reset', {
    method: 'POST',
    cookie,
    body: { confirmation: 'RESET DEMO RESOURCE ALLOCATIONS' },
  })
  await cleanupFixture(prepared.requestId, cookie)

  await browser.close()
  const reportPath = path.join(OUT_DIR, 'report.json')
  fs.writeFileSync(
    reportPath,
    JSON.stringify({ at: new Date().toISOString(), results }, null, 2),
  )
  console.log(JSON.stringify({ ok: true, results, reportPath }, null, 2))
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
