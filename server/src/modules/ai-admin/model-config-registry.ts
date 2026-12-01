import type { Prisma } from '../../generated/prisma/client.js'
import type { Env } from '../../config/env.js'
import type { PrismaClient } from '../../db/prisma.js'
import { getPricingSnapshot } from '../ai/pricing.js'
import { AGENT_IDS, type AgentId } from './agent-ids.js'
import { recordAdminAudit } from './audit.js'

const SUPPORTED_REASONING = new Set(['none', 'low', 'medium', 'high'])

export function validateModelConfig(input: {
  model: string
  reasoningEffort: string
  maxOutputTokens: number
}): string[] {
  const errors: string[] = []
  if (!input.model.trim()) errors.push('Model is required')
  if (!SUPPORTED_REASONING.has(input.reasoningEffort)) {
    errors.push('Unsupported reasoning effort')
  }
  if (!Number.isFinite(input.maxOutputTokens) || input.maxOutputTokens < 1) {
    errors.push('maxOutputTokens must be a positive integer')
  }
  // gpt-6.2-sol family rejects reasoning.effort=none
  if (
    input.reasoningEffort === 'none' &&
    (/^gpt-6\.2-sol/i.test(input.model) ||
      /^gpt-6\.2-astra/i.test(input.model) ||
      /^gpt-6-astra/i.test(input.model) ||
      /^gpt-6\.1-sol/i.test(input.model) ||
      /^gpt-6-sol/i.test(input.model))
  ) {
    errors.push(
      `${input.model} does not support reasoning effort "none"; use "low" or higher`,
    )
  }
  return errors
}

export function bootstrapConfigDefinitions(env: Env): Array<{
  agentId: AgentId
  version: string
  model: string
  reasoningEffort: string
  maxOutputTokens: number
  description: string
}> {
  return [
    {
      agentId: AGENT_IDS.INTENT_CLASSIFICATION,
      version: 'config-v1',
      model: env.OPENAI_CLASSIFIER_MODEL,
      reasoningEffort: env.OPENAI_CLASSIFIER_REASONING_EFFORT,
      maxOutputTokens: env.OPENAI_MAX_OUTPUT_TOKENS,
      description: 'Bootstrap IntentClassificationAgent model configuration.',
    },
    {
      agentId: AGENT_IDS.INTELLIGENT_INTAKE,
      version: 'config-v1',
      model: env.OPENAI_PRIMARY_MODEL,
      reasoningEffort: env.OPENAI_REASONING_EFFORT,
      maxOutputTokens: env.OPENAI_MAX_OUTPUT_TOKENS,
      description: 'Bootstrap IntelligentIntakeAgent model configuration.',
    },
    {
      agentId: AGENT_IDS.ESTIMATION_ANALYSIS,
      version: 'config-v1',
      model: env.OPENAI_PRIMARY_MODEL,
      reasoningEffort: env.OPENAI_REASONING_EFFORT,
      maxOutputTokens: env.OPENAI_MAX_OUTPUT_TOKENS,
      description:
        'Legacy EstimationAnalysisAgent model configuration — preserved for history.',
    },
    {
      agentId: AGENT_IDS.REQUEST_ASSESSMENT,
      version: 'config-v1',
      model: env.OPENAI_PRIMARY_MODEL,
      reasoningEffort: env.OPENAI_REASONING_EFFORT,
      maxOutputTokens: env.OPENAI_MAX_OUTPUT_TOKENS,
      description: 'Bootstrap RequestAssessmentAgent model configuration.',
    },
    {
      agentId: AGENT_IDS.DELIVERY_PLANNING,
      version: 'config-v1',
      model: env.OPENAI_PRIMARY_MODEL,
      reasoningEffort: env.OPENAI_REASONING_EFFORT,
      maxOutputTokens: env.OPENAI_MAX_OUTPUT_TOKENS,
      description: 'Bootstrap DeliveryPlanningAgent model configuration.',
    },
    {
      agentId: AGENT_IDS.DELIVERY_ESCALATION,
      version: 'config-v1',
      model: env.OPENAI_PRIMARY_MODEL,
      reasoningEffort: 'low',
      maxOutputTokens: env.OPENAI_MAX_OUTPUT_TOKENS,
      description:
        'Bootstrap DeliveryEscalationAgent model configuration (low reasoning effort).',
    },
  ]
}

export async function ensurePublishedConfigs(
  prisma: PrismaClient,
  env: Env,
): Promise<number> {
  let created = 0
  for (const def of bootstrapConfigDefinitions(env)) {
    const existing = await prisma.aiModelConfigVersion.findUnique({
      where: {
        agentId_version: { agentId: def.agentId, version: def.version },
      },
    })
    if (existing) {
      await prisma.aiModelConfigVersion.updateMany({
        where: {
          agentId: def.agentId,
          status: 'PUBLISHED',
          id: { not: existing.id },
        },
        data: { status: 'ARCHIVED', archivedAt: new Date() },
      })
      if (existing.status !== 'PUBLISHED') {
        await prisma.aiModelConfigVersion.update({
          where: { id: existing.id },
          data: { status: 'PUBLISHED', publishedAt: new Date() },
        })
      }
      continue
    }
    await prisma.aiModelConfigVersion.updateMany({
      where: { agentId: def.agentId, status: 'PUBLISHED' },
      data: { status: 'ARCHIVED', archivedAt: new Date() },
    })
    await prisma.aiModelConfigVersion.create({
      data: {
        agentId: def.agentId,
        version: def.version,
        model: def.model,
        reasoningEffort: def.reasoningEffort,
        maxOutputTokens: def.maxOutputTokens,
        pricingSnapshot: getPricingSnapshot(def.model) as Prisma.InputJsonValue,
        description: def.description,
        changeRationale: 'Initial published bootstrap from environment defaults.',
        status: 'PUBLISHED',
        publishedAt: new Date(),
      },
    })
    created += 1
  }
  return created
}

export async function getPublishedConfig(
  prisma: PrismaClient,
  agentId: AgentId,
  pinnedVersion?: string | null,
) {
  if (pinnedVersion) {
    const pinned = await prisma.aiModelConfigVersion.findUnique({
      where: { agentId_version: { agentId, version: pinnedVersion } },
    })
    if (pinned) return pinned
  }
  return prisma.aiModelConfigVersion.findFirst({
    where: { agentId, status: 'PUBLISHED' },
    orderBy: { publishedAt: 'desc' },
  })
}

export async function listConfigVersions(
  prisma: PrismaClient,
  agentId?: string,
) {
  return prisma.aiModelConfigVersion.findMany({
    where: agentId ? { agentId } : undefined,
    orderBy: [{ agentId: 'asc' }, { createdAt: 'desc' }],
  })
}

export async function createCandidateConfig(
  prisma: PrismaClient,
  input: {
    actorId: string
    agentId: AgentId
    version: string
    model: string
    reasoningEffort: string
    maxOutputTokens: number
    otherSettings?: Prisma.InputJsonValue
    description?: string
    changeRationale?: string
  },
) {
  const errors = validateModelConfig(input)
  if (errors.length > 0) {
    throw Object.assign(new Error(errors.join('; ')), { statusCode: 400 })
  }
  const existing = await prisma.aiModelConfigVersion.findUnique({
    where: {
      agentId_version: { agentId: input.agentId, version: input.version },
    },
  })
  if (existing) {
    throw Object.assign(new Error('Configuration version already exists'), {
      statusCode: 409,
    })
  }
  const created = await prisma.aiModelConfigVersion.create({
    data: {
      agentId: input.agentId,
      version: input.version,
      model: input.model,
      reasoningEffort: input.reasoningEffort,
      maxOutputTokens: input.maxOutputTokens,
      otherSettings: input.otherSettings,
      pricingSnapshot: getPricingSnapshot(input.model) as Prisma.InputJsonValue,
      description: input.description ?? '',
      changeRationale: input.changeRationale ?? '',
      status: 'DRAFT',
      createdById: input.actorId,
    },
  })
  await recordAdminAudit(prisma, {
    actorId: input.actorId,
    action: 'config.candidate_created',
    targetType: 'AiModelConfigVersion',
    targetId: created.id,
  })
  return created
}

export async function publishConfigVersion(
  prisma: PrismaClient,
  input: { actorId: string; id: string; overrideReason?: string },
) {
  const candidate = await prisma.aiModelConfigVersion.findUniqueOrThrow({
    where: { id: input.id },
  })
  if (candidate.status !== 'DRAFT') {
    throw Object.assign(new Error('Only draft configurations can be published'), {
      statusCode: 400,
    })
  }
  const errors = validateModelConfig(candidate)
  if (errors.length > 0) {
    throw Object.assign(new Error(errors.join('; ')), { statusCode: 400 })
  }

  const result = await prisma.$transaction(async (tx) => {
    await tx.aiModelConfigVersion.updateMany({
      where: {
        agentId: candidate.agentId,
        status: 'PUBLISHED',
        id: { not: candidate.id },
      },
      data: { status: 'ARCHIVED', archivedAt: new Date() },
    })
    return tx.aiModelConfigVersion.update({
      where: { id: candidate.id },
      data: {
        status: 'PUBLISHED',
        publishedAt: new Date(),
        publishedById: input.actorId,
      },
    })
  })

  await recordAdminAudit(prisma, {
    actorId: input.actorId,
    action: 'config.published',
    targetType: 'AiModelConfigVersion',
    targetId: result.id,
    details: {
      agentId: result.agentId,
      version: result.version,
      overrideReason: input.overrideReason ?? null,
    },
  })
  return result
}

export async function rollbackConfigVersion(
  prisma: PrismaClient,
  input: { actorId: string; id: string; reason?: string },
) {
  const target = await prisma.aiModelConfigVersion.findUniqueOrThrow({
    where: { id: input.id },
  })
  if (target.status === 'DRAFT') {
    throw Object.assign(new Error('Cannot roll back to a draft configuration'), {
      statusCode: 400,
    })
  }

  const result = await prisma.$transaction(async (tx) => {
    await tx.aiModelConfigVersion.updateMany({
      where: {
        agentId: target.agentId,
        status: 'PUBLISHED',
        id: { not: target.id },
      },
      data: { status: 'ARCHIVED', archivedAt: new Date() },
    })
    return tx.aiModelConfigVersion.update({
      where: { id: target.id },
      data: {
        status: 'PUBLISHED',
        publishedAt: new Date(),
        publishedById: input.actorId,
        archivedAt: null,
      },
    })
  })

  await recordAdminAudit(prisma, {
    actorId: input.actorId,
    action: 'config.rolled_back',
    targetType: 'AiModelConfigVersion',
    targetId: result.id,
    details: {
      agentId: result.agentId,
      version: result.version,
      reason: input.reason ?? null,
    },
  })
  return result
}
