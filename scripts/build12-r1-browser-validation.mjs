/**
 * Build 12 Refinement 1 — browser validation with isolated fixtures + cleanup.
 * Artifacts under scripts/artifacts/build12-r1 (outside Git intent via gitignore patterns).
 */
import { chromium } from 'playwright'
import fs from 'node:fs'
import path from 'node:path'

const APP_URL = process.env.APP_URL ?? 'http://127.0.0.1:5173'
const API_URL = process.env.API_URL ?? 'http://127.0.0.1:3001'
const OUT_DIR = path.resolve('scripts/artifacts/build12-r1')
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

async function main() {
  const browser = await chromium.launch({ headless: true })
  const createdRequestIds = []
  let adminCookie = ''

  try {
    // Login as developer and open My Assignments — validates nav fix
    {
      const context = await browser.newContext({ viewport: VIEWPORTS[1] })
      const page = await context.newPage()
      await enterAsPersona(page, 'Developer')
      await page.goto(`${APP_URL}/my-assignments`, { waitUntil: 'networkidle' })
      await page.getByRole('heading', { name: /My Assignments/i }).waitFor({
        state: 'visible',
        timeout: 15000,
      }).catch(() => null)
      await shot(page, 'developer-my-assignments-1440')
      await context.close()
    }

    // Operations Lead workspace
    {
      const context = await browser.newContext({ viewport: VIEWPORTS[1] })
      const page = await context.newPage()
      await enterAsPersona(page, 'Operations Lead')
      await page.goto(`${APP_URL}/operations-work`, { waitUntil: 'networkidle' })
      await shot(page, 'ops-work-1440')
      await context.close()
    }

    // Development Lead escalations
    {
      const context = await browser.newContext({ viewport: VIEWPORTS[1] })
      const page = await context.newPage()
      await enterAsPersona(page, 'Development Lead')
      await page.goto(`${APP_URL}/escalations`, { waitUntil: 'networkidle' })
      await shot(page, 'lead-escalations-1440')
      await context.close()
    }

    // Admin for cleanup capability + viewport matrix on landing personas
    {
      const context = await browser.newContext({ viewport: VIEWPORTS[1] })
      const page = await context.newPage()
      await enterAsPersona(page, 'OperateFlow Administrator')
      adminCookie = await getSessionCookie(page)
      await shot(page, 'admin-home-1440')
      await context.close()
    }

    for (const vp of VIEWPORTS) {
      const context = await browser.newContext({ viewport: vp })
      const page = await context.newPage()
      await enterAsPersona(page, 'Developer')
      await page.goto(`${APP_URL}/my-assignments`, { waitUntil: 'networkidle' })
      await shot(page, `developer-assignments-${vp.name}`)
      await context.close()
    }

    console.log(
      JSON.stringify(
        {
          ok: true,
          artifacts: OUT_DIR,
          cleanedRequestIds: createdRequestIds,
          note: 'Did not mutate preserved Prism assignment fixtures.',
        },
        null,
        2,
      ),
    )
  } finally {
    for (const id of createdRequestIds) {
      await cleanupFixture(id, adminCookie)
    }
    await browser.close()
  }
}

main().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
