import { chromium } from 'playwright'

const APP = 'http://127.0.0.1:5173'
const OUT = 'scripts/artifacts/build9-r6'

async function enter(page, title) {
  await page.goto(`${APP}/`, { waitUntil: 'networkidle' })
  await page
    .getByRole('option', { name: new RegExp(`^${title}\\b`, 'i') })
    .first()
    .click()
  await Promise.all([
    page.waitForURL((url) => {
      const path = url.pathname.replace(/\/$/, '') || '/'
      return path !== '/'
    }, { timeout: 20000 }),
    page.getByRole('button', { name: /^Enter Workspace$/i }).click(),
  ])
  await page.getByRole('navigation').first().waitFor({ state: 'visible' })
}

const browser = await chromium.launch({ headless: true })
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })

await enter(page, 'Requester')
await page.goto(`${APP}/dashboard`, { waitUntil: 'networkidle' })
await page.screenshot({
  path: `${OUT}/after-requester-dashboard-1440.png`,
  fullPage: true,
})
await page.goto(`${APP}/intake`, { waitUntil: 'networkidle' })
await page.screenshot({
  path: `${OUT}/after-requester-intake-1440.png`,
  fullPage: true,
})

await enter(page, 'Solution Architect')
await page.goto(`${APP}/dashboard`, { waitUntil: 'networkidle' })
await page.screenshot({
  path: `${OUT}/after-architect-dashboard-1440.png`,
  fullPage: true,
})
const link = page.getByRole('link', { name: /Continue|Assess|Open/i }).first()
if (await link.count()) {
  await link.click()
  await page.waitForLoadState('networkidle')
  await page.screenshot({
    path: `${OUT}/after-architect-workbench-1440.png`,
    fullPage: true,
  })
}

await browser.close()
console.log('rescaptured')
