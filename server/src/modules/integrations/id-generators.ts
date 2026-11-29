import type { PrismaClient } from '../../db/prisma.js'

type Tx = Omit<
  PrismaClient,
  '$connect' | '$disconnect' | '$on' | '$transaction' | '$extends'
>

/**
 * Generate unique ServiceNow-style request numbers (e.g. RITM0040123).
 * Retries on collision within the uniqueness constraint.
 */
export async function generateSnowNumber(tx: Tx): Promise<string> {
  for (let attempt = 0; attempt < 12; attempt += 1) {
    const count = await tx.serviceNowStg.count()
    const candidate = `RITM${String(400000 + count + 1 + attempt).padStart(7, '0')}`
    const existing = await tx.serviceNowStg.findUnique({
      where: { snowNumber: candidate },
      select: { id: true },
    })
    if (!existing) return candidate
  }
  return `RITM${Date.now().toString().slice(-7)}${Math.floor(Math.random() * 90 + 10)}`
}

/**
 * Generate unique Jira-style issue keys (e.g. JIRA-1042).
 * Preserves the prior numeric sequence (1000 + count + 1) with a JIRA prefix.
 */
export async function generateJiraIssueKey(tx: Tx): Promise<string> {
  for (let attempt = 0; attempt < 12; attempt += 1) {
    const count = await tx.jiraStg.count()
    const candidate = `JIRA-${1000 + count + 1 + attempt}`
    const existing = await tx.jiraStg.findUnique({
      where: { issueKey: candidate },
      select: { id: true },
    })
    if (!existing) return candidate
  }
  return `JIRA-${Date.now().toString().slice(-6)}${Math.floor(Math.random() * 90 + 10)}`
}
