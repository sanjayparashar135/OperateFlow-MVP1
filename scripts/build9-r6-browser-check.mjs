/**
 * Build 9 Refinement 6 — Final visual polish browser validation.
 * Captures screenshots across personas/viewports. Artifacts stay outside Git
 * under scripts/artifacts/build9-r6/.
 */
import { chromium } from 'playwright'
import fs from 'node:fs'
import path from 'node:path'

const APP_URL = process.env.APP_URL ?? 'http://127.0.0.1:5173'
const API_URL = process.env.API_URL ?? 'http://127.0.0.1:3001'
const OUT_DIR = path.resolve('scripts/artifacts/build9-r6')
const VIEWPORTS = [
  { width: 1366, height: 768, name: '1366x768' },
  { width: 1440, height: 900, name: '1440x900' },
  { width: 1920, height: 1080, name: '1920x1080' },
]

const PERSONA_FLOWS = [
  {
    key: 'requester',
    title: 'Requester',
    paths: [
      { path: '/dashboard', expect: /Draft Requests|Pending Assessment|New Request/i },
      { path: '/intake', expect: /Intake Assistant|Welcome|Requirements/i },
      { path: '/requests', expect: /Browse|New Request|No requests|OF-REQ-|Status|Last updated/i },
    ],
  },
  {
    key: 'solution-architect',
    title: 'Solution Architect',
    paths: [
      {
        path: '/dashboard',
        expect: /Pending Assessment|Assessments in Progress|Recently Approved/i,
      },
      { path: '/architect', expect: /Needs Assessment|In Progress|Completed|All/i },
      { path: '/requests', expect: /Browse|Status|No requests|OF-REQ-|Last updated/i },
    ],
  },
  {
    key: 'project-manager',
    title: 'Project Manager',
    paths: [
      { path: '/dashboard', expect: /Pending Assessment|Recently Approved|Browse/i },
      { path: '/requests', expect: /Browse|Status|No requests|OF-REQ-|Last updated/i },
    ],
  },
  {
    key: 'development-lead',
    title: 'Development Lead',
    paths: [
      { path: '/dashboard', expect: /Pending Assessment|Recently Approved|Browse/i },
      { path: '/requests', expect: /Browse|Status|No requests|OF-REQ-|Last updated/i },
    ],
  },
  {
    key: 'developer',
    title: 'Developer',
    paths: [
      { path: '/dashboard', expect: /Pending Assessment|Recently Approved|Browse/i },
      { path: '/requests', expect: /Browse|Status|No requests|OF-REQ-|Last updated/i },
    ],
  },
  {
    key: 'operateflow-administrator',
    title: 'OperateFlow Administrator',
    paths: [
      { path: '/admin', expect: /AI executions|No AI executions|Success rate|System readiness/i },
      { path: '/admin/observability', expect: /Traces|observability|execution/i },
      { path: '/admin/debugger', expect: /Recent interactions|Trace/i },
      { path: '/admin/evaluations', expect: /Scenarios|evaluation/i },
      { path: '/admin/feedback', expect: /feedback|Identified|Open items|No feedback/i },
      { path: '/admin/prompts', expect: /Published|Candidate|prompt/i },
      { path: '/admin/config', expect: /Model configuration|Debug capture/i },
      { path: '/admin/templates', expect: /Technology|information areas|go-live/i },
      { path: '/admin/users', expect: /User directory|Create user/i },
      { path: '/admin/backend-data', expect: /Database|Danger zone|Reset Demo Data/i },
      { path: '/admin/health', expect: /Component status|connectivity|API/i },
    ],
  },
]

fs.mkdirSync(OUT_DIR, { recursive: true })

async function healthOk() {
  const response = await fetch(`${API_URL}/api/v1/health`)
  if (!response.ok) throw new Error(`API health failed: ${response.status}`)
  return response.json()
}

async function enterAsPersona(page, title) {
  await page.goto(`${APP_URL}/`, { waitUntil: 'networkidle' })
  // Prefer exact title match so "Developer" does not collide with nearby labels.
  const option = page
    .getByRole('option', { name: new RegExp(`^${title}\\b`, 'i') })
    .first()
  await option.waitFor({ state: 'visible', timeout: 20000 })
  await option.click()
  const enter = page.getByRole('button', { name: /^Enter Workspace$/i })
  await enter.waitFor({ state: 'visible', timeout: 10000 })
  await Promise.all([
    page.waitForURL((url) => {
      const path = url.pathname.replace(/\/$/, '') || '/'
      return path !== '/'
    }, { timeout: 20000 }),
    enter.click(),
  ])
  await page.waitForLoadState('networkidle')
  // Ensure the authenticated shell is mounted (not still the landing page).
  await page.getByRole('navigation').first().waitFor({ state: 'visible', timeout: 15000 })
}

async function shot(page, name) {
  const overflow = await page.evaluate(() => {
    const doc = document.documentElement
    return {
      horizontal: doc.scrollWidth > doc.clientWidth + 2,
      scrollWidth: doc.scrollWidth,
      clientWidth: doc.clientWidth,
    }
  })
  await page.screenshot({
    path: path.join(OUT_DIR, `${name}.png`),
    fullPage: true,
  })
  return overflow
}

async function run() {
  const results = {
    health: null,
    pageErrors: [],
    consoleErrors: [],
    checks: {},
    screenshots: [],
    defects: [],
  }

  results.health = await healthOk()

  const browser = await chromium.launch({ headless: true })
  try {
    const context = await browser.newContext({ viewport: VIEWPORTS[1] })
    const page = await context.newPage()
    page.on('pageerror', (error) => results.pageErrors.push(error.message))
    page.on('console', (msg) => {
      if (msg.type() !== 'error') return
      const text = msg.text()
      if (/401 \(Unauthorized\)/i.test(text)) return
      results.consoleErrors.push(text)
    })

    // Landing page across viewports
    for (const viewport of VIEWPORTS) {
      await page.setViewportSize(viewport)
      await page.goto(`${APP_URL}/`, { waitUntil: 'networkidle' })
      const body = await page.locator('body').innerText()
      results.checks[`landingHasBrand_${viewport.name}`] =
        /OperateFlow/i.test(body) &&
        /AI-Powered Delivery Coordination Platform/i.test(body)
      results.checks[`landingNoInternalTagline_${viewport.name}`] = !/Calm enterprise/i.test(
        body,
      )
      results.checks[`landingHasEnterWorkspace_${viewport.name}`] =
        (await page.getByRole('button', { name: /^Enter Workspace$/i }).count()) === 1
      results.checks[`landingPersonaOptions_${viewport.name}`] =
        (await page.getByRole('option').count()) >= 6
      const overflow = await shot(page, `landing-${viewport.name}`)
      results.checks[`landingNoOverflow_${viewport.name}`] = !overflow.horizontal
      results.screenshots.push(`landing-${viewport.name}.png`)
    }

    await page.setViewportSize(VIEWPORTS[1])

    for (const persona of PERSONA_FLOWS) {
      await enterAsPersona(page, persona.title)
      for (const item of persona.paths) {
        await page.goto(`${APP_URL}${item.path}`, { waitUntil: 'networkidle' })
        const key = `${persona.key}${item.path.replace(/\W+/g, '_')}`
        const bodyText = await page.locator('main, body').first().innerText()
        const contentOk = item.expect.test(bodyText)
        results.checks[`content_${key}`] = contentOk
        if (!contentOk) {
          results.defects.push(`Content mismatch for ${persona.key} ${item.path}`)
        }

        // Intake-specific presentation checks
        if (item.path === '/intake') {
          results.checks.intakeNoPercent =
            !/\d+\s*%/.test(bodyText) && !(await page.getByRole('progressbar').count())
          results.checks.intakeNoResolutionBadges = !/Unresolved|Confirmed TBD|Provided/i.test(
            bodyText,
          )
          results.checks.intakeHasFiveAreas =
            /Technology/i.test(bodyText) &&
            /Request type/i.test(bodyText) &&
            /Project code/i.test(bodyText) &&
            /Expected go-live/i.test(bodyText) &&
            /Expected business logic/i.test(bodyText)
          results.checks.intakeNoSparkleWelcomeCard = !(await page
            .locator('.border-of-ai-border')
            .count())
        }

        if (item.path === '/dashboard' && persona.key === 'requester') {
          results.checks.requesterSingleNewRequest =
            (await page.getByRole('button', { name: /^New Request$/i }).count()) === 1
          results.checks.requesterNoDuplicateIntakeCta = !(await page
            .getByRole('button', { name: /Start Intelligent Intake/i })
            .count())
          results.checks.requesterNoSparklePanel = !/Describe what the business needs/i.test(
            bodyText,
          )
        }

        for (const viewport of VIEWPORTS) {
          await page.setViewportSize(viewport)
          await page.waitForTimeout(150)
          const overflow = await shot(
            page,
            `${persona.key}${item.path.replace(/\W+/g, '_')}-${viewport.name}`,
          )
          results.checks[`noOverflow_${key}_${viewport.name}`] = !overflow.horizontal
          if (overflow.horizontal) {
            results.defects.push(
              `Horizontal overflow ${persona.key} ${item.path} @ ${viewport.name}`,
            )
          }
          results.screenshots.push(
            `${persona.key}${item.path.replace(/\W+/g, '_')}-${viewport.name}.png`,
          )
        }
        await page.setViewportSize(VIEWPORTS[1])
      }
    }

    // Open first architect request workbench if available
    await enterAsPersona(page, 'Solution Architect')
    await page.goto(`${APP_URL}/architect`, { waitUntil: 'networkidle' })
    const assessLink = page.getByRole('link', { name: /Assess|Continue|Open/i }).first()
    if (await assessLink.count()) {
      await assessLink.click()
      await page.waitForLoadState('networkidle')
      const bodyText = await page.locator('main, body').first().innerText()
      results.checks.architectWorkbenchOpened = /AI-Assisted Assessment|Effort Estimation|Requirements/i.test(
        bodyText,
      )
      results.checks.architectNoSparklesIcon = !(await page.locator('svg.lucide-sparkles').count())
      for (const viewport of VIEWPORTS) {
        await page.setViewportSize(viewport)
        await shot(page, `architect-workbench-${viewport.name}`)
        results.screenshots.push(`architect-workbench-${viewport.name}.png`)
      }
    } else {
      results.checks.architectWorkbenchOpened = 'no-queue-items'
    }
  } finally {
    await browser.close()
  }

  const failed = Object.entries(results.checks).filter(
    ([, value]) => value === false,
  )
  results.summary = {
    checkCount: Object.keys(results.checks).length,
    failedCount: failed.length,
    failedKeys: failed.map(([key]) => key),
    defectCount: results.defects.length,
    screenshotCount: results.screenshots.length,
    pageErrorCount: results.pageErrors.length,
    consoleErrorCount: results.consoleErrors.length,
  }

  fs.writeFileSync(
    path.join(OUT_DIR, 'results.json'),
    JSON.stringify(results, null, 2),
  )

  console.log(JSON.stringify(results.summary, null, 2))
  if (failed.length || results.defects.length) {
    process.exitCode = 1
  }
}

run().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
