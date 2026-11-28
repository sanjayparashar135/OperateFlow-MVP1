/**
 * Browser validation for Build 6 Refinement 8 (simplified Intelligent Intake).
 */
import { chromium } from 'playwright'

const APP_URL = process.env.APP_URL ?? 'http://127.0.0.1:5173'

const FIRST_MESSAGE = `We are working on an Asset Management Modernization project. Our finance team currently maintains asset information manually in Oracle ERP using data from Maximo, which causes discrepancies and delays.

We need a new OIC integration that automatically synchronizes new and updated asset records from Maximo to Oracle ERP every night. This is a high-priority requirement.`

async function enterAsRequester(page) {
  await page.goto(`${APP_URL}/`, { waitUntil: 'networkidle' })
  const select = page.locator('select').first()
  await select.waitFor({ timeout: 20000 })
  const options = await select.locator('option').allTextContents()
  const requester = options.find((text) => /requester/i.test(text))
  if (requester) await select.selectOption({ label: requester.trim() })
  await page.getByRole('button', { name: /Enter Workspace/i }).click()
  await page.waitForURL(/\/dashboard/, { timeout: 20000 })
}

async function run() {
  const browser = await chromium.launch({ headless: true })
  const results = { pageErrors: [], consoleErrors: [], checks: {} }
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
    page.on('pageerror', (error) => results.pageErrors.push(error.message))
    page.on('console', (msg) => {
      if (msg.type() === 'error') results.consoleErrors.push(msg.text())
    })

    await enterAsRequester(page)
    await page.goto(`${APP_URL}/intake`, { waitUntil: 'networkidle' })
    await page.getByText('AI Intake Assistant').waitFor({ timeout: 20000 })

    const composer = page.getByPlaceholder('Tell me what you need...')
    await composer.fill(FIRST_MESSAGE)
    await page.getByRole('button', { name: /^Send$/ }).click()
    await page.waitForURL(/\/intake\/[\w-]+/, { timeout: 20000 })
    await page.waitForFunction(
      () => !/Analyzing your message/i.test(document.body.innerText),
      { timeout: 120000 },
    )
    await page.waitForTimeout(1500)

    // If platform/type options appear, answer them.
    const sendAnswers = page.getByRole('button', { name: /Send answers/i })
    const oic = page.locator('button', { hasText: /Oracle Integration Cloud/i }).first()
    if (await oic.isEnabled().catch(() => false)) {
      await oic.click()
      const neu = page.locator('button', { hasText: /^New integration$/i }).first()
      if (await neu.isVisible().catch(() => false)) await neu.click()
      if (await sendAnswers.isVisible().catch(() => false)) await sendAnswers.click()
      await page.waitForFunction(
        () => !/Analyzing your message/i.test(document.body.innerText),
        { timeout: 120000 },
      )
    }

    await composer.fill('Sanjay and email is sanjay@abc.com')
    await page.getByRole('button', { name: /^Send$/ }).click()
    await page.waitForFunction(
      () => !/Analyzing your message/i.test(document.body.innerText),
      { timeout: 120000 },
    )
    await page.waitForTimeout(1000)

    const afterContact = await page.evaluate(() => document.body.innerText)
    const acOptionsUnderContact =
      /Who is the main business contact/i.test(afterContact) &&
      (await page.locator('button:enabled', { hasText: /^Confirm$/i }).count()) > 0 &&
      (await page.locator('button:enabled', { hasText: /Request changes/i }).count()) > 0 &&
      !/acceptance criteria/i.test(afterContact)

    // Confirm AC if present.
    const confirm = page.locator('button', { hasText: /^Confirm$/i }).first()
    if (await confirm.isEnabled().catch(() => false)) {
      await confirm.click()
      await page.waitForFunction(
        () => !/Analyzing your message/i.test(document.body.innerText),
        { timeout: 120000 },
      )
    } else {
      await composer.fill('Confirm')
      await page.getByRole('button', { name: /^Send$/ }).click()
      await page.waitForFunction(
        () => !/Analyzing your message/i.test(document.body.innerText),
        { timeout: 120000 },
      )
    }

    await composer.fill('looks good.')
    await page.getByRole('button', { name: /^Send$/ }).click()
    await page.waitForFunction(
      () => !/Analyzing your message/i.test(document.body.innerText),
      { timeout: 120000 },
    )
    await page.waitForTimeout(1500)

    const finalText = await page.evaluate(() => document.body.innerText)
    const summaryProbe = await page.evaluate(() => {
      const headings = Array.from(document.querySelectorAll('h2, p, dt, dd, span'))
      const consumer = headings.find((el) =>
        /Target\s*\/\s*Consumer|Consumer System/i.test(el.textContent ?? ''),
      )
      const value =
        consumer?.parentElement?.querySelector('dd')?.textContent ??
        consumer?.nextElementSibling?.textContent ??
        ''
      return {
        consumerValue: value.trim(),
        summaryRegion: document.body.innerText,
      }
    })
    const reviewSubmitVisible = await page
      .getByRole('button', { name: /Review & Submit/i })
      .count()

    results.checks = {
      blankScreen: finalText.trim().length < 40,
      pageErrors: results.pageErrors,
      noTechnicalReviewAfterLooksGood: !/failure handling|logging and monitoring|transformation|authentication method/i.test(
        finalText,
      ),
      completionMessage: /requirement is ready/i.test(finalText),
      reviewSubmitAction: reviewSubmitVisible > 0,
      summaryHasMaximo: /Maximo/i.test(finalText),
      summaryHasOracleErp: /Oracle ERP/i.test(finalText),
      // User message itself contains "Oracle ERP every night"; check captured value only.
      summaryNotPolluted: !/every night|high-pr/i.test(
        summaryProbe.consumerValue || '',
      ),
      consumerValue: summaryProbe.consumerValue,
      contactCaptured: /sanjay@abc\.com/i.test(finalText),
      noAcOptionsUnderContactQuestion: !acOptionsUnderContact,
    }
  } finally {
    await browser.close()
  }

  console.log('BROWSER_VALIDATION_REPORT')
  console.log(JSON.stringify(results, null, 2))

  const failed =
    results.checks.blankScreen ||
    results.pageErrors.length > 0 ||
    !results.checks.completionMessage ||
    !results.checks.reviewSubmitAction ||
    !results.checks.noTechnicalReviewAfterLooksGood ||
    !results.checks.noAcOptionsUnderContactQuestion ||
    results.checks.summaryNotPolluted === false

  if (failed) process.exitCode = 1
}

run().catch((error) => {
  console.error(error instanceof Error ? error.message : error)
  process.exitCode = 1
})
