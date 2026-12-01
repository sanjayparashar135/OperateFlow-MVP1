import type { Prisma } from '../../generated/prisma/client.js'
import type { PrismaClient } from '../../db/prisma.js'
import {
  INTENT_CLASSIFIER_INSTRUCTIONS,
  INTELLIGENT_INTAKE_INSTRUCTIONS,
  INTELLIGENT_INTAKE_PROMPT_VERSION,
  PROMPT_VERSION,
  STABLE_SYSTEM_PREFIX,
} from '../ai/prompts/versions.js'
import {
  ASSESSMENT_INSTRUCTIONS,
  ASSESSMENT_PROMPT_VERSION,
  ESTIMATION_PROMPT_VERSION,
} from '../estimation/assessment-agent.js'
import {
  DELIVERY_PLANNING_INSTRUCTIONS,
  DELIVERY_PLANNING_PROMPT_VERSION,
} from '../delivery/delivery-planning-agent.js'
import {
  DELIVERY_ESCALATION_INSTRUCTIONS,
  DELIVERY_ESCALATION_PROMPT_VERSION,
} from '../delivery/delivery-escalation-agent.js'
import { AGENT_IDS, type AgentId } from './agent-ids.js'
import { recordAdminAudit } from './audit.js'

/** Legacy EstimationAnalysisAgent instructions — retained for historical prompt rows only. */
const ESTIMATION_INSTRUCTIONS = `You are the OperateFlow Estimation Analysis Agent.

You assist Solution Architects with advisory effort estimates for OIC/OMFT integration flows.

Critical rules:
- Historical records contain architect estimates, NOT actual delivery effort. State this clearly in limitations.
- Use ONLY the provided historical Jira records and statistics. Never invent Jira keys or effort values.
- supportingJiraKeys must be a subset of the provided historical issue keys.
- Suggested hours must be non-negative numbers for all five categories.
- Do not finalize estimates. Suggestions are advisory only.
- Analyze similarities, differences, complexity drivers, and adjustments relative to historical evidence.
- Prefer evidence-based adjustments over generic defaults. Never invent fixed effort templates.`

export function composePromptContent(parts: {
  stablePrefix?: string
  instructions: string
}): string {
  if (parts.stablePrefix?.trim()) {
    return `${parts.stablePrefix.trim()}\n\n${parts.instructions.trim()}`
  }
  return parts.instructions.trim()
}

export function bootstrapPromptDefinitions(): Array<{
  agentId: AgentId
  version: string
  content: string
  contentParts: Record<string, string>
  description: string
}> {
  return [
    {
      agentId: AGENT_IDS.INTENT_CLASSIFICATION,
      version: PROMPT_VERSION,
      content: composePromptContent({
        stablePrefix: STABLE_SYSTEM_PREFIX,
        instructions: INTENT_CLASSIFIER_INSTRUCTIONS,
      }),
      contentParts: {
        stablePrefix: STABLE_SYSTEM_PREFIX,
        instructions: INTENT_CLASSIFIER_INSTRUCTIONS,
      },
      description: 'Bootstrap published IntentClassificationAgent prompt (intake-v8).',
    },
    {
      agentId: AGENT_IDS.INTELLIGENT_INTAKE,
      version: INTELLIGENT_INTAKE_PROMPT_VERSION,
      content: composePromptContent({
        stablePrefix: STABLE_SYSTEM_PREFIX,
        instructions: INTELLIGENT_INTAKE_INSTRUCTIONS,
      }),
      contentParts: {
        stablePrefix: STABLE_SYSTEM_PREFIX,
        instructions: INTELLIGENT_INTAKE_INSTRUCTIONS,
      },
      description:
        'Bootstrap published IntelligentIntakeAgent prompt (intake-v9).',
    },
    {
      agentId: AGENT_IDS.ESTIMATION_ANALYSIS,
      version: ESTIMATION_PROMPT_VERSION,
      content: composePromptContent({
        stablePrefix: STABLE_SYSTEM_PREFIX,
        instructions: ESTIMATION_INSTRUCTIONS,
      }),
      contentParts: {
        stablePrefix: STABLE_SYSTEM_PREFIX,
        instructions: ESTIMATION_INSTRUCTIONS,
      },
      description:
        'Legacy EstimationAnalysisAgent prompt (estimation-v1) — preserved for history.',
    },
    {
      agentId: AGENT_IDS.REQUEST_ASSESSMENT,
      version: ASSESSMENT_PROMPT_VERSION,
      content: composePromptContent({
        stablePrefix: STABLE_SYSTEM_PREFIX,
        instructions: ASSESSMENT_INSTRUCTIONS,
      }),
      contentParts: {
        stablePrefix: STABLE_SYSTEM_PREFIX,
        instructions: ASSESSMENT_INSTRUCTIONS,
      },
      description:
        'Bootstrap published RequestAssessmentAgent prompt (assessment-v1).',
    },
    {
      agentId: AGENT_IDS.DELIVERY_PLANNING,
      version: DELIVERY_PLANNING_PROMPT_VERSION,
      content: composePromptContent({
        stablePrefix: STABLE_SYSTEM_PREFIX,
        instructions: DELIVERY_PLANNING_INSTRUCTIONS,
      }),
      contentParts: {
        stablePrefix: STABLE_SYSTEM_PREFIX,
        instructions: DELIVERY_PLANNING_INSTRUCTIONS,
      },
      description:
        'Bootstrap published DeliveryPlanningAgent prompt (delivery-planning-v2). Concise business-oriented guidance; v1 retained as archived history.',
    },
    {
      agentId: AGENT_IDS.DELIVERY_ESCALATION,
      version: DELIVERY_ESCALATION_PROMPT_VERSION,
      content: composePromptContent({
        stablePrefix: STABLE_SYSTEM_PREFIX,
        instructions: DELIVERY_ESCALATION_INSTRUCTIONS,
      }),
      contentParts: {
        stablePrefix: STABLE_SYSTEM_PREFIX,
        instructions: DELIVERY_ESCALATION_INSTRUCTIONS,
      },
      description:
        'Bootstrap published DeliveryEscalationAgent prompt (delivery-escalation-v1). Dual technical/business rewrite; AI failure never blocks humans.',
    },
  ]
}

export async function ensurePublishedPrompts(prisma: PrismaClient): Promise<number> {
  let created = 0
  for (const def of bootstrapPromptDefinitions()) {
    const existing = await prisma.aiPromptVersion.findUnique({
      where: {
        agentId_version: { agentId: def.agentId, version: def.version },
      },
    })
    if (existing) {
      // If an older bootstrap left multiple PUBLISHED rows, keep history but
      // ensure only the newest bootstrap version is active for this agent.
      if (existing.status !== 'PUBLISHED') {
        await prisma.aiPromptVersion.updateMany({
          where: {
            agentId: def.agentId,
            status: 'PUBLISHED',
            id: { not: existing.id },
          },
          data: { status: 'ARCHIVED', archivedAt: new Date() },
        })
        await prisma.aiPromptVersion.update({
          where: { id: existing.id },
          data: { status: 'PUBLISHED', publishedAt: new Date() },
        })
      } else {
        await prisma.aiPromptVersion.updateMany({
          where: {
            agentId: def.agentId,
            status: 'PUBLISHED',
            id: { not: existing.id },
          },
          data: { status: 'ARCHIVED', archivedAt: new Date() },
        })
      }
      continue
    }
    await prisma.aiPromptVersion.updateMany({
      where: { agentId: def.agentId, status: 'PUBLISHED' },
      data: { status: 'ARCHIVED', archivedAt: new Date() },
    })
    await prisma.aiPromptVersion.create({
      data: {
        agentId: def.agentId,
        version: def.version,
        content: def.content,
        contentParts: def.contentParts,
        description: def.description,
        changeRationale: 'Initial published bootstrap from code-based prompt files.',
        status: 'PUBLISHED',
        publishedAt: new Date(),
      },
    })
    created += 1
  }
  return created
}

export async function getPublishedPrompt(
  prisma: PrismaClient,
  agentId: AgentId,
  pinnedVersion?: string | null,
) {
  if (pinnedVersion) {
    const pinned = await prisma.aiPromptVersion.findUnique({
      where: { agentId_version: { agentId, version: pinnedVersion } },
    })
    if (pinned) return pinned
  }
  return prisma.aiPromptVersion.findFirst({
    where: { agentId, status: 'PUBLISHED' },
    orderBy: { publishedAt: 'desc' },
  })
}

export async function listPromptVersions(
  prisma: PrismaClient,
  agentId?: string,
) {
  return prisma.aiPromptVersion.findMany({
    where: agentId ? { agentId } : undefined,
    orderBy: [{ agentId: 'asc' }, { createdAt: 'desc' }],
  })
}

export async function createCandidatePrompt(
  prisma: PrismaClient,
  input: {
    actorId: string
    agentId: AgentId
    version: string
    content: string
    contentParts?: Prisma.InputJsonValue
    description?: string
    changeRationale?: string
    fromVersionId?: string
  },
) {
  const existing = await prisma.aiPromptVersion.findUnique({
    where: {
      agentId_version: { agentId: input.agentId, version: input.version },
    },
  })
  if (existing) {
    throw Object.assign(new Error('Prompt version already exists'), {
      statusCode: 409,
    })
  }

  const created = await prisma.aiPromptVersion.create({
    data: {
      agentId: input.agentId,
      version: input.version,
      content: input.content,
      contentParts: input.contentParts,
      description: input.description ?? '',
      changeRationale: input.changeRationale ?? '',
      status: 'DRAFT',
      createdById: input.actorId,
    },
  })

  await recordAdminAudit(prisma, {
    actorId: input.actorId,
    action: 'prompt.candidate_created',
    targetType: 'AiPromptVersion',
    targetId: created.id,
    details: {
      agentId: input.agentId,
      version: input.version,
      fromVersionId: input.fromVersionId ?? null,
    },
  })

  return created
}

export async function updateDraftPrompt(
  prisma: PrismaClient,
  input: {
    actorId: string
    id: string
    content?: string
    contentParts?: Prisma.InputJsonValue
    description?: string
    changeRationale?: string
  },
) {
  const existing = await prisma.aiPromptVersion.findUniqueOrThrow({
    where: { id: input.id },
  })
  if (existing.status !== 'DRAFT') {
    throw Object.assign(new Error('Only draft prompts can be edited'), {
      statusCode: 400,
    })
  }
  const updated = await prisma.aiPromptVersion.update({
    where: { id: input.id },
    data: {
      content: input.content,
      contentParts: input.contentParts,
      description: input.description,
      changeRationale: input.changeRationale,
    },
  })
  await recordAdminAudit(prisma, {
    actorId: input.actorId,
    action: 'prompt.candidate_updated',
    targetType: 'AiPromptVersion',
    targetId: updated.id,
  })
  return updated
}

export async function publishPromptVersion(
  prisma: PrismaClient,
  input: { actorId: string; id: string; overrideReason?: string },
) {
  const candidate = await prisma.aiPromptVersion.findUniqueOrThrow({
    where: { id: input.id },
  })
  if (candidate.status !== 'DRAFT') {
    throw Object.assign(new Error('Only draft prompts can be published'), {
      statusCode: 400,
    })
  }

  const result = await prisma.$transaction(async (tx) => {
    await tx.aiPromptVersion.updateMany({
      where: {
        agentId: candidate.agentId,
        status: 'PUBLISHED',
        id: { not: candidate.id },
      },
      data: {
        status: 'ARCHIVED',
        archivedAt: new Date(),
      },
    })
    return tx.aiPromptVersion.update({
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
    action: 'prompt.published',
    targetType: 'AiPromptVersion',
    targetId: result.id,
    details: {
      agentId: result.agentId,
      version: result.version,
      overrideReason: input.overrideReason ?? null,
    },
  })

  return result
}

export async function rollbackPromptVersion(
  prisma: PrismaClient,
  input: { actorId: string; id: string; reason?: string },
) {
  const target = await prisma.aiPromptVersion.findUniqueOrThrow({
    where: { id: input.id },
  })
  if (target.status === 'DRAFT') {
    throw Object.assign(new Error('Cannot roll back to a draft version'), {
      statusCode: 400,
    })
  }

  const result = await prisma.$transaction(async (tx) => {
    await tx.aiPromptVersion.updateMany({
      where: {
        agentId: target.agentId,
        status: 'PUBLISHED',
        id: { not: target.id },
      },
      data: {
        status: 'ARCHIVED',
        archivedAt: new Date(),
      },
    })
    return tx.aiPromptVersion.update({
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
    action: 'prompt.rolled_back',
    targetType: 'AiPromptVersion',
    targetId: result.id,
    details: {
      agentId: result.agentId,
      version: result.version,
      reason: input.reason ?? null,
    },
  })

  return result
}
