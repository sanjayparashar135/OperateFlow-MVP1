import type { Env } from '../../config/env.js'
import { resolveReasoningEffort, type ReasoningEffort } from '../../config/env.js'
import type { PrismaClient } from '../../db/prisma.js'
import {
  INTENT_CLASSIFIER_INSTRUCTIONS,
  INTELLIGENT_INTAKE_INSTRUCTIONS,
  INTELLIGENT_INTAKE_PROMPT_VERSION,
  PROMPT_VERSION,
  STABLE_SYSTEM_PREFIX,
} from '../ai/prompts/versions.js'
import { AGENT_IDS, type AgentId } from './agent-ids.js'
import { getPublishedConfig } from './model-config-registry.js'
import { composePromptContent, getPublishedPrompt } from './prompt-registry.js'

export interface ResolvedRuntime {
  agentId: AgentId
  promptContent: string
  promptVersion: string
  model: string
  reasoningEffort: ReasoningEffort
  maxOutputTokens: number
  modelConfigVersion: string
}

function fallbackPrompt(agentId: AgentId): { content: string; version: string } {
  if (agentId === AGENT_IDS.INTENT_CLASSIFICATION) {
    return {
      version: PROMPT_VERSION,
      content: composePromptContent({
        stablePrefix: STABLE_SYSTEM_PREFIX,
        instructions: INTENT_CLASSIFIER_INSTRUCTIONS,
      }),
    }
  }
  if (agentId === AGENT_IDS.INTELLIGENT_INTAKE) {
    return {
      version: INTELLIGENT_INTAKE_PROMPT_VERSION,
      content: composePromptContent({
        stablePrefix: STABLE_SYSTEM_PREFIX,
        instructions: INTELLIGENT_INTAKE_INSTRUCTIONS,
      }),
    }
  }
  if (agentId === AGENT_IDS.REQUEST_ASSESSMENT) {
    return {
      version: 'assessment-v1',
      content: composePromptContent({
        stablePrefix: STABLE_SYSTEM_PREFIX,
        instructions:
          'You are the OperateFlow Request Assessment Agent. Provide qualitative assessment suggestions only. Do not produce effort hours.',
      }),
    }
  }
  if (agentId === AGENT_IDS.DELIVERY_PLANNING) {
    return {
      version: 'delivery-planning-v2',
      content: composePromptContent({
        stablePrefix: STABLE_SYSTEM_PREFIX,
        instructions:
          'You are the OperateFlow Delivery Planning Agent. Explain the top-ranked eligible resource concisely. Never invent resources, dates, skills, or capacity. Do not restate capacity math.',
      }),
    }
  }
  if (agentId === AGENT_IDS.DELIVERY_ESCALATION) {
    return {
      version: 'delivery-escalation-v1',
      content: composePromptContent({
        stablePrefix: STABLE_SYSTEM_PREFIX,
        instructions:
          'You are the OperateFlow Delivery Escalation Agent. Produce concise technicalSummary and businessUpdate. Never invent identifiers. Keep businessUpdate non-technical.',
      }),
    }
  }
  return {
    version: 'estimation-v1',
    content: composePromptContent({
      stablePrefix: STABLE_SYSTEM_PREFIX,
      instructions:
        'You are the OperateFlow Estimation Analysis Agent. Provide advisory estimates only.',
    }),
  }
}

function fallbackConfig(
  agentId: AgentId,
  env: Env,
): {
  model: string
  reasoningEffort: ReasoningEffort
  maxOutputTokens: number
  version: string
} {
  if (agentId === AGENT_IDS.INTENT_CLASSIFICATION) {
    return {
      model: env.OPENAI_CLASSIFIER_MODEL,
      reasoningEffort: env.OPENAI_CLASSIFIER_REASONING_EFFORT,
      maxOutputTokens: env.OPENAI_MAX_OUTPUT_TOKENS,
      version: 'config-v1',
    }
  }
  if (agentId === AGENT_IDS.DELIVERY_ESCALATION) {
    return {
      model: env.OPENAI_PRIMARY_MODEL,
      reasoningEffort: 'low',
      maxOutputTokens: env.OPENAI_MAX_OUTPUT_TOKENS,
      version: 'config-v1',
    }
  }
  return {
    model: env.OPENAI_PRIMARY_MODEL,
    reasoningEffort: env.OPENAI_REASONING_EFFORT,
    maxOutputTokens: env.OPENAI_MAX_OUTPUT_TOKENS,
    version: 'config-v1',
  }
}

export async function resolveAgentRuntime(
  prisma: PrismaClient,
  env: Env,
  agentId: AgentId,
  overrides?: {
    promptVersion?: string | null
    modelConfigVersion?: string | null
    promptContent?: string | null
    model?: string | null
    reasoningEffort?: ReasoningEffort | null
    maxOutputTokens?: number | null
  },
): Promise<ResolvedRuntime> {
  const promptRow = await getPublishedPrompt(
    prisma,
    agentId,
    overrides?.promptVersion,
  )
  const configRow = await getPublishedConfig(
    prisma,
    agentId,
    overrides?.modelConfigVersion,
  )

  const promptFallback = fallbackPrompt(agentId)
  const configFallback = fallbackConfig(agentId, env)

  const model = overrides?.model?.trim() || configRow?.model || configFallback.model
  const configuredEffort = (overrides?.reasoningEffort ||
    (configRow?.reasoningEffort as ReasoningEffort | undefined) ||
    configFallback.reasoningEffort) as ReasoningEffort

  return {
    agentId,
    promptContent:
      overrides?.promptContent?.trim() ||
      promptRow?.content ||
      promptFallback.content,
    promptVersion: promptRow?.version || promptFallback.version,
    model,
    reasoningEffort: resolveReasoningEffort(model, configuredEffort),
    maxOutputTokens:
      overrides?.maxOutputTokens ||
      configRow?.maxOutputTokens ||
      configFallback.maxOutputTokens,
    modelConfigVersion: configRow?.version || configFallback.version,
  }
}
