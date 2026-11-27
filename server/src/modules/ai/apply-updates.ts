import type { PrismaClient } from '../../db/prisma.js'
import {
  addFlow,
  updateFlow,
  updateProjectValues,
} from '../intake/request-service.js'
import type { IntakeTurnResult } from './schemas.js'

function asRecord(value: unknown): Record<string, unknown> {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    return value as Record<string, unknown>
  }
  return {}
}

function isEmpty(value: unknown): boolean {
  if (value === null || value === undefined) return true
  if (typeof value === 'string') return value.trim().length === 0
  if (Array.isArray(value)) return value.length === 0
  return false
}

export interface ApplyResult {
  appliedProjectKeys: string[]
  appliedFlowKeys: string[]
  skipped: string[]
  errors: string[]
}

/**
 * Applies AI proposed updates through existing validation services.
 * Skips low-confidence overwrites of non-empty values unless explicitCorrection.
 * Skips all writes if the draft contentRevision advanced during the AI turn.
 */
export async function applyIntakeTurnUpdates(
  prisma: PrismaClient,
  requestId: string,
  expectedRevision: number,
  turn: IntakeTurnResult,
): Promise<ApplyResult> {
  const result: ApplyResult = {
    appliedProjectKeys: [],
    appliedFlowKeys: [],
    skipped: [],
    errors: [],
  }

  const current = await prisma.intakeRequest.findUniqueOrThrow({
    where: { id: requestId },
    include: { flows: true },
  })

  if (current.contentRevision !== expectedRevision) {
    result.skipped.push(
      'Draft changed during AI processing; field updates were not applied to avoid overwriting newer edits.',
    )
    return result
  }

  const projectPatch: Record<string, unknown> = {}
  const existingProject = asRecord(current.projectValues)
  for (const update of turn.projectUpdates) {
    const existing = existingProject[update.fieldKey]
    if (
      !isEmpty(existing) &&
      !update.explicitCorrection &&
      update.confidence !== 'high'
    ) {
      result.skipped.push(
        `Skipped project field ${update.fieldKey} (existing value; low/medium confidence)`,
      )
      continue
    }
    if (!isEmpty(existing) && !update.explicitCorrection && String(existing) === String(update.value)) {
      continue
    }
    projectPatch[update.fieldKey] = update.value
  }

  if (Object.keys(projectPatch).length > 0) {
    try {
      await updateProjectValues(prisma, requestId, projectPatch)
      result.appliedProjectKeys.push(...Object.keys(projectPatch))
    } catch (error) {
      result.errors.push(
        error instanceof Error
          ? error.message
          : 'Failed to apply project updates',
      )
    }
  }

  for (const operation of turn.flowOperations) {
    try {
      if (operation.operation === 'add_flow') {
        const duplicate = current.flows.find((flow) => {
          if (operation.flowKey && flow.flowKey === operation.flowKey) return true
          if (
            operation.name &&
            flow.name.trim().toLowerCase() === operation.name.trim().toLowerCase()
          ) {
            return true
          }
          return false
        })
        if (duplicate) {
          result.skipped.push(
            `Skipped duplicate flow creation for ${operation.name ?? operation.flowKey ?? 'unnamed'}`,
          )
          // Fall through to update existing flow instead.
          await applyFlowFieldUpdates(
            prisma,
            requestId,
            duplicate.id,
            asRecord(duplicate.values),
            operation.fieldUpdates,
            result,
          )
          continue
        }

        if (!operation.name || !operation.platform || !operation.requestType) {
          result.errors.push(
            'add_flow requires name, platform, and requestType',
          )
          continue
        }

        const before = await prisma.intakeFlow.findMany({ where: { requestId } })
        await addFlow(prisma, requestId, {
          name: operation.name,
          platform: operation.platform,
          requestType: operation.requestType,
        })
        const after = await prisma.intakeFlow.findMany({ where: { requestId } })
        const created = after.find(
          (flow) => !before.some((item) => item.id === flow.id),
        )
        if (created && operation.fieldUpdates.length > 0) {
          await applyFlowFieldUpdates(
            prisma,
            requestId,
            created.id,
            asRecord(created.values),
            operation.fieldUpdates,
            result,
          )
        }
        if (created) result.appliedFlowKeys.push(created.flowKey)
        continue
      }

      // update_flow
      const target =
        current.flows.find((flow) => flow.flowKey === operation.flowKey) ??
        current.flows.find(
          (flow) =>
            operation.name &&
            flow.name.trim().toLowerCase() === operation.name.trim().toLowerCase(),
        )
      if (!target) {
        result.errors.push(
          `Could not find flow to update (${operation.flowKey ?? operation.name ?? 'unknown'})`,
        )
        continue
      }

      const identityPatch: {
        name?: string
        platform?: 'OIC' | 'OMFT'
        requestType?: 'NEW' | 'ENHANCEMENT'
        confirmDiscardIncompatible?: boolean
      } = {}
      if (operation.name) identityPatch.name = operation.name
      if (operation.platform && operation.platform !== target.platform) {
        identityPatch.platform = operation.platform
        identityPatch.confirmDiscardIncompatible = true
      }
      if (
        operation.requestType &&
        operation.requestType !== target.requestType
      ) {
        identityPatch.requestType = operation.requestType
        identityPatch.confirmDiscardIncompatible = true
      }
      if (Object.keys(identityPatch).length > 0) {
        await updateFlow(prisma, requestId, target.id, identityPatch)
      }

      await applyFlowFieldUpdates(
        prisma,
        requestId,
        target.id,
        asRecord(target.values),
        operation.fieldUpdates,
        result,
      )
      result.appliedFlowKeys.push(target.flowKey)
    } catch (error) {
      result.errors.push(
        error instanceof Error ? error.message : 'Failed to apply flow update',
      )
    }
  }

  return result
}

async function applyFlowFieldUpdates(
  prisma: PrismaClient,
  requestId: string,
  flowId: string,
  existingValues: Record<string, unknown>,
  updates: IntakeTurnResult['flowOperations'][number]['fieldUpdates'],
  result: ApplyResult,
) {
  const patch: Record<string, unknown> = {}
  for (const update of updates) {
    const existing = existingValues[update.fieldKey]
    if (
      !isEmpty(existing) &&
      !update.explicitCorrection &&
      update.confidence !== 'high'
    ) {
      result.skipped.push(
        `Skipped flow field ${update.fieldKey} (existing value; low/medium confidence)`,
      )
      continue
    }
    patch[update.fieldKey] = update.value
  }
  if (Object.keys(patch).length === 0) return
  await updateFlow(prisma, requestId, flowId, { values: patch })
}
