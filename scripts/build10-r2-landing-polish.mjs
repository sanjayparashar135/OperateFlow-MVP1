/**
 * Build 10 Refinement 2 — Landing page polish visual validation.
 * Viewports + persona role-label selection. Does not mutate demo business data.
 */
import { chromium } from 'playwright'
import fs from 'node:fs'
import path from 'node:path'

const APP_URL = process.env.APP_URL ?? 'http://127.0.0.1:5173'
const OUT_DIR = path.resolve('scripts/artifacts/build10-r2')
const VIEWPORTS = [
  { width: 1366, height: 768, name: '1366x768' },
  { width: 1440, height: 900, name: '1440x900' },
  { width: 1920, height: 1080, name: '1920x1080' },
]
const ROLE_LABELS = [
  'Requester',
  'Solution Architect',
  'Project Manager',
  'Development Lead',
  'Developer',
  'OperateFlow Administrator',
]

fs.mkdirSync(OUT_DIR, { recursive: true })

async function main() {
  const browser = await chromium.launch({ headless: true })
  const findings = []

  for (const vp of VIEWPORTS) {
    const context = await browser.newContext({ viewport: vp })
    const page = await context.newPage()
    await page.goto(`${APP_URL}/`, { waitUntil: 'networkidle' })

    // Must not show corner brand duplicate or persona personal names.
    const bodyText = await page.locator('body').innerText()
    const hasTagline = /Smarter Coordination\. Complete Visibility\. Faster Delivery\./.test(
      bodyText,
    )
    const hasPositioning = /AI-Powered Delivery Coordination Platform/.test(
      bodyText,
    )
    const hasPersonaHeading = /Enter as a persona/.test(bodyText)
    const hasRemovedDescription =
      !/Explore implemented intake, assessment,\s*estimation, and AI governance capabilities\./i.test(
        bodyText,
      )
    const hasPersonalNames = /Alex Requester|Sam Architect|Jordan Manager|Casey Lead|Riley Developer|Morgan Admin/.test(
      bodyText,
    )
    const brandCount = await page.getByRole('heading', { name: /^OperateFlow$/i }).count()

    // Header should not contain a second OperateFlow mark+name cluster.
    const headerText = await page.locator('header').innerText()
    const headerHasOperateFlowName = /OperateFlow/.test(headerText)

    for (const label of ROLE_LABELS) {
      const option = page.getByRole('option', {
        name: new RegExp(`^${label}$`, 'i'),
      })
      await option.waitFor({ state: 'visible', timeout: 15000 })
      await option.click()
      const selected = await option.getAttribute('aria-selected')
      if (selected !== 'true') {
        throw new Error(`${vp.name}: failed to select ${label}`)
      }
    }

    await page.screenshot({
      path: path.join(OUT_DIR, `landing-${vp.name}.png`),
      fullPage: true,
    })

    findings.push({
      viewport: vp.name,
      hasTagline,
      hasPositioning,
      hasPersonaHeading,
      hasRemovedDescription,
      hasPersonalNames,
      brandHeadingCount: brandCount,
      headerHasOperateFlowName,
      ok:
        hasTagline &&
        hasPositioning &&
        hasPersonaHeading &&
        hasRemovedDescription &&
        !hasPersonalNames &&
        brandCount === 1 &&
        !headerHasOperateFlowName,
    })

    await context.close()
  }

  // Functional enter for one persona, then leave via logout path if possible.
  {
    const context = await browser.newContext({
      viewport: { width: 1440, height: 900 },
    })
    const page = await context.newPage()
    await page.goto(`${APP_URL}/`, { waitUntil: 'networkidle' })
    await page.getByRole('option', { name: /^Requester$/i }).click()
    await Promise.all([
      page.waitForURL((url) => {
        const p = url.pathname.replace(/\/$/, '') || '/'
        return p !== '/'
      }, { timeout: 20000 }),
      page.getByRole('button', { name: /^Enter Workspace$/i }).click(),
    ])
    await page.getByRole('navigation').first().waitFor({ state: 'visible', timeout: 15000 })
    findings.push({ enterWorkspace: 'Requester', ok: true })
    await context.close()
  }

  await browser.close()
  const ok = findings.every((item) => item.ok)
  const reportPath = path.join(OUT_DIR, 'report.json')
  fs.writeFileSync(
    reportPath,
    JSON.stringify({ at: new Date().toISOString(), ok, findings }, null, 2),
  )
  console.log(JSON.stringify({ ok, findings, reportPath }, null, 2))
  if (!ok) process.exit(1)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
