import OpenAI from 'openai'
import { zodTextFormat } from 'openai/helpers/zod'
import type { Env } from '../../config/env.js'
import type { PrismaClient } from '../../db/prisma.js'
import {
  extractTokenUsage,
  sanitizeProviderError,
} from '../ai/openai-client.js'
import { STABLE_SYSTEM_PREFIX } from '../ai/prompts/versions.js'
import { finishSpan, startSpan } from '../ai/tracing.js'
import {
  estimationAgentSchema,
  type EstimationAgentResult,
} from './estimation-schema.js'
import type {
  HistoricalJiraRecord,
  HistoricalStatistics,
} from './historical.js'
import { sumBreakdown } from './categories.js'

export const ESTIMATION_PROMPT_VERSION = 'estimation-v1'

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

export async function runEstimationAnalysisAgent(input: {
  prisma: PrismaClient
  env: Env
  client: OpenAI
  traceId: string
  parentSpanId?: string
  currentFlow: unknown
  historicalRecords: HistoricalJiraRecord[]
  statistics: HistoricalStatistics
}): Promise<EstimationAgentResult> {
  const span = await startSpan(input.prisma, {
    traceId: input.traceId,
    parentSpanId: input.parentSpanId,
    name: 'EstimationAnalysisAgent',
    operationType: 'llm',
    model: input.env.OPENAI_PRIMARY_MODEL,
    promptVersion: ESTIMATION_PROMPT_VERSION,
  })

  try {
    const allowedKeys = input.historicalRecords.map((r) => r.issueKey)
    const response = await input.client.responses.parse({
      model: input.env.OPENAI_PRIMARY_MODEL,
      instructions: `${STABLE_SYSTEM_PREFIX}\n\n${ESTIMATION_INSTRUCTIONS}`,
      input: [
        {
          role: 'user',
          content: [
            {
              type: 'input_text',
              text: JSON.stringify({
                note: 'Historical effort values are architect estimates, not actuals.',
                currentFlow: input.currentFlow,
                historicalRecords: input.historicalRecords.map((record) => ({
                  issueKey: record.issueKey,
                  summary: record.summary,
                  platform: record.platform,
                  requestType: record.requestType,
                  requirementDescription: record.requirementDescription,
                  acceptanceCriteria: record.acceptanceCriteria,
                  estimatedEffortHours: record.estimatedEffortHours,
                  estimationBreakdown: record.estimationBreakdown,
                  relevanceScore: record.relevanceScore,
                })),
                historicalStatistics: input.statistics,
                allowedJiraKeys: allowedKeys,
                categories: [
                  'discovery — Discovery, Design & Analysis',
                  'development — Development, Documentation & Unit Testing',
                  'sit — SIT Deployment & Testing',
                  'uat — UAT Deployment & Testing',
                  'production — Production Deployment & Hypercare',
                ],
              }),
            },
          ],
        },
      ],
      text: {
        format: zodTextFormat(estimationAgentSchema, 'estimation_analysis'),
      },
      max_output_tokens: input.env.OPENAI_MAX_OUTPUT_TOKENS,
    })

    const usage = extractTokenUsage(response)
    const parsed = response.output_parsed as EstimationAgentResult | null
    if (!parsed) {
      throw new Error('Model returned no structured estimation output')
    }

    await finishSpan(input.prisma, span.id, {
      status: 'SUCCEEDED',
      model: input.env.OPENAI_PRIMARY_MODEL,
      ...usage,
      usdToCad: input.env.OPENAI_USD_TO_CAD,
      metadata: {
        cachedTokensReported: usage.cachedInputTokens,
        promptVersion: ESTIMATION_PROMPT_VERSION,
        historicalCount: input.historicalRecords.length,
      },
    })

    return parsed
  } catch (error) {
    const sanitized = sanitizeProviderError(error)
    await finishSpan(input.prisma, span.id, {
      status: 'FAILED',
      model: input.env.OPENAI_PRIMARY_MODEL,
      usdToCad: input.env.OPENAI_USD_TO_CAD,
      errorSanitized: sanitized.message,
    })
    throw error
  }
}

export function validateEstimationAgentOutput(
  parsed: EstimationAgentResult,
  historicalRecords: HistoricalJiraRecord[],
):
  | { ok: true; result: EstimationAgentResult; total: number }
  | { ok: false; errors: string[] } {
  const errors: string[] = []
  const allowed = new Set(historicalRecords.map((r) => r.issueKey))

  for (const key of parsed.supportingJiraKeys) {
    if (!allowed.has(key)) {
      errors.push(`Invented or unknown Jira reference: ${key}`)
    }
  }

  const hours = parsed.suggestedHours
  for (const [key, value] of Object.entries(hours)) {
    if (!Number.isFinite(value) || value < 0) {
      errors.push(`Invalid hours for ${key}`)
    }
  }

  if (!parsed.rationale.trim()) {
    errors.push('Rationale is required')
  }

  if (errors.length > 0) return { ok: false, errors }

  // Drop any duplicate keys and keep only valid references.
  const uniqueKeys = [...new Set(parsed.supportingJiraKeys)].filter((key) =>
    allowed.has(key),
  )

  return {
    ok: true,
    result: {
      ...parsed,
      supportingJiraKeys: uniqueKeys,
    },
    total: sumBreakdown(hours),
  }
}
