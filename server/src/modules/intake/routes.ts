import type { FastifyPluginAsync } from 'fastify'
import { z } from 'zod'
import type { PrismaClient } from '../../db/prisma.js'
import type { Prisma } from '../../generated/prisma/client.js'
import {
  canReadRequest,
  canSubmitRequest,
  canWriteDraft,
  permissionsFor,
} from '../auth/permissions.js'
import { summarizeIntakeReadiness } from '../ai/field-resolution.js'
import { loadPendingFlowDiscoveries } from '../ai/pending-flows.js'
import { calculateCompleteness } from './completeness.js'
import {
  addFlow,
  createDraftRequest,
  deleteDraftRequest,
  deleteFlow,
  recomputeCompleteness,
  updateFlow,
  updateProjectValues,
} from './request-service.js'
import {
  getLatestPublishedTemplate,
  getTemplateByVersion,
} from './template-service.js'
import {
  serializeSubmissionError,
  submitRequest,
} from '../submission/submission-service.js'
import { isBrowserValidationFixture } from '../demo-data/test-artifacts.js'
import { ESTIMATION_CATEGORIES } from '../estimation/categories.js'
import { parseHistoricalSnapshot } from '../estimation/historical.js'

interface IntakeRoutesOptions {
  prisma: PrismaClient
}

function asRecord(value: unknown): Record<string, unknown> {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    return value as Record<string, unknown>
  }
  return {}
}

function requestListWhere(
  user: {
    id: string
    role: string
  },
): Prisma.IntakeRequestWhereInput {
  const perms = permissionsFor(user as never)
  const businessOnly = { isEvaluation: false } as const
  if (perms.canReadOwnDraft && !perms.canReadSubmitted) {
    return { ...businessOnly, requesterId: user.id }
  }
  if (perms.canReadSubmitted && perms.canReadOwnDraft) {
    return { ...businessOnly, requesterId: user.id }
  }
  if (perms.canReadSubmitted) {
    return { ...businessOnly, status: { not: 'DRAFT' } }
  }
  return { id: '__none__' }
}

async function loadRequestDetail(prisma: PrismaClient, id: string) {
  return prisma.intakeRequest.findUnique({
    where: { id },
    include: {
      flows: {
        orderBy: { sortOrder: 'asc' },
        include: {
          jiraRecord: true,
          assessment: true,
          deliveryPlan: {
            include: {
              resource: { select: { id: true, displayName: true } },
            },
          },
          executionCycles: {
            where: { status: 'ACTIVE' },
            orderBy: { cycleNumber: 'desc' },
            take: 1,
            include: {
              operationsOwner: {
                select: { id: true, name: true },
              },
              escalations: {
                where: { isActive: true, status: { not: 'RESOLVED' } },
                take: 1,
                include: {
                  aiCommunications: {
                    orderBy: { createdAt: 'desc' },
                    take: 1,
                    select: {
                      businessUpdate: true,
                      generationStatus: true,
                    },
                  },
                },
              },
            },
          },
        },
      },
      template: {
        include: { fields: { orderBy: { displayOrder: 'asc' } } },
      },
      requester: { select: { id: true, name: true, email: true, role: true } },
      serviceNowRecord: true,
      jiraRecords: { orderBy: { createdAt: 'asc' } },
      conversations: {
        orderBy: { updatedAt: 'desc' },
        take: 1,
        include: {
          messages: {
            orderBy: { createdAt: 'desc' },
            take: 40,
            select: { metadata: true },
          },
        },
      },
    },
  })
}

export const intakeRoutes: FastifyPluginAsync<IntakeRoutesOptions> = async (
  app,
  options,
) => {
  app.get(
    '/api/v1/templates/current',
    { preHandler: [app.authenticate] },
    async (request) => {
      const template = await getLatestPublishedTemplate(options.prisma)
      return { template, requestId: request.requestId }
    },
  )

  app.get(
    '/api/v1/templates/:version',
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const params = z
        .object({ version: z.coerce.number().int().positive() })
        .parse(request.params)
      const template = await getTemplateByVersion(
        options.prisma,
        params.version,
      )
      if (!template) {
        return reply.status(404).send({
          error: 'not_found',
          message: 'Template version not found',
          requestId: request.requestId,
        })
      }
      return { template, requestId: request.requestId }
    },
  )

  app.get(
    '/api/v1/requests',
    { preHandler: [app.authenticate] },
    async (request) => {
      const query = z
        .object({
          q: z.string().optional(),
          platform: z.enum(['OIC', 'OMFT', 'UNKNOWN']).optional(),
          status: z.string().optional(),
        })
        .parse(request.query)

      const user = request.user!
      const where = requestListWhere(user)

      const requests = await options.prisma.intakeRequest.findMany({
        where,
        include: {
          flows: { orderBy: { sortOrder: 'asc' } },
          requester: { select: { id: true, name: true, email: true } },
          serviceNowRecord: { select: { id: true, snowNumber: true, status: true } },
          jiraRecords: {
            select: {
              id: true,
              issueKey: true,
              status: true,
              platform: true,
              requestType: true,
              estimatedEffortHours: true,
            },
            orderBy: { createdAt: 'asc' },
          },
        },
        orderBy: { updatedAt: 'desc' },
      })

      const filtered = requests.filter((item) => {
        if (query.status && item.status !== query.status) return false
        if (query.platform) {
          if (!item.flows.some((flow) => flow.platform === query.platform)) {
            return false
          }
        }
        if (query.q) {
          const needle = query.q.toLowerCase()
          const projectName = String(
            asRecord(item.projectValues).projectName ?? '',
          ).toLowerCase()
          const snow = item.serviceNowRecord?.snowNumber.toLowerCase() ?? ''
          const jira = item.jiraRecords
            .map((j) => j.issueKey.toLowerCase())
            .join(' ')
          return (
            item.publicId.toLowerCase().includes(needle) ||
            projectName.includes(needle) ||
            snow.includes(needle) ||
            jira.includes(needle) ||
            item.flows.some((flow) => flow.name.toLowerCase().includes(needle))
          )
        }
        return true
      })

      return { requests: filtered, requestId: request.requestId }
    },
  )

  app.post(
    '/api/v1/requests',
    {
      preHandler: [
        app.requirePermission((permissions) => permissions.canCreateDraft),
      ],
    },
    async (request) => {
      const created = await createDraftRequest(options.prisma, request.user!)
      return { request: created, requestId: request.requestId }
    },
  )

  app.get(
    '/api/v1/requests/:id',
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const params = z.object({ id: z.string().min(1) }).parse(request.params)
      const item = await loadRequestDetail(options.prisma, params.id)
      if (!item || !canReadRequest(request.user!, item)) {
        return reply.status(404).send({
          error: 'not_found',
          message: 'Request not found',
          requestId: request.requestId,
        })
      }

      const completeness = calculateCompleteness({
        fields: item.template.fields.map((field) => ({
          fieldKey: field.fieldKey,
          scope: field.scope,
          platform: field.platform,
          requestType: field.requestType,
          requiredMode: field.requiredMode,
          condition: field.condition,
          systemManaged: field.systemManaged,
          dataType: field.dataType,
        })),
        projectValues: asRecord(item.projectValues),
        flows: item.flows.map((flow) => ({
          platform: flow.platform,
          requestType: flow.requestType,
          values: {
            flowKey: flow.flowKey,
            flowName: flow.name,
            platform: flow.platform,
            flowRequestType: flow.requestType,
            ...asRecord(flow.values),
          },
        })),
      })

      const pendingFlowDiscoveries = loadPendingFlowDiscoveries(
        item.conversations?.[0]?.messages ?? [],
      )
      const intakeReadiness = summarizeIntakeReadiness({
        projectValues: asRecord(item.projectValues),
        flows: item.flows,
        pendingFlowDiscoveries,
      })
      const { conversations: _conversations, ...requestWithoutConversation } =
        item

      const requestWithDelivery = {
        ...requestWithoutConversation,
        flows: requestWithoutConversation.flows.map((flow) => {
          const plan = flow.deliveryPlan
          const cycle = flow.executionCycles?.[0] ?? null
          const activeEscalation = cycle?.escalations?.[0] ?? null
          const { deliveryPlan, executionCycles, ...rest } = flow
          return {
            ...rest,
            deliveryPlanStatus: plan?.status ?? 'UNPLANNED',
            delivery: {
              assigned:
                plan?.status === 'ASSIGNED' || plan?.status === 'COMPLETED',
              resourceName: plan?.resource?.displayName ?? null,
              approvedEffortHours: plan?.approvedEffortHours ?? null,
              plannedStartDate: plan?.plannedStartDate
                ? plan.plannedStartDate.toISOString().slice(0, 10)
                : null,
              plannedCompletionDate: plan?.plannedCompletionDate
                ? plan.plannedCompletionDate.toISOString().slice(0, 10)
                : null,
              targetGoLiveDate: plan?.targetGoLiveDate
                ? plan.targetGoLiveDate.toISOString().slice(0, 10)
                : null,
              executionStage: cycle?.stage ?? null,
              isBlocked: cycle?.isBlocked ?? false,
              cycleId: cycle?.id ?? null,
              operationsOwnerName: cycle?.operationsOwner?.name ?? null,
              businessUpdate:
                activeEscalation?.aiCommunications?.[0]?.businessUpdate ?? null,
            },
          }
        }),
      }

      const {
        requesterVisibleIndicative,
        resolveReferenceTitles,
        snapshotReferenceIssueKeys,
      } = await import('../estimation/baseline-service.js')
      const { parseHistoricalSnapshot } = await import(
        '../estimation/historical.js'
      )

      const referenceTitles = await resolveReferenceTitles(
        options.prisma,
        item.flows.flatMap((flow) =>
          snapshotReferenceIssueKeys(flow.indicativeEstimationSnapshot),
        ),
      )

      const flowEstimations = item.flows.map((flow) => {
        const assessment = flow.assessment
        const indicative = requesterVisibleIndicative(
          flow.indicativeEstimationSnapshot,
          referenceTitles,
        )
        const baseline = parseHistoricalSnapshot(
          assessment?.historicalBaselineSnapshot,
        )
        const finalized = assessment?.status === 'FINALIZED'
        const architectTotal = finalized ? assessment?.totalHours ?? null : null
        const phaseHours = finalized
          ? {
              discovery: assessment?.discoveryHours ?? null,
              development: assessment?.developmentHours ?? null,
              sit: assessment?.sitHours ?? null,
              uat: assessment?.uatHours ?? null,
              production: assessment?.productionHours ?? null,
            }
          : null
        const adjustmentReason =
          finalized && assessment?.estimationAdjustmentReason
            ? assessment.estimationAdjustmentReason
            : null
        const historicalTotal = baseline?.averageTotal ?? indicative?.averageTotal ?? null
        const difference =
          architectTotal != null && historicalTotal != null
            ? Number((architectTotal - historicalTotal).toFixed(1))
            : null

        return {
          flowId: flow.id,
          flowKey: flow.flowKey,
          name: flow.name,
          platform: flow.platform,
          requestType: flow.requestType,
          assessmentStatus: flow.assessmentStatus,
          jiraIssueKey: flow.jiraRecord?.issueKey ?? null,
          indicative,
          estimationVersion: assessment?.estimationVersion ?? 0,
          architectRevisionResponse:
            assessment?.architectRevisionResponse ?? null,
          finalized: finalized
            ? {
                totalHours: architectTotal,
                phaseHours,
                adjustmentReason,
                historicalBaselineTotal: baseline?.averageTotal ?? null,
                submissionIndicativeTotal: indicative?.averageTotal ?? null,
                differenceFromHistorical: difference,
                finalizedAt: assessment?.finalizedAt ?? null,
                estimationVersion: assessment?.estimationVersion ?? null,
                architectRevisionResponse:
                  assessment?.architectRevisionResponse ?? null,
                solutionApproach: assessment?.solutionApproach ?? null,
              }
            : null,
        }
      })

      const [packages, history, decisions] = await Promise.all([
        options.prisma.estimationPackage.findMany({
          where: { requestId: item.id },
          include: {
            snapshots: { orderBy: { createdAt: 'asc' } },
            finalizedBy: { select: { id: true, name: true } },
            approvedBy: { select: { id: true, name: true } },
          },
          orderBy: { version: 'desc' },
        }),
        options.prisma.requestHistoryEvent.findMany({
          where: { requestId: item.id },
          include: {
            actor: { select: { id: true, name: true, role: true } },
          },
          orderBy: { createdAt: 'asc' },
        }),
        options.prisma.estimationDecision.findMany({
          where: { requestId: item.id },
          include: {
            actor: { select: { id: true, name: true, role: true } },
          },
          orderBy: { decidedAt: 'asc' },
        }),
      ])

      const canDecide =
        item.requesterId === request.user!.id &&
        item.status === 'AWAITING_REQUESTER_APPROVAL'

      return {
        request: requestWithDelivery,
        completeness,
        intakeReadiness,
        estimationCategories: ESTIMATION_CATEGORIES,
        flowEstimations,
        estimationPackages: packages,
        estimationDecisions: decisions,
        history,
        approval: {
          canApprove: canDecide,
          canRequestRevision: canDecide,
          canWithdraw:
            item.requesterId === request.user!.id &&
            [
              'SUBMITTED',
              'ASSESSMENT_IN_PROGRESS',
              'PARTIALLY_ESTIMATED',
              'AWAITING_REQUESTER_APPROVAL',
              'REVISION_REQUESTED',
              'REASSESSMENT_IN_PROGRESS',
            ].includes(item.status),
          currentEstimationVersion: item.currentEstimationVersion,
          approvedEstimationVersion: item.approvedEstimationVersion,
          approvedTotalHours: item.approvedTotalHours,
          approvedAt: item.approvedAt,
          latestRevisionReason: item.latestRevisionReason,
          latestRevisionAt: item.latestRevisionAt,
          withdrawnAt: item.withdrawnAt,
          withdrawalReason: item.withdrawalReason,
        },
        readOnly: item.status !== 'DRAFT',
        requestId: request.requestId,
      }
    },
  )

  app.delete(
    '/api/v1/requests/:id',
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const params = z.object({ id: z.string().min(1) }).parse(request.params)
      const existing = await options.prisma.intakeRequest.findUnique({
        where: { id: params.id },
        select: { id: true, status: true, requesterId: true },
      })
      if (
        !existing ||
        !canWriteDraft(request.user!, existing.requesterId)
      ) {
        return reply.status(404).send({
          error: 'not_found',
          message: 'Request not found',
          requestId: request.requestId,
        })
      }
      try {
        const result = await deleteDraftRequest(options.prisma, {
          requestId: params.id,
          requesterId: request.user!.id,
        })
        return { ...result, requestId: request.requestId }
      } catch (error) {
        const err = error as {
          statusCode?: number
          message?: string
          code?: string
        }
        if (err.statusCode) {
          return reply.status(err.statusCode).send({
            error: err.code ?? 'delete_failed',
            message: err.message,
            requestId: request.requestId,
          })
        }
        throw error
      }
    },
  )

  app.post(
    '/api/v1/requests/:id/submit',
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const params = z.object({ id: z.string().min(1) }).parse(request.params)
      const body = z
        .object({
          confirm: z.literal(true),
        })
        .parse(request.body)

      const existing = await options.prisma.intakeRequest.findUnique({
        where: { id: params.id },
      })
      if (!existing || !canSubmitRequest(request.user!, existing)) {
        if (existing && existing.requesterId === request.user!.id) {
          return reply.status(409).send({
            error: 'already_submitted',
            message: 'Request has already been submitted',
            requestId: request.requestId,
          })
        }
        return reply.status(404).send({
          error: 'not_found',
          message: 'Request not found',
          requestId: request.requestId,
        })
      }

      try {
        const result = await submitRequest(options.prisma, {
          requestId: params.id,
          requesterId: request.user!.id,
          confirm: body.confirm,
        })
        return {
          request: result.request,
          serviceNow: result.serviceNow,
          jiraRecords: result.jiraRecords,
          submittedAt: result.submittedAt,
          requestId: request.requestId,
        }
      } catch (error) {
        const serialized = serializeSubmissionError(error)
        return reply.status(serialized.statusCode).send({
          ...serialized.body,
          requestId: request.requestId,
        })
      }
    },
  )

  app.patch(
    '/api/v1/requests/:id',
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const params = z.object({ id: z.string().min(1) }).parse(request.params)
      const body = z
        .object({
          projectValues: z.record(z.string(), z.unknown()).optional(),
        })
        .parse(request.body)

      const existing = await options.prisma.intakeRequest.findUnique({
        where: { id: params.id },
      })
      if (
        !existing ||
        existing.status !== 'DRAFT' ||
        !canWriteDraft(request.user!, existing.requesterId)
      ) {
        return reply.status(404).send({
          error: 'not_found',
          message: 'Request not found',
          requestId: request.requestId,
        })
      }

      if (body.projectValues) {
        const updated = await updateProjectValues(
          options.prisma,
          params.id,
          body.projectValues,
        )
        return { request: updated, requestId: request.requestId }
      }

      const refreshed = await recomputeCompleteness(options.prisma, params.id)
      return { request: refreshed, requestId: request.requestId }
    },
  )

  app.put(
    '/api/v1/requests/:id/values',
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const params = z.object({ id: z.string().min(1) }).parse(request.params)
      const body = z
        .object({
          projectValues: z.record(z.string(), z.unknown()).optional(),
        })
        .parse(request.body)

      const existing = await options.prisma.intakeRequest.findUnique({
        where: { id: params.id },
      })
      if (
        !existing ||
        existing.status !== 'DRAFT' ||
        !canWriteDraft(request.user!, existing.requesterId)
      ) {
        return reply.status(404).send({
          error: 'not_found',
          message: 'Request not found',
          requestId: request.requestId,
        })
      }

      const updated = await updateProjectValues(
        options.prisma,
        params.id,
        body.projectValues ?? {},
      )
      return { request: updated, requestId: request.requestId }
    },
  )

  app.post(
    '/api/v1/requests/:id/flows',
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const params = z.object({ id: z.string().min(1) }).parse(request.params)
      const body = z
        .object({
          name: z.string().min(1).max(200),
          platform: z.enum(['OIC', 'OMFT', 'UNKNOWN']),
          requestType: z.enum(['NEW', 'ENHANCEMENT', 'UNKNOWN']),
          unresolvedIdentity: z
            .array(z.enum(['platform', 'requestType']))
            .optional(),
        })
        .parse(request.body)

      const existing = await options.prisma.intakeRequest.findUnique({
        where: { id: params.id },
      })
      if (
        !existing ||
        existing.status !== 'DRAFT' ||
        !canWriteDraft(request.user!, existing.requesterId)
      ) {
        return reply.status(404).send({
          error: 'not_found',
          message: 'Request not found',
          requestId: request.requestId,
        })
      }

      const updated = await addFlow(options.prisma, params.id, body)
      return { request: updated, requestId: request.requestId }
    },
  )

  app.patch(
    '/api/v1/requests/:id/flows/:flowId',
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const params = z
        .object({ id: z.string().min(1), flowId: z.string().min(1) })
        .parse(request.params)
      const body = z
        .object({
          name: z.string().min(1).max(200).optional(),
          platform: z.enum(['OIC', 'OMFT', 'UNKNOWN']).optional(),
          requestType: z.enum(['NEW', 'ENHANCEMENT', 'UNKNOWN']).optional(),
          values: z.record(z.string(), z.unknown()).optional(),
          confirmDiscardIncompatible: z.boolean().optional(),
        })
        .parse(request.body)

      const existing = await options.prisma.intakeRequest.findUnique({
        where: { id: params.id },
      })
      if (
        !existing ||
        existing.status !== 'DRAFT' ||
        !canWriteDraft(request.user!, existing.requesterId)
      ) {
        return reply.status(404).send({
          error: 'not_found',
          message: 'Request not found',
          requestId: request.requestId,
        })
      }

      try {
        const updated = await updateFlow(
          options.prisma,
          params.id,
          params.flowId,
          body,
        )
        return { request: updated, requestId: request.requestId }
      } catch (error) {
        const err = error as {
          statusCode?: number
          message?: string
          code?: string
          discardedKeys?: string[]
        }
        if (err.statusCode === 409) {
          return reply.status(409).send({
            error: err.code ?? 'conflict',
            message: err.message,
            discardedKeys: err.discardedKeys,
            requestId: request.requestId,
          })
        }
        throw error
      }
    },
  )

  app.delete(
    '/api/v1/requests/:id/flows/:flowId',
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const params = z
        .object({ id: z.string().min(1), flowId: z.string().min(1) })
        .parse(request.params)

      const existing = await options.prisma.intakeRequest.findUnique({
        where: { id: params.id },
      })
      if (
        !existing ||
        existing.status !== 'DRAFT' ||
        !canWriteDraft(request.user!, existing.requesterId)
      ) {
        return reply.status(404).send({
          error: 'not_found',
          message: 'Request not found',
          requestId: request.requestId,
        })
      }

      const updated = await deleteFlow(
        options.prisma,
        params.id,
        params.flowId,
      )
      return { request: updated, requestId: request.requestId }
    },
  )

  app.get(
    '/api/v1/dashboard/summary',
    { preHandler: [app.authenticate] },
    async (request) => {
      const user = request.user!
      const perms = permissionsFor(user)
      const where = requestListWhere(user)

      const requests = await options.prisma.intakeRequest.findMany({
        where,
        include: {
          flows: {
            select: {
              assessmentStatus: true,
              platform: true,
              requestType: true,
              values: true,
              indicativeEstimationSnapshot: true,
              assessment: {
                select: {
                  aiSuggestedTotal: true,
                  status: true,
                  finalizedAt: true,
                },
              },
            },
            orderBy: { sortOrder: 'asc' },
          },
          serviceNowRecord: { select: { snowNumber: true } },
          jiraRecords: {
            select: { issueKey: true, estimatedEffortHours: true },
          },
        },
        orderBy: { updatedAt: 'desc' },
        take: 50,
      })

      function mapRequestCard(item: (typeof requests)[number]) {
        const projectValues = asRecord(item.projectValues)
        const readiness = summarizeIntakeReadiness({
          projectValues,
          flows: item.flows.map((flow) => ({
            platform: flow.platform,
            requestType: flow.requestType,
            values: asRecord(flow.values),
          })),
        })
        const suggestedHours = item.flows.reduce((sum, flow) => {
          const indicative = parseHistoricalSnapshot(
            flow.indicativeEstimationSnapshot,
          )
          const fromAssessment = flow.assessment?.aiSuggestedTotal
          const value = fromAssessment ?? indicative?.averageTotal ?? null
          return sum + (value ?? 0)
        }, 0)
        const hasSuggested = item.flows.some((flow) => {
          const indicative = parseHistoricalSnapshot(
            flow.indicativeEstimationSnapshot,
          )
          return (
            flow.assessment?.aiSuggestedTotal != null ||
            indicative?.averageTotal != null
          )
        })

        return {
          id: item.id,
          publicId: item.publicId,
          status: item.status,
          completenessPercent: item.completenessPercent,
          addressedCount: readiness.addressedCount,
          totalFieldCount: readiness.totalCount,
          intakeReady: readiness.intakeReady,
          totalEstimatedHours: item.totalEstimatedHours,
          approvedTotalHours: item.approvedTotalHours,
          approvedAt: item.approvedAt,
          currentEstimationVersion: item.currentEstimationVersion,
          suggestedEffortHours: hasSuggested ? suggestedHours : null,
          projectName:
            typeof projectValues.projectName === 'string'
              ? projectValues.projectName
              : null,
          projectCode:
            typeof projectValues.projectCode === 'string'
              ? projectValues.projectCode
              : null,
          expectedGoLiveDate:
            typeof projectValues.expectedGoLiveDate === 'string'
              ? projectValues.expectedGoLiveDate
              : null,
          platforms: [...new Set(item.flows.map((f) => f.platform))],
          requestTypes: [...new Set(item.flows.map((f) => f.requestType))],
          serviceNowNumber: item.serviceNowRecord?.snowNumber ?? null,
          jiraIssueKeys: item.jiraRecords.map((j) => j.issueKey),
          updatedAt: item.updatedAt,
          submittedAt: item.submittedAt,
          latestRevisionReason: item.latestRevisionReason,
          latestRevisionAt: item.latestRevisionAt,
        }
      }

      const cards = requests.map(mapRequestCard)
      const drafts = cards.filter((r) => r.status === 'DRAFT')
      const notStartedDrafts = drafts.filter((r) => r.addressedCount === 0)
      const inProgressDrafts = drafts.filter((r) => r.addressedCount > 0)
      const submitted = cards.filter((r) => r.status !== 'DRAFT')
      const needsAssessment = submitted.filter((r) => r.status === 'SUBMITTED')
      const inProgressAssessment = submitted.filter(
        (r) =>
          r.status === 'ASSESSMENT_IN_PROGRESS' ||
          r.status === 'PARTIALLY_ESTIMATED',
      )
      const pendingAssessment = submitted.filter(
        (r) =>
          r.status === 'SUBMITTED' || r.status === 'ASSESSMENT_IN_PROGRESS',
      )
      const partiallyEstimated = submitted.filter(
        (r) => r.status === 'PARTIALLY_ESTIMATED',
      )
      const awaitingRequesterApproval = submitted.filter(
        (r) => r.status === 'AWAITING_REQUESTER_APPROVAL',
      )
      const revisionRequested = submitted.filter(
        (r) =>
          r.status === 'REVISION_REQUESTED' ||
          r.status === 'REASSESSMENT_IN_PROGRESS',
      )
      const readyForDeliveryPlanning = submitted.filter(
        (r) =>
          r.status === 'READY_FOR_DELIVERY_PLANNING' &&
          !isBrowserValidationFixture({ projectCode: r.projectCode }),
      )
      const withdrawn = submitted.filter((r) => r.status === 'WITHDRAWN')

      return {
        summary: {
          draftCount: drafts.length,
          notStartedDraftCount: notStartedDrafts.length,
          inProgressDraftCount: inProgressDrafts.length,
          submittedCount: submitted.length,
          pendingAssessmentCount: pendingAssessment.length,
          needsAssessmentCount: needsAssessment.length,
          inProgressAssessmentCount: inProgressAssessment.length,
          partiallyEstimatedCount: partiallyEstimated.length,
          awaitingRequesterApprovalCount: awaitingRequesterApproval.length,
          revisionRequestedCount: revisionRequested.length,
          readyForDeliveryPlanningCount: readyForDeliveryPlanning.length,
          withdrawnCount: withdrawn.length,
          estimationCompleteCount: awaitingRequesterApproval.length,
          averageCompleteness:
            drafts.length === 0
              ? 0
              : Math.round(
                  drafts.reduce(
                    (sum, item) => sum + item.completenessPercent,
                    0,
                  ) / drafts.length,
                ),
          totalEstimatedHours: submitted.reduce(
            (sum, item) => sum + (item.totalEstimatedHours ?? 0),
            0,
          ),
          recentRequests: cards.slice(0, 12),
          awaitingRequesterInput: inProgressDrafts.slice(0, 8),
          notStartedDrafts: notStartedDrafts.slice(0, 8),
          undergoingAssessment: [
            ...needsAssessment,
            ...inProgressAssessment,
          ].slice(0, 8),
          awaitingYourApproval: awaitingRequesterApproval.slice(0, 8),
          revisionRequested: revisionRequested.slice(0, 8),
          readyForDeliveryPlanning: readyForDeliveryPlanning.slice(0, 8),
          recentlyApproved: readyForDeliveryPlanning.slice(0, 8),
          needsAssessment: needsAssessment.slice(0, 8),
          assessmentsInProgress: [
            ...inProgressAssessment,
            ...revisionRequested,
          ].slice(0, 8),
          // Backward-compatible alias used by existing dashboard UI.
          recentDrafts: drafts.slice(0, 10),
          roleView: perms.canAssessRequests
            ? 'architect'
            : perms.canCreateDraft
              ? 'requester'
              : perms.canPlanDelivery
                ? 'delivery'
                : 'delivery',
        },
        requestId: request.requestId,
      }
    },
  )
}
