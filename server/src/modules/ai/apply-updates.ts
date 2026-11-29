import type { PrismaClient } from '../../db/prisma.js'
import {
  addFlow,
  updateFlow,
  updateProjectValues,
} from '../intake/request-service.js'
import {
  isPendingReadyToMaterialize,
  materializePendingToFieldUpdates,
  mergePendingFlowDiscoveries,
  resolvePendingIdentity,
} from './pending-flows.js'
import {
  BUSINESS_LOGIC_RESOLUTION_MARKER,
} from './field-resolution.js'
import type {
  ExtractionResult,
  PendingFlowDiscovery,
} from './schemas.js'
import { UNKNOWN_FIELD_VALUE } from '../intake/template-fields.js'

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
  rejected: string[]
  validationFailureCategories: string[]
  pendingFlowDiscoveries: PendingFlowDiscovery[]
  proposedProjectUpdateCount: number
  proposedFlowUpdateCount: number
  materializedPendingKeys: string[]
}

function emptyResult(
  proposedProjectUpdateCount: number,
  proposedFlowUpdateCount: number,
  pending: PendingFlowDiscovery[],
): ApplyResult {
  return {
    appliedProjectKeys: [],
    appliedFlowKeys: [],
    skipped: [],
    errors: [],
    rejected: [],
    validationFailureCategories: [],
    pendingFlowDiscoveries: pending,
    proposedProjectUpdateCount,
    proposedFlowUpdateCount,
    materializedPendingKeys: [],
  }
}

function categorizeValidationError(message: string): string {
  if (/unknown field/i.test(message)) return 'unknown_field'
  if (/system-managed/i.test(message)) return 'system_managed'
  if (/must be one of/i.test(message)) return 'enum_mismatch'
  if (/must be/i.test(message)) return 'type_mismatch'
  if (/add_flow requires/i.test(message)) return 'incomplete_flow_identity'
  if (/could not find flow/i.test(message)) return 'flow_not_found'
  return 'validation_error'
}

/**
 * Applies AI proposed updates through existing validation services.
 * Skips low-confidence overwrites of non-empty values unless explicitCorrection.
 * Skips all writes if the draft contentRevision advanced during the AI turn.
 * Materializes a draft flow once either platform or requestType is known;
 * the other identity field may remain an unresolved UNKNOWN placeholder.
 */
export async function applyIntakeTurnUpdates(
  prisma: PrismaClient,
  requestId: string,
  expectedRevision: number,
  turn: ExtractionResult,
  existingPending: PendingFlowDiscovery[] = [],
): Promise<ApplyResult> {
  const proposedProjectUpdateCount = turn.projectUpdates.length
  const proposedFlowUpdateCount = turn.flowOperations.reduce(
    (sum, op) => sum + op.fieldUpdates.length + (op.operation === 'add_flow' ? 1 : 0),
    0,
  )

  const mergedPending = mergePendingFlowDiscoveries(
    existingPending,
    turn.pendingFlowDiscoveries,
  )

  const result = emptyResult(
    proposedProjectUpdateCount,
    proposedFlowUpdateCount,
    mergedPending,
  )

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
    if (
      !isEmpty(existing) &&
      !update.explicitCorrection &&
      String(existing) === String(update.value)
    ) {
      continue
    }
    // Ambiguous (low) values must not overwrite confirmed draft fields.
    if (!isEmpty(existing) && !update.explicitCorrection && update.confidence === 'low') {
      result.skipped.push(
        `Skipped project field ${update.fieldKey} (ambiguous overwrite blocked)`,
      )
      continue
    }
    projectPatch[update.fieldKey] = update.value
  }

  if (turn.businessLogicResolution) {
    projectPatch[BUSINESS_LOGIC_RESOLUTION_MARKER] = turn.businessLogicResolution
  } else if (
    typeof projectPatch.expectedBusinessLogic === 'string' &&
    projectPatch.expectedBusinessLogic.trim() === UNKNOWN_FIELD_VALUE
  ) {
    projectPatch[BUSINESS_LOGIC_RESOLUTION_MARKER] = 'CONFIRMED_TBD'
  } else if (
    typeof projectPatch.expectedBusinessLogic === 'string' &&
    projectPatch.expectedBusinessLogic.trim() &&
    projectPatch.expectedBusinessLogic.trim() !== UNKNOWN_FIELD_VALUE &&
    !existingProject[BUSINESS_LOGIC_RESOLUTION_MARKER]
  ) {
    // Preliminary capture without an explicit LLM sufficiency signal stays unresolved.
    projectPatch[BUSINESS_LOGIC_RESOLUTION_MARKER] = 'UNRESOLVED'
  }

  if (Object.keys(projectPatch).length > 0) {
    try {
      await updateProjectValues(prisma, requestId, projectPatch)
      result.appliedProjectKeys.push(
        ...Object.keys(projectPatch).filter((key) => !key.startsWith('_')),
      )
      if (BUSINESS_LOGIC_RESOLUTION_MARKER in projectPatch) {
        result.appliedProjectKeys.push(BUSINESS_LOGIC_RESOLUTION_MARKER)
      }
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : 'Failed to apply project updates'
      result.errors.push(message)
      result.rejected.push(...Object.keys(projectPatch))
      result.validationFailureCategories.push(categorizeValidationError(message))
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
          const identityPatch: {
            name?: string
            platform?: 'OIC' | 'OMFT' | 'UNKNOWN'
            requestType?: 'NEW' | 'ENHANCEMENT' | 'UNKNOWN'
            confirmDiscardIncompatible?: boolean
          } = {}
          if (operation.name && operation.name.trim() !== duplicate.name) {
            identityPatch.name = operation.name.trim()
          }
          if (
            operation.platform &&
            operation.platform !== duplicate.platform
          ) {
            identityPatch.platform = operation.platform
            identityPatch.confirmDiscardIncompatible = true
          }
          if (
            operation.requestType &&
            operation.requestType !== duplicate.requestType
          ) {
            identityPatch.requestType = operation.requestType
            identityPatch.confirmDiscardIncompatible = true
          }
          if (Object.keys(identityPatch).length > 0) {
            await updateFlow(prisma, requestId, duplicate.id, identityPatch)
            const refreshed = await prisma.intakeFlow.findUniqueOrThrow({
              where: { id: duplicate.id },
            })
            const idx = current.flows.findIndex((flow) => flow.id === duplicate.id)
            if (idx >= 0) current.flows[idx] = refreshed
            await applyFlowFieldUpdates(
              prisma,
              requestId,
              refreshed.id,
              asRecord(refreshed.values),
              operation.fieldUpdates,
              result,
            )
          } else {
            await applyFlowFieldUpdates(
              prisma,
              requestId,
              duplicate.id,
              asRecord(duplicate.values),
              operation.fieldUpdates,
              result,
            )
          }
          result.appliedFlowKeys.push(duplicate.flowKey)
          continue
        }

        if (!operation.name || (!operation.platform && !operation.requestType)) {
          // No usable identity yet → retain as pending discovery.
          const pendingFromOp: PendingFlowDiscovery = {
            provisionalKey:
              operation.flowKey?.trim() ||
              `pending-${(operation.name ?? 'flow').toLowerCase().replace(/\s+/g, '-')}`,
            name: operation.name,
            sourceSystem: null,
            targetSystem: null,
            businessProblem: null,
            notes: null,
            platform: operation.platform,
            requestType: operation.requestType,
            otherFacts: operation.fieldUpdates.map((update) => ({
              label: update.fieldKey,
              value: Array.isArray(update.value)
                ? update.value.join(', ')
                : String(update.value),
            })),
          }
          result.pendingFlowDiscoveries = mergePendingFlowDiscoveries(
            result.pendingFlowDiscoveries,
            [pendingFromOp],
          )
          result.skipped.push(
            'add_flow deferred to pendingFlowDiscoveries (platform/requestType/name incomplete)',
          )
          continue
        }

        // Fold the single complementary pending discovery into this confirmed flow.
        let fieldUpdates = [...operation.fieldUpdates]
        if (result.pendingFlowDiscoveries.length > 0) {
          const donor =
            result.pendingFlowDiscoveries.find(
              (item) =>
                item.name &&
                operation.name &&
                item.name.trim().toLowerCase() ===
                  operation.name.trim().toLowerCase(),
            ) ??
            (result.pendingFlowDiscoveries.length === 1
              ? result.pendingFlowDiscoveries[0]
              : undefined)
          if (donor) {
            const enriched = materializePendingToFieldUpdates({
              ...donor,
              platform: operation.platform ?? donor.platform,
              requestType: operation.requestType ?? donor.requestType,
              name: operation.name,
            })
            const existingKeys = new Set(fieldUpdates.map((item) => item.fieldKey))
            for (const update of enriched) {
              if (!existingKeys.has(update.fieldKey)) fieldUpdates.push(update)
            }
            result.pendingFlowDiscoveries = result.pendingFlowDiscoveries.filter(
              (item) => item !== donor,
            )
            result.materializedPendingKeys.push(donor.provisionalKey)
          }
        }

        const resolvedName =
          operation.name.trim() ||
          fieldUpdates
            .find((item) => item.fieldKey === 'providerSystems')
            ?.value?.toString()

        const platform = operation.platform ?? 'UNKNOWN'
        const requestType = operation.requestType ?? 'UNKNOWN'
        const unresolvedIdentity: Array<'platform' | 'requestType'> = []
        if (!operation.platform) unresolvedIdentity.push('platform')
        if (!operation.requestType) unresolvedIdentity.push('requestType')

        const before = await prisma.intakeFlow.findMany({ where: { requestId } })
        await addFlow(prisma, requestId, {
          name: String(resolvedName || operation.name),
          platform,
          requestType,
          unresolvedIdentity:
            unresolvedIdentity.length > 0 ? unresolvedIdentity : undefined,
        })
        const after = await prisma.intakeFlow.findMany({ where: { requestId } })
        const created = after.find(
          (flow) => !before.some((item) => item.id === flow.id),
        )
        if (created && fieldUpdates.length > 0) {
          await applyFlowFieldUpdates(
            prisma,
            requestId,
            created.id,
            asRecord(created.values),
            fieldUpdates,
            result,
          )
        }
        if (created) {
          result.appliedFlowKeys.push(created.flowKey)
          current.flows.push(created)
        }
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
        const message = `Could not find flow to update (${operation.flowKey ?? operation.name ?? 'unknown'})`
        result.errors.push(message)
        result.validationFailureCategories.push(categorizeValidationError(message))
        continue
      }

      const identityPatch: {
        name?: string
        platform?: 'OIC' | 'OMFT' | 'UNKNOWN'
        requestType?: 'NEW' | 'ENHANCEMENT' | 'UNKNOWN'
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
      const message =
        error instanceof Error ? error.message : 'Failed to apply flow update'
      result.errors.push(message)
      result.validationFailureCategories.push(categorizeValidationError(message))
    }
  }

  // Materialize pending discoveries once either platform or requestType is known.
  const remainingPending: PendingFlowDiscovery[] = []
  for (const pending of result.pendingFlowDiscoveries) {
    if (!isPendingReadyToMaterialize(pending)) {
      remainingPending.push(pending)
      continue
    }

    const identity = resolvePendingIdentity(pending)
    const name =
      pending.name?.trim() ||
      [
        pending.sourceSystem,
        pending.targetSystem ? `to ${pending.targetSystem}` : null,
        'Asset Sync',
      ]
        .filter(Boolean)
        .join(' ')
        .replace(/\s+/g, ' ')
        .trim() ||
      'Integration flow'

    try {
      // Prefer a single draft flow — update identity rather than creating duplicates.
      const duplicate =
        current.flows.find(
          (flow) => flow.name.trim().toLowerCase() === name.trim().toLowerCase(),
        ) ?? (current.flows.length === 1 ? current.flows[0] : undefined)
      let flowId = duplicate?.id
      let flowKey = duplicate?.flowKey
      let existingValues = duplicate ? asRecord(duplicate.values) : {}

      if (duplicate) {
        const identityPatch: {
          name?: string
          platform?: 'OIC' | 'OMFT' | 'UNKNOWN'
          requestType?: 'NEW' | 'ENHANCEMENT' | 'UNKNOWN'
          confirmDiscardIncompatible?: boolean
        } = {}
        if (pending.name?.trim() && pending.name.trim() !== duplicate.name) {
          identityPatch.name = pending.name.trim()
        }
        if (
          identity.platformProvided &&
          identity.platform !== duplicate.platform
        ) {
          identityPatch.platform = identity.platform
          identityPatch.confirmDiscardIncompatible = true
        }
        if (
          identity.requestTypeProvided &&
          identity.requestType !== duplicate.requestType
        ) {
          identityPatch.requestType = identity.requestType
          identityPatch.confirmDiscardIncompatible = true
        }
        if (Object.keys(identityPatch).length > 0) {
          await updateFlow(prisma, requestId, duplicate.id, identityPatch)
          const refreshed = await prisma.intakeFlow.findUniqueOrThrow({
            where: { id: duplicate.id },
          })
          existingValues = asRecord(refreshed.values)
          const idx = current.flows.findIndex((flow) => flow.id === duplicate.id)
          if (idx >= 0) current.flows[idx] = refreshed
        }
      } else {
        const unresolvedIdentity: Array<'platform' | 'requestType'> = []
        if (!identity.platformProvided) unresolvedIdentity.push('platform')
        if (!identity.requestTypeProvided) unresolvedIdentity.push('requestType')

        const before = await prisma.intakeFlow.findMany({ where: { requestId } })
        await addFlow(prisma, requestId, {
          name,
          platform: identity.platform,
          requestType: identity.requestType,
          unresolvedIdentity:
            unresolvedIdentity.length > 0 ? unresolvedIdentity : undefined,
        })
        const after = await prisma.intakeFlow.findMany({ where: { requestId } })
        const created = after.find(
          (flow) => !before.some((item) => item.id === flow.id),
        )
        if (!created) {
          remainingPending.push(pending)
          result.errors.push('Failed to materialize pending flow')
          continue
        }
        flowId = created.id
        flowKey = created.flowKey
        existingValues = asRecord(created.values)
        current.flows.push(created)
      }

      const fieldUpdates = materializePendingToFieldUpdates({
        ...pending,
        platform: identity.platform,
        requestType: identity.requestType,
      })
      if (flowId && fieldUpdates.length > 0) {
        await applyFlowFieldUpdates(
          prisma,
          requestId,
          flowId,
          existingValues,
          fieldUpdates,
          result,
        )
      }
      if (flowKey) {
        result.appliedFlowKeys.push(flowKey)
        result.materializedPendingKeys.push(pending.provisionalKey)
      }
    } catch (error) {
      remainingPending.push(pending)
      const message =
        error instanceof Error
          ? error.message
          : 'Failed to materialize pending flow'
      result.errors.push(message)
      result.validationFailureCategories.push(categorizeValidationError(message))
    }
  }

  result.pendingFlowDiscoveries = remainingPending

  // Promote articulated pending business context into expectedBusinessLogic once.
  const latestProject = asRecord(
    (
      await prisma.intakeRequest.findUniqueOrThrow({
        where: { id: requestId },
        select: { projectValues: true },
      })
    ).projectValues,
  )
  if (isEmpty(latestProject.expectedBusinessLogic)) {
    const logicSource =
      turn.pendingFlowDiscoveries.find(
        (item) => item.sourceSystem || item.targetSystem || item.businessProblem,
      ) ??
      result.pendingFlowDiscoveries.find(
        (item) => item.sourceSystem || item.targetSystem || item.businessProblem,
      )
    if (logicSource) {
      const parts = [
        logicSource.sourceSystem && logicSource.targetSystem
          ? `Synchronize information from ${logicSource.sourceSystem} to ${logicSource.targetSystem}.`
          : null,
        logicSource.businessProblem,
      ].filter(Boolean)
      if (parts.length > 0) {
        try {
          await updateProjectValues(prisma, requestId, {
            expectedBusinessLogic: parts.join(' '),
            // Synthetic promotion is preliminary until the LLM confirms sufficiency.
            [BUSINESS_LOGIC_RESOLUTION_MARKER]: 'UNRESOLVED',
          })
          result.appliedProjectKeys.push('expectedBusinessLogic')
        } catch {
          // Validation failures are already categorized elsewhere.
        }
      }
    }
  }

  result.pendingFlowDiscoveries = result.pendingFlowDiscoveries.filter(
    (item) =>
      item.platform ||
      item.requestType ||
      item.sourceSystem ||
      item.targetSystem ||
      item.businessProblem ||
      item.name ||
      item.otherFacts.length > 0,
  )

  result.validationFailureCategories = [
    ...new Set(result.validationFailureCategories),
  ]
  result.appliedFlowKeys = [...new Set(result.appliedFlowKeys)]
  result.appliedProjectKeys = [...new Set(result.appliedProjectKeys)]

  return result
}

async function applyFlowFieldUpdates(
  prisma: PrismaClient,
  requestId: string,
  flowId: string,
  existingValues: Record<string, unknown>,
  updates: ExtractionResult['flowOperations'][number]['fieldUpdates'],
  result: ApplyResult,
) {
  const patch: Record<string, unknown> = {}
  for (const update of updates) {
    // Internal orchestration markers — never template fields.
    if (
      update.fieldKey === 'acceptanceCriteriaConfirmation' ||
      update.fieldKey === 'syncScope'
    ) {
      continue
    }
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
    // Ambiguous information must not overwrite confirmed values without correction.
    if (
      !isEmpty(existing) &&
      !update.explicitCorrection &&
      update.confidence === 'low'
    ) {
      result.skipped.push(
        `Skipped flow field ${update.fieldKey} (ambiguous overwrite blocked)`,
      )
      continue
    }
    patch[update.fieldKey] = update.value
  }
  if (Object.keys(patch).length === 0) return
  try {
    await updateFlow(prisma, requestId, flowId, { values: patch })
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'Failed to apply flow field updates'
    result.errors.push(message)
    result.rejected.push(...Object.keys(patch))
    result.validationFailureCategories.push(categorizeValidationError(message))
  }
}
