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
} from './pending-flows.js'
import type {
  ExtractionResult,
  PendingFlowDiscovery,
} from './schemas.js'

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
 * Retains partially discovered flows until platform + requestType are confirmed.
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

  if (Object.keys(projectPatch).length > 0) {
    try {
      await updateProjectValues(prisma, requestId, projectPatch)
      result.appliedProjectKeys.push(...Object.keys(projectPatch))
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
          // Incomplete identity → retain as pending discovery instead of failing hard.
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
              platform: operation.platform,
              requestType: operation.requestType,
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

        const before = await prisma.intakeFlow.findMany({ where: { requestId } })
        await addFlow(prisma, requestId, {
          name: String(resolvedName || operation.name),
          platform: operation.platform,
          requestType: operation.requestType,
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
      const message =
        error instanceof Error ? error.message : 'Failed to apply flow update'
      result.errors.push(message)
      result.validationFailureCategories.push(categorizeValidationError(message))
    }
  }

  // Materialize pending discoveries that now have platform + requestType.
  const remainingPending: PendingFlowDiscovery[] = []
  for (const pending of result.pendingFlowDiscoveries) {
    if (!isPendingReadyToMaterialize(pending)) {
      remainingPending.push(pending)
      continue
    }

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
      const duplicate = current.flows.find(
        (flow) => flow.name.trim().toLowerCase() === name.trim().toLowerCase(),
      )
      let flowId = duplicate?.id
      let flowKey = duplicate?.flowKey
      let existingValues = duplicate ? asRecord(duplicate.values) : {}

      if (!duplicate) {
        const before = await prisma.intakeFlow.findMany({ where: { requestId } })
        await addFlow(prisma, requestId, {
          name,
          platform: pending.platform,
          requestType: pending.requestType,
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

      const fieldUpdates = materializePendingToFieldUpdates(pending)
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

  // Fill business behavior / acceptance criteria for confirmed flows when
  // source/target are known but those fields were never asked or extracted.
  const latestFlows = await prisma.intakeFlow.findMany({ where: { requestId } })
  for (const flow of latestFlows) {
    if (flow.platform !== 'OIC' || flow.requestType !== 'NEW') continue
    const values = asRecord(flow.values)
    const provider = values.providerSystems
    const consumer = values.consumerSystems
    if (isEmpty(provider) || isEmpty(consumer)) continue

    const inferred = materializePendingToFieldUpdates({
      provisionalKey: `infer-${flow.flowKey}`,
      name: flow.name,
      sourceSystem: String(provider),
      targetSystem: String(consumer),
      businessProblem:
        typeof values.businessProcessContext === 'string'
          ? values.businessProcessContext
          : null,
      notes: null,
      platform: 'OIC',
      requestType: 'NEW',
      otherFacts: [],
    })
    const patchUpdates = inferred.filter((update) => {
      if (update.fieldKey === 'providerSystems') return false
      if (update.fieldKey === 'consumerSystems') return false
      if (update.fieldKey === 'acceptanceCriteriaConfirmation') return false
      return isEmpty(values[update.fieldKey])
    })

    // Mark acceptance criteria confirmed when the requester explicitly confirms.
    const confirmation = turn.flowOperations
      .flatMap((operation) => operation.fieldUpdates)
      .find((update) => update.fieldKey === 'acceptanceCriteriaConfirmation')
    const pendingConfirmation = result.pendingFlowDiscoveries.some((item) =>
      item.otherFacts.some(
        (fact) =>
          fact.label === 'acceptanceCriteriaConfirmation' &&
          /confirm/i.test(fact.value),
      ),
    )
    if (
      (confirmation || pendingConfirmation) &&
      typeof values.acceptanceCriteria === 'string' &&
      values.acceptanceCriteria.trim() &&
      !values.acceptanceCriteria.includes('[confirmed]')
    ) {
      patchUpdates.push({
        fieldKey: 'acceptanceCriteria',
        value: `${values.acceptanceCriteria.trim()}\n[confirmed]`,
        confidence: 'high',
        explicitCorrection: true,
      })
    }

    if (patchUpdates.length === 0) continue
    await applyFlowFieldUpdates(
      prisma,
      requestId,
      flow.id,
      values,
      patchUpdates,
      result,
    )
  }

  // Drop confirmation-only pending leftovers so they cannot re-trigger questions.
  result.pendingFlowDiscoveries = result.pendingFlowDiscoveries
    .map((item) => ({
      ...item,
      otherFacts: item.otherFacts.filter(
        (fact) => fact.label !== 'acceptanceCriteriaConfirmation',
      ),
    }))
    .filter(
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
