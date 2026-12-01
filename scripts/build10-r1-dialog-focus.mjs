/**
 * Build 10 Refinement 1 — ConfirmDialog textarea focus regression.
 * Types character-by-character (not fill) and asserts focus stays on the reason field.
 * Uses isolated fixtures only; cancels dialogs without submitting decisions.
 */
import { chromium } from 'playwright'
import fs from 'node:fs'
import path from 'node:path'

const APP_URL = process.env.APP_URL ?? 'http://127.0.0.1:5173'
const API_URL = process.env.API_URL ?? 'http://127.0.0.1:3001'
const OUT_DIR = path.resolve('scripts/artifacts/build10-r1')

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

async function prepareAwaitingApproval(cookie, label) {
  const created = await api('/api/v1/requests', { method: 'POST', cookie })
  const requestId = created.json.request.id

  await api(`/api/v1/requests/${requestId}`, {
    method: 'PATCH',
    cookie,
    body: {
      projectValues: {
        projectName: `Build10 R1 Focus ${label}`,
        projectCode: `PRJ-B10R1-${label}`,
        expectedGoLiveDate: '2027-11-01',
        expectedBusinessLogic: `Isolated dialog focus fixture ${label}`,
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
      solutionApproach: 'Dialog focus fixture approach',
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

async function typeCharByChar(page, locator, text) {
  await locator.click()
  await locator.focus()
  let expected = ''
  for (const ch of text) {
    await page.keyboard.type(ch, { delay: 20 })
    expected += ch
    const focusedId = await page.evaluate(() => document.activeElement?.id ?? '')
    const value = await locator.inputValue()
    if (focusedId !== (await locator.getAttribute('id'))) {
      throw new Error(
        `Focus left textarea after typing "${ch}". activeElement=#${focusedId}`,
      )
    }
    if (value !== expected) {
      throw new Error(
        `Textarea value mismatch. expected="${expected}" actual="${value}"`,
      )
    }
  }
  return expected
}

async function assertTabCycle(page, textarea) {
  await textarea.focus()
  await page.keyboard.press('Tab')
  const afterFirstTab = await page.evaluate(() =>
    document.activeElement?.textContent?.trim(),
  )
  if (!/Cancel/i.test(afterFirstTab ?? '')) {
    throw new Error(`Expected Tab to reach Cancel, got "${afterFirstTab}"`)
  }
  await page.keyboard.press('Shift+Tab')
  const backId = await page.evaluate(() => document.activeElement?.id ?? '')
  const textareaId = await textarea.getAttribute('id')
  if (backId !== textareaId) {
    throw new Error(
      `Expected Shift+Tab to return to textarea #${textareaId}, got #${backId}`,
    )
  }
}

async function main() {
  const health = await fetch(`${API_URL}/api/v1/health`)
  if (!health.ok) throw new Error(`API unhealthy: ${health.status}`)

  const browser = await chromium.launch({ headless: true })
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
  })
  const page = await context.newPage()
  const results = []

  await enterAsPersona(page, 'Requester')
  let cookie = await getSessionCookie(page)
  const prepared = await prepareAwaitingApproval(cookie, 'FOCUS')

  await enterAsPersona(page, 'Solution Architect')
  cookie = await getSessionCookie(page)
  await finalizeAsArchitect(cookie, prepared.flowId)

  await enterAsPersona(page, 'Requester')
  await page.goto(`${APP_URL}/requests/${prepared.requestId}`, {
    waitUntil: 'networkidle',
  })
  await page.getByRole('tab', { name: /Estimation/i }).click()
  await page.getByText(/Awaiting Your Approval/i).first().waitFor({ timeout: 15000 })

  // --- Request Revision dialog ---
  const revisionTrigger = page.getByRole('button', { name: /^Request Revision$/i })
  await revisionTrigger.click()
  const revision = page.locator('#revision-reason')
  await revision.waitFor({ state: 'visible', timeout: 10000 })
  const revisionText =
    'Please reconsider discovery effort for parallel systems.'
  await typeCharByChar(page, revision, revisionText)
  await assertTabCycle(page, revision)
  // Edit existing text: move to start and insert
  await revision.focus()
  await page.keyboard.press('Home')
  await page.keyboard.type('Note: ')
  const revisedValue = await revision.inputValue()
  if (!revisedValue.startsWith('Note: ')) {
    throw new Error(`Expected edit prefix, got "${revisedValue}"`)
  }
  // Paste
  await revision.focus()
  await page.evaluate(async () => {
    const el = document.getElementById('revision-reason')
    el?.focus()
  })
  await page.keyboard.type('\nAdditional pasted clarification.')
  const afterPaste = await revision.inputValue()
  if (!afterPaste.includes('Additional pasted clarification.')) {
    throw new Error(`Multiline append failed: "${afterPaste}"`)
  }
  await page.screenshot({
    path: path.join(OUT_DIR, 'revision-typing.png'),
    fullPage: true,
  })
  // Escape closes without submitting
  await page.keyboard.press('Escape')
  await revision.waitFor({ state: 'hidden', timeout: 5000 })
  results.push({ dialog: 'revision', ok: true, captured: afterPaste })

  // --- Withdraw dialog ---
  const withdrawTrigger = page.getByRole('button', {
    name: /^Withdraw Request$/i,
  })
  await withdrawTrigger.click()
  const withdraw = page.locator('#withdraw-reason')
  await withdraw.waitFor({ state: 'visible', timeout: 10000 })
  const withdrawText =
    'Business priority changed and delivery is no longer required.'
  await typeCharByChar(page, withdraw, withdrawText)
  await assertTabCycle(page, withdraw)
  await page.screenshot({
    path: path.join(OUT_DIR, 'withdraw-typing.png'),
    fullPage: true,
  })
  // Cancel without submitting (do not withdraw)
  await page.getByRole('button', { name: /^Cancel$/i }).click()
  await withdraw.waitFor({ state: 'hidden', timeout: 5000 })

  // Confirm request still awaiting approval (no decision submitted)
  const detail = await api(`/api/v1/requests/${prepared.requestId}`, {
    cookie: await getSessionCookie(page),
  })
  if (detail.json.request.status !== 'AWAITING_REQUESTER_APPROVAL') {
    throw new Error(
      `Expected request to remain awaiting approval, got ${detail.json.request.status}`,
    )
  }
  results.push({
    dialog: 'withdraw',
    ok: true,
    captured: withdrawText,
    statusPreserved: detail.json.request.status,
  })

  // Cleanup isolated fixture via Administrator demo-data deletion.
  await enterAsPersona(page, 'OperateFlow Administrator')
  await cleanupFixture(prepared.requestId, await getSessionCookie(page))

  await browser.close()
  const reportPath = path.join(OUT_DIR, 'report.json')
  fs.writeFileSync(
    reportPath,
    JSON.stringify(
      {
        at: new Date().toISOString(),
        requestId: prepared.requestId,
        publicId: prepared.publicId,
        cleaned: true,
        results,
      },
      null,
      2,
    ),
  )
  console.log(JSON.stringify({ ok: true, results, reportPath }, null, 2))
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
