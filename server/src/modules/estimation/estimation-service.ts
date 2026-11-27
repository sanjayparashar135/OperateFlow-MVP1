import type { Prisma } from '../../generated/prisma/client.js'
import type { Env } from '../../config/env.js'
import type { PrismaClient } from '../../db/prisma.js'
import { createOpenAiClient } from '../ai/openai-client.js'
import {
  finishSpan,
  finishTrace,
  startSpan,
  startTrace,
} from '../ai/tracing.js'
import { getOrCreateAssessmentDraft } from './assessment-service.js'
import {
  runEstimationAnalysisAgent,
  validateEstimationAgentOutput,
  ESTIMATION_PROMPT_VERSION,
} from './estimation-agent.js'
import {
  calculateHistoricalStatistics,
  retrieveComparableHistoricalJira,
} from './historical.js'

function asRecord(value: unknown): Record<string, unknown> {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    return value as Record<string, unknown>
  }
  return {}
}

export const MIN_HISTORICAL_FOR_AI = 5

export async function previewHistoricalEligibility(
  prisma: PrismaClient,
  flowId: string,
) {
  const flow = await prisma.intakeFlow.findUnique({
    where: { id: flowId },
    include: {
      jiraRecord: true,
      request: { select: { status: true, projectValues: true } },
    },
  })
  if (!flow || !flow.jiraRecord || flow.request.status === 'DRAFT') {
    throw Object.assign(new Error('Flow not found'), { statusCode: 404 })
  }

  const historical = await retrieveComparableHistoricalJira(prisma, {
    excludeIssueId: flow.jiraRecord.id,
    platform: flow.platform,
    requestType: flow.requestType,
    summary: flow.jiraRecord.summary,
    requirementDescription: flow.jiraRecord.requirementDescription,
    acceptanceCriteria: flow.jiraRecord.acceptanceCriteria,
    limit: 10,
  })

  const statistics = calculateHistoricalStatistics(historical)
  return {
    flowId: flow.id,
    issueKey: flow.jiraRecord.issueKey,
    comparableCount: historical.length,
    eligibleForAi: historical.length >= MIN_HISTORICAL_FOR_AI,
    message:
      historical.length >= MIN_HISTORICAL_FOR_AI
        ? null
        : 'Not enough historical data for AI-suggested estimation.',
    historical: historical.map((item) => ({
      issueKey: item.issueKey,
      summary: item.summary,
      platform: item.platform,
      requestType: item.requestType,
      estimatedEffortHours: item.estimatedEffortHours,
      estimationBreakdown: item.estimationBreakdown,
      relevanceScore: item.relevanceScore,
    })),
    statistics,
  }
}

export async function generateAiEstimate(
  prisma: PrismaClient,
  env: Env,
  input: {
    flowId: string
    architectId: string
    correlationId: string
  },
) {
  const flow = await prisma.intakeFlow.findUnique({
    where: { id: input.flowId },
    include: {
      jiraRecord: true,
      request: {
        select: {
          id: true,
          status: true,
          projectValues: true,
          publicId: true,
        },
      },
    },
  })

  if (!flow || !flow.jiraRecord || flow.request.status === 'DRAFT') {
    throw Object.assign(new Error('Flow not found'), { statusCode: 404 })
  }

  await getOrCreateAssessmentDraft(prisma, {
    flowId: input.flowId,
    architectId: input.architectId,
  })

  const client = createOpenAiClient(env)
  const trace = await startTrace(prisma, {
    correlationId: input.correlationId,
    userId: input.architectId,
    workflowName: 'estimation_analysis',
    requestId: flow.requestId,
  })

  try {
    const retrievalSpan = await startSpan(prisma, {
      traceId: trace.id,
      name: 'HistoricalJiraRetrieval',
      operationType: 'deterministic',
      promptVersion: ESTIMATION_PROMPT_VERSION,
    })

    const historical = await retrieveComparableHistoricalJira(prisma, {
      excludeIssueId: flow.jiraRecord.id,
      platform: flow.platform,
      requestType: flow.requestType,
      summary: flow.jiraRecord.summary,
      requirementDescription: flow.jiraRecord.requirementDescription,
      acceptanceCriteria: flow.jiraRecord.acceptanceCriteria,
      limit: 10,
    })

    await finishSpan(prisma, retrievalSpan.id, {
      status: 'SUCCEEDED',
      usdToCad: env.OPENAI_USD_TO_CAD,
      metadata: {
        comparableCount: historical.length,
        platform: flow.platform,
        requestType: flow.requestType,
      },
    })

    if (historical.length < MIN_HISTORICAL_FOR_AI) {
      await finishTrace(prisma, trace.id, {
        status: 'SUCCEEDED',
        usdToCad: env.OPENAI_USD_TO_CAD,
      })
      return {
        eligibleForAi: false as const,
        comparableCount: historical.length,
        message: 'Not enough historical data for AI-suggested estimation.',
        historical,
        statistics: calculateHistoricalStatistics(historical),
        suggestion: null,
        traceId: trace.id,
      }
    }

    const statsSpan = await startSpan(prisma, {
      traceId: trace.id,
      name: 'HistoricalStatisticsCalculation',
      operationType: 'deterministic',
    })
    const statistics = calculateHistoricalStatistics(historical)
    await finishSpan(prisma, statsSpan.id, {
      status: 'SUCCEEDED',
      usdToCad: env.OPENAI_USD_TO_CAD,
      metadata: { averageTotal: statistics.averageTotal },
    })

    const flowValues = asRecord(flow.values)
    const projectValues = asRecord(flow.request.projectValues)

    const agentResult = await runEstimationAnalysisAgent({
      prisma,
      env,
      client,
      traceId: trace.id,
      currentFlow: {
        requestPublicId: flow.request.publicId,
        jiraIssueKey: flow.jiraRecord.issueKey,
        flowKey: flow.flowKey,
        name: flow.name,
        platform: flow.platform,
        requestType: flow.requestType,
        projectValues,
        flowValues,
        acceptanceCriteria: flow.jiraRecord.acceptanceCriteria,
        requirementDescription: flow.jiraRecord.requirementDescription,
      },
      historicalRecords: historical,
      statistics,
    })

    const validationSpan = await startSpan(prisma, {
      traceId: trace.id,
      name: 'EstimationOutputValidation',
      operationType: 'deterministic',
    })

    const validated = validateEstimationAgentOutput(agentResult, historical)
    if (!validated.ok) {
      await finishSpan(prisma, validationSpan.id, {
        status: 'FAILED',
        usdToCad: env.OPENAI_USD_TO_CAD,
        errorSanitized: validated.errors.join('; '),
      })
      await finishTrace(prisma, trace.id, {
        status: 'FAILED',
        usdToCad: env.OPENAI_USD_TO_CAD,
        errorCategory: 'validation',
      })
      throw Object.assign(
        new Error(`AI estimation validation failed: ${validated.errors.join('; ')}`),
        { statusCode: 502, code: 'ESTIMATION_VALIDATION_FAILED' },
      )
    }

    await finishSpan(prisma, validationSpan.id, {
      status: 'SUCCEEDED',
      usdToCad: env.OPENAI_USD_TO_CAD,
      metadata: {
        supportingJiraKeys: validated.result.supportingJiraKeys,
        suggestedTotal: validated.total,
      },
    })

    const persistSpan = await startSpan(prisma, {
      traceId: trace.id,
      name: 'EstimationSuggestionPersistence',
      operationType: 'persistence',
    })

    const assessment = await prisma.flowAssessment.update({
      where: { flowId: flow.id },
      data: {
        aiSuggestedDiscovery: validated.result.suggestedHours.discovery,
        aiSuggestedDevelopment: validated.result.suggestedHours.development,
        aiSuggestedSit: validated.result.suggestedHours.sit,
        aiSuggestedUat: validated.result.suggestedHours.uat,
        aiSuggestedProduction: validated.result.suggestedHours.production,
        aiSuggestedTotal: validated.total,
        aiRationale: validated.result.rationale,
        aiAssumptions: validated.result.assumptions.join('\n'),
        aiLimitations: [
          'Historical records contain architect estimates, not actual delivery effort.',
          ...validated.result.limitations,
        ].join('\n'),
        aiUncertainty: validated.result.uncertaintyOrRanges,
        aiHistoricalRefs:
          validated.result.supportingJiraKeys as unknown as Prisma.InputJsonValue,
        aiGeneratedAt: new Date(),
      },
    })

    await finishSpan(prisma, persistSpan.id, {
      status: 'SUCCEEDED',
      usdToCad: env.OPENAI_USD_TO_CAD,
      metadata: { assessmentId: assessment.id },
    })

    await finishTrace(prisma, trace.id, {
      status: 'SUCCEEDED',
      usdToCad: env.OPENAI_USD_TO_CAD,
    })

    return {
      eligibleForAi: true as const,
      comparableCount: historical.length,
      message: null,
      historical,
      statistics,
      suggestion: {
        hours: validated.result.suggestedHours,
        total: validated.total,
        rationale: validated.result.rationale,
        supportingJiraKeys: validated.result.supportingJiraKeys,
        assumptions: validated.result.assumptions,
        limitations: assessment.aiLimitations,
        uncertaintyOrRanges: validated.result.uncertaintyOrRanges,
      },
      assessment,
      traceId: trace.id,
    }
  } catch (error) {
    const err = error as { statusCode?: number; code?: string }
    if (!err.statusCode || err.statusCode >= 500) {
      try {
        await finishTrace(prisma, trace.id, {
          status: 'FAILED',
          usdToCad: env.OPENAI_USD_TO_CAD,
          errorCategory: err.code ?? 'estimation_failed',
        })
      } catch {
        // ignore finish errors
      }
    }
    throw error
  }
}
