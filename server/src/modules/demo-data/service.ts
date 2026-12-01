import { execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Prisma } from '../../generated/prisma/client.js'
import type { Env } from '../../config/env.js'
import type { PrismaClient } from '../../db/prisma.js'
import { recordAdminAudit } from '../ai-admin/audit.js'
import {
  DEMO_TABLE_CATALOG,
  getDemoTable,
  type DemoTableKey,
} from './catalog.js'
import { assertDemoDataManagementAllowed } from './safety.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, '../../../..')

const SENSITIVE_FIELD_PATTERN =
  /(password|token|secret|credential|hash|authorization|cookie)/i

type Delegate = {
  count: (args?: unknown) => Promise<number>
  findMany: (args?: unknown) => Promise<Record<string, unknown>[]>
  findUnique: (args?: unknown) => Promise<Record<string, unknown> | null>
  update: (args?: unknown) => Promise<Record<string, unknown>>
  delete: (args?: unknown) => Promise<Record<string, unknown>>
  deleteMany: (args?: unknown) => Promise<{ count: number }>
}

function delegateFor(
  prisma: PrismaClient,
  key: DemoTableKey,
): Delegate {
  const map = prisma as unknown as Record<string, Delegate>
  const delegate = map[key]
  if (!delegate) {
    throw Object.assign(new Error(`Unsupported table: ${key}`), {
      statusCode: 400,
    })
  }
  return delegate
}

function redactRecord(
  record: Record<string, unknown>,
  protectedValues?: boolean,
): Record<string, unknown> {
  const next: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(record)) {
    if (protectedValues || SENSITIVE_FIELD_PATTERN.test(key)) {
      if (SENSITIVE_FIELD_PATTERN.test(key)) {
        next[key] = '[redacted]'
        continue
      }
    }
    next[key] = value
  }
  return next
}

export async function listDemoTables(prisma: PrismaClient, env: Env) {
  assertDemoDataManagementAllowed(env)
  const tables = await Promise.all(
    DEMO_TABLE_CATALOG.map(async (table) => {
      const count = await delegateFor(prisma, table.key).count()
      return {
        ...table,
        recordCount: count,
      }
    }),
  )
  return { environment: assertDemoDataManagementAllowed(env), tables }
}

export async function queryDemoTableRows(
  prisma: PrismaClient,
  env: Env,
  input: {
    tableKey: string
    q?: string
    page?: number
    pageSize?: number
    sortBy?: string
    sortDir?: 'asc' | 'desc'
  },
) {
  assertDemoDataManagementAllowed(env)
  const table = getDemoTable(input.tableKey)
  if (!table || !table.canView) {
    throw Object.assign(new Error('Table viewing is not supported'), {
      statusCode: 403,
    })
  }

  const page = Math.max(1, input.page ?? 1)
  const pageSize = Math.min(100, Math.max(1, input.pageSize ?? 25))
  const skip = (page - 1) * pageSize
  const delegate = delegateFor(prisma, table.key)

  const where =
    input.q?.trim() && table.searchFields?.length
      ? {
          OR: table.searchFields.map((field) => ({
            [field]: {
              contains: input.q!.trim(),
              mode: 'insensitive',
            },
          })),
        }
      : undefined

  const fallbackSort =
    table.key === 'aiSystemSetting'
      ? { key: 'asc' as const }
      : table.key === 'user' || table.key === 'session'
        ? { createdAt: 'desc' as const }
        : { id: 'desc' as const }

  const orderBy =
    input.sortBy && /^[a-zA-Z0-9_]+$/.test(input.sortBy)
      ? { [input.sortBy]: input.sortDir === 'desc' ? 'desc' : 'asc' }
      : fallbackSort

  const [total, rows] = await Promise.all([
    delegate.count({ where }),
    delegate.findMany({
      where,
      orderBy,
      skip,
      take: pageSize,
    }),
  ])

  return {
    table,
    total,
    page,
    pageSize,
    rows: rows.map((row) => redactRecord(row, table.protectedValues)),
  }
}

export async function getDemoTableRow(
  prisma: PrismaClient,
  env: Env,
  tableKey: string,
  id: string,
) {
  assertDemoDataManagementAllowed(env)
  const table = getDemoTable(tableKey)
  if (!table || !table.canView) {
    throw Object.assign(new Error('Table viewing is not supported'), {
      statusCode: 403,
    })
  }
  const where =
    table.key === 'aiSystemSetting' ? { key: id } : { id }
  const row = await delegateFor(prisma, table.key).findUnique({
    where,
  })
  if (!row) {
    throw Object.assign(new Error('Record not found'), { statusCode: 404 })
  }
  return {
    table,
    row: redactRecord(row, table.protectedValues),
  }
}

export async function updateDemoTableRow(
  prisma: PrismaClient,
  env: Env,
  actorId: string,
  input: {
    tableKey: string
    id: string
    values: Record<string, unknown>
  },
) {
  assertDemoDataManagementAllowed(env)
  const table = getDemoTable(input.tableKey)
  if (!table || !table.canEdit || !table.editableFields?.length) {
    throw Object.assign(new Error('Editing is not supported for this table'), {
      statusCode: 403,
    })
  }

  const allowed = new Set(table.editableFields)
  const data: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(input.values)) {
    if (!allowed.has(key)) {
      throw Object.assign(new Error(`Field is not editable: ${key}`), {
        statusCode: 400,
      })
    }
    if (SENSITIVE_FIELD_PATTERN.test(key)) {
      throw Object.assign(new Error(`Field is protected: ${key}`), {
        statusCode: 400,
      })
    }
    data[key] = value
  }
  if (Object.keys(data).length === 0) {
    throw Object.assign(new Error('No editable fields provided'), {
      statusCode: 400,
    })
  }

  const updated = await delegateFor(prisma, table.key).update({
    where: { id: input.id },
    data,
  })

  await recordAdminAudit(prisma, {
    actorId,
    action: 'demo_data.row_update',
    targetType: table.key,
    targetId: input.id,
    details: { fields: Object.keys(data) } as Prisma.InputJsonValue,
  })

  return { table, row: redactRecord(updated, table.protectedValues) }
}

async function deleteSingleRow(
  prisma: PrismaClient,
  tableKey: DemoTableKey,
  id: string,
): Promise<number> {
  if (tableKey === 'serviceNowStg' || tableKey === 'jiraStg') {
    throw Object.assign(
      new Error(
        'Deleting individual staging rows would leave submitted requests inconsistent. Use Delete Business Request instead.',
      ),
      { statusCode: 400 },
    )
  }

  if (tableKey === 'intakeRequest') {
    return deleteBusinessRequest(prisma, id)
  }

  await delegateFor(prisma, tableKey).delete({ where: { id } })
  return 1
}

export async function deleteDemoTableRows(
  prisma: PrismaClient,
  env: Env,
  actorId: string,
  input: { tableKey: string; ids: string[] },
) {
  assertDemoDataManagementAllowed(env)
  const table = getDemoTable(input.tableKey)
  if (!table || !table.canDelete) {
    throw Object.assign(new Error('Deletion is not supported for this table'), {
      statusCode: 403,
    })
  }
  if (!input.ids.length) {
    throw Object.assign(new Error('No record identifiers provided'), {
      statusCode: 400,
    })
  }

  let affected = 0
  for (const id of input.ids) {
    affected += await deleteSingleRow(prisma, table.key, id)
  }

  await recordAdminAudit(prisma, {
    actorId,
    action: 'demo_data.row_delete',
    targetType: table.key,
    details: {
      ids: input.ids,
      affectedRows: affected,
    } as Prisma.InputJsonValue,
  })

  return { table, affectedRows: affected, ids: input.ids }
}

export async function deleteBusinessRequest(
  prisma: PrismaClient,
  requestId: string,
): Promise<number> {
  const request = await prisma.intakeRequest.findUnique({
    where: { id: requestId },
    select: { id: true },
  })
  if (!request) {
    throw Object.assign(new Error('Business request not found'), {
      statusCode: 404,
    })
  }

  return prisma.$transaction(async (tx) => {
    const conversations = await tx.intakeConversation.findMany({
      where: { requestId },
      select: { id: true },
    })
    const conversationIds = conversations.map((item) => item.id)
    const messages = conversationIds.length
      ? await tx.intakeMessage.findMany({
          where: { conversationId: { in: conversationIds } },
          select: { id: true },
        })
      : []
    const messageIds = messages.map((item) => item.id)

    const traces = await tx.aiTrace.findMany({
      where: { requestId },
      select: { id: true },
    })
    const traceIds = traces.map((item) => item.id)
    const spans = traceIds.length
      ? await tx.aiSpan.findMany({
          where: { traceId: { in: traceIds } },
          select: { id: true },
        })
      : []
    const spanIds = spans.map((item) => item.id)

    let affected = 0
    if (traceIds.length || messageIds.length) {
      affected += (
        await tx.aiFeedbackItem.deleteMany({
          where: {
            OR: [
              ...(traceIds.length ? [{ traceId: { in: traceIds } }] : []),
              ...(messageIds.length ? [{ messageId: { in: messageIds } }] : []),
            ],
          },
        })
      ).count
    }
    if (spanIds.length) {
      affected += (
        await tx.aiDebugCapture.deleteMany({
          where: { spanId: { in: spanIds } },
        })
      ).count
      affected += (
        await tx.aiSpan.deleteMany({ where: { id: { in: spanIds } } })
      ).count
    }
    if (traceIds.length) {
      affected += (
        await tx.aiTrace.deleteMany({ where: { id: { in: traceIds } } })
      ).count
    }
    affected += (
      await tx.resourceAllocation.deleteMany({ where: { requestId } })
    ).count
    affected += (
      await tx.deliveryPlan.deleteMany({ where: { requestId } })
    ).count
    affected += (
      await tx.deliveryPlanningRecommendation.deleteMany({
        where: { requestId },
      })
    ).count
    affected += (
      await tx.estimationDecision.deleteMany({ where: { requestId } })
    ).count
    affected += (
      await tx.flowEstimationSnapshot.deleteMany({ where: { requestId } })
    ).count
    affected += (
      await tx.estimationPackage.deleteMany({ where: { requestId } })
    ).count
    affected += (
      await tx.requestHistoryEvent.deleteMany({ where: { requestId } })
    ).count
    affected += (
      await tx.stagingComment.deleteMany({ where: { requestId } })
    ).count
    affected += (
      await tx.flowAssessment.deleteMany({ where: { requestId } })
    ).count
    affected += (await tx.jiraStg.deleteMany({ where: { requestId } })).count
    affected += (
      await tx.serviceNowStg.deleteMany({ where: { requestId } })
    ).count
    if (conversationIds.length) {
      affected += (
        await tx.intakeMessage.deleteMany({
          where: { conversationId: { in: conversationIds } },
        })
      ).count
      affected += (
        await tx.intakeConversation.deleteMany({
          where: { id: { in: conversationIds } },
        })
      ).count
    }
    affected += (await tx.intakeFlow.deleteMany({ where: { requestId } })).count
    affected += (
      await tx.intakeRequest.deleteMany({ where: { id: requestId } })
    ).count
    return affected
  })
}

export async function deleteBusinessRequestAction(
  prisma: PrismaClient,
  env: Env,
  actorId: string,
  requestId: string,
) {
  assertDemoDataManagementAllowed(env)
  const affectedRows = await deleteBusinessRequest(prisma, requestId)
  await recordAdminAudit(prisma, {
    actorId,
    action: 'demo_data.delete_business_request',
    targetType: 'intakeRequest',
    targetId: requestId,
    details: { affectedRows } as Prisma.InputJsonValue,
  })
  return { affectedRows, requestId }
}

export async function countResetTargets(prisma: PrismaClient) {
  const [
    intakeRequests,
    intakeFlows,
    conversations,
    messages,
    assessments,
    serviceNow,
    jira,
    traces,
    spans,
    debugCaptures,
    feedback,
    evaluationRuns,
    evaluationScenarioResults,
  ] = await Promise.all([
    prisma.intakeRequest.count(),
    prisma.intakeFlow.count(),
    prisma.intakeConversation.count(),
    prisma.intakeMessage.count(),
    prisma.flowAssessment.count(),
    prisma.serviceNowStg.count(),
    prisma.jiraStg.count(),
    prisma.aiTrace.count(),
    prisma.aiSpan.count(),
    prisma.aiDebugCapture.count(),
    prisma.aiFeedbackItem.count(),
    prisma.evaluationRun.count(),
    prisma.evaluationScenarioResult.count(),
  ])

  return {
    businessTransactions: {
      intakeRequests,
      intakeFlows,
      conversations,
      messages,
      assessments,
      serviceNow,
      jira,
    },
    aiOperations: {
      traces,
      spans,
      debugCaptures,
      feedback,
      evaluationRuns,
      evaluationScenarioResults,
    },
  }
}

export async function previewDemoReset(prisma: PrismaClient, env: Env) {
  const environment = assertDemoDataManagementAllowed(env)
  const counts = await countResetTargets(prisma)
  const preserved = {
    users: await prisma.user.count(),
    sessions: await prisma.session.count(),
    templates: await prisma.intakeTemplate.count(),
    templateFields: await prisma.intakeTemplateField.count(),
    promptVersions: await prisma.aiPromptVersion.count(),
    modelConfigs: await prisma.aiModelConfigVersion.count(),
    evaluationScenarios: await prisma.evaluationScenario.count(),
    systemSettings: await prisma.aiSystemSetting.count(),
  }
  return {
    environment,
    counts,
    preserved,
    willDelete: {
      businessTransactions: true,
      aiOperationsOptional: true,
    },
    willPreserve: [
      'Database schema',
      'Personas / users',
      'Published templates',
      'Prompt versions',
      'Model configurations',
      'Evaluation scenario definitions',
      'Administrator settings',
      'Credentials',
      'Application source code',
      'Required audit records',
    ],
    backupDestination: path.join(ROOT, 'backups'),
  }
}

export function createLocalDatabaseBackup(databaseUrl: string): string {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-')
  const backupDir = path.join(ROOT, 'backups')
  mkdirSync(backupDir, { recursive: true })
  const backupPath = path.join(
    backupDir,
    `operateflow-demo-backup-${stamp}.sql`,
  )

  try {
    execFileSync('pg_dump', [databaseUrl, '-f', backupPath], {
      stdio: ['ignore', 'pipe', 'pipe'],
    })
  } catch {
    try {
      const dump = execFileSync(
        'docker',
        [
          'exec',
          'operateflow-postgres',
          'pg_dump',
          '-U',
          'operateflow',
          'operateflow',
        ],
        { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 },
      )
      writeFileSync(backupPath, dump, 'utf8')
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      throw Object.assign(
        new Error(
          `Backup failed (pg_dump / docker exec required). ${message}. Aborting reset.`,
        ),
        { statusCode: 500 },
      )
    }
  }

  writeFileSync(
    `${backupPath}.meta.json`,
    JSON.stringify(
      {
        createdAt: new Date().toISOString(),
        databaseUrlRedacted: databaseUrl.replace(/:[^:@/]+@/, ':***@'),
        purpose: 'Build 8 Backend Data Management reset',
      },
      null,
      2,
    ),
  )

  return backupPath
}

export async function executeDemoReset(
  prisma: PrismaClient,
  env: Env,
  actorId: string | null,
  input: {
    confirmation: string
    includeAiOperations: boolean
    skipBackup?: boolean
  },
) {
  const environment = assertDemoDataManagementAllowed(env)
  if (input.confirmation.trim() !== 'RESET DEMO DATA') {
    throw Object.assign(
      new Error('Confirmation phrase must be exactly RESET DEMO DATA'),
      { statusCode: 400 },
    )
  }

  const before = await countResetTargets(prisma)
  const backupPath = input.skipBackup
    ? '(backup created by caller)'
    : createLocalDatabaseBackup(environment.databaseUrl)

  const deleted = await prisma.$transaction(async (tx) => {
    const result: Record<string, number> = {}
    if (input.includeAiOperations) {
      result.evaluationScenarioResults = (
        await tx.evaluationScenarioResult.deleteMany({})
      ).count
      result.evaluationRuns = (await tx.evaluationRun.deleteMany({})).count
      result.debugCaptures = (await tx.aiDebugCapture.deleteMany({})).count
      result.spans = (await tx.aiSpan.deleteMany({})).count
      result.traces = (await tx.aiTrace.deleteMany({})).count
      result.feedback = (await tx.aiFeedbackItem.deleteMany({})).count
    } else {
      // Keep AI ops; still clear request-linked feedback/traces that would orphan.
      result.feedback = (await tx.aiFeedbackItem.deleteMany({})).count
      const requestIds = (
        await tx.intakeRequest.findMany({ select: { id: true } })
      ).map((item) => item.id)
      if (requestIds.length) {
        const traces = await tx.aiTrace.findMany({
          where: { requestId: { in: requestIds } },
          select: { id: true },
        })
        const traceIds = traces.map((item) => item.id)
        if (traceIds.length) {
          const spans = await tx.aiSpan.findMany({
            where: { traceId: { in: traceIds } },
            select: { id: true },
          })
          const spanIds = spans.map((item) => item.id)
          if (spanIds.length) {
            result.debugCaptures = (
              await tx.aiDebugCapture.deleteMany({
                where: { spanId: { in: spanIds } },
              })
            ).count
            result.spans = (
              await tx.aiSpan.deleteMany({ where: { id: { in: spanIds } } })
            ).count
          }
          result.traces = (
            await tx.aiTrace.deleteMany({ where: { id: { in: traceIds } } })
          ).count
        }
      }
    }

    // Build 11/12 delivery transactional rows (preserve resource directory + baseline).
    const { deleteDeliveryTransactionalData } = await import(
      '../delivery/demo-delivery-reset.js'
    )
    Object.assign(result, await deleteDeliveryTransactionalData(tx))

    result.estimationDecisions = (
      await tx.estimationDecision.deleteMany({})
    ).count
    result.flowEstimationSnapshots = (
      await tx.flowEstimationSnapshot.deleteMany({})
    ).count
    result.estimationPackages = (
      await tx.estimationPackage.deleteMany({})
    ).count
    result.requestHistoryEvents = (
      await tx.requestHistoryEvent.deleteMany({})
    ).count
    result.stagingComments = (await tx.stagingComment.deleteMany({})).count
    result.assessments = (await tx.flowAssessment.deleteMany({})).count
    result.jira = (await tx.jiraStg.deleteMany({})).count
    result.serviceNow = (await tx.serviceNowStg.deleteMany({})).count
    result.messages = (await tx.intakeMessage.deleteMany({})).count
    result.conversations = (await tx.intakeConversation.deleteMany({})).count
    result.flows = (await tx.intakeFlow.deleteMany({})).count
    result.requests = (await tx.intakeRequest.deleteMany({})).count
    return result
  })

  // Re-seed relative baseline workload dates after full business reset.
  const { ensureDemoDeliveryResources } = await import(
    '../delivery/demo-resources.js'
  )
  const baselines = await ensureDemoDeliveryResources(prisma)

  const after = await countResetTargets(prisma)
  if (actorId) {
    await recordAdminAudit(prisma, {
      actorId,
      action: 'demo_data.reset',
      targetType: 'database',
      details: {
        includeAiOperations: input.includeAiOperations,
        backupPath,
        deleted,
        before,
        after,
        baselinesRefreshed: baselines.baselinesRefreshed,
      } as Prisma.InputJsonValue,
    })
  }

  return {
    environment,
    backupPath,
    deleted,
    before,
    after,
    baselinesRefreshed: baselines.baselinesRefreshed,
  }
}

export async function migrateJiraIssueKeyPrefix(prisma: PrismaClient) {
  const rows = await prisma.jiraStg.findMany({
    select: { id: true, issueKey: true },
    orderBy: { createdAt: 'asc' },
  })

  const planned: Array<{ id: string; from: string; to: string }> = []
  const collisions: string[] = []
  const existing = new Set(rows.map((row) => row.issueKey))

  for (const row of rows) {
    const match = /^OF-(\d+)$/i.exec(row.issueKey)
    if (!match) continue
    const next = `JIRA-${match[1]}`
    if (existing.has(next) && next !== row.issueKey) {
      collisions.push(`${row.issueKey} -> ${next}`)
      continue
    }
    planned.push({ id: row.id, from: row.issueKey, to: next })
  }

  if (collisions.length > 0) {
    return {
      migrated: 0,
      skipped: collisions,
      reason: 'Identifier collisions detected; historical OF- keys preserved',
    }
  }

  await prisma.$transaction(async (tx) => {
    for (const item of planned) {
      await tx.jiraStg.update({
        where: { id: item.id },
        data: { issueKey: item.to },
      })
    }
  })

  return {
    migrated: planned.length,
    skipped: [] as string[],
    reason: null as string | null,
  }
}
