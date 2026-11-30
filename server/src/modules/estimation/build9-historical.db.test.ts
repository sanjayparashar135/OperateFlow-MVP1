import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createPrismaClient } from '../../db/prisma.js'
import { hashPassword } from '../auth/password.js'
import { ensurePublishedTemplate } from '../intake/template-service.js'
import {
  calculateHistoricalEstimation,
  retrieveHistoricalEstimates,
} from './historical.js'

const DATABASE_URL =
  process.env.DATABASE_URL ??
  'postgresql://operateflow:operateflow_dev_password@127.0.0.1:5432/operateflow?schema=public'

type FixtureCategory = {
  platform: 'OIC' | 'OMFT'
  requestType: 'NEW' | 'ENHANCEMENT'
  finalizedAt: Date
  hours: {
    discovery: number
    development: number
    sit: number
    uat: number
    production: number
  }
}

/**
 * Historical matching reads the shared demo database. These tests create a
 * controlled fixture set and exclude every non-fixture request so assertions
 * stay independent of evolving demo business records.
 */
describe('Build 9 historical estimation (isolated fixtures)', () => {
  const prisma = createPrismaClient(DATABASE_URL)
  const fixtureRequestIds: string[] = []
  let excludeNonFixtureIds: string[] = []
  let oicNewRequestIds: string[] = []
  let sparseRequestIds: Record<string, string> = {}
  let exclusionTargetRequestId = ''
  let exclusionTargetFlowId = ''

  async function refreshExclusionScope() {
    const foreign = await prisma.intakeRequest.findMany({
      where: { id: { notIn: fixtureRequestIds } },
      select: { id: true },
    })
    excludeNonFixtureIds = foreign.map((row) => row.id)
  }

  async function createFinalizedFixture(
    index: number,
    architectId: string,
    requesterId: string,
    templateId: string,
    templateVersion: number,
    category: FixtureCategory,
  ): Promise<{ requestId: string; flowId: string }> {
    const total =
      category.hours.discovery +
      category.hours.development +
      category.hours.sit +
      category.hours.uat +
      category.hours.production
    const stamp = `${Date.now()}-${index}`

    const request = await prisma.intakeRequest.create({
      data: {
        publicId: `OF-REQ-B9H${stamp}`,
        status: 'AWAITING_REQUESTER_APPROVAL',
        templateId,
        templateVersion,
        requesterId,
        isEvaluation: false,
        submittedAt: category.finalizedAt,
        completenessPercent: 100,
        totalEstimatedHours: total,
        projectValues: {
          projectName: `Build9 Historical Fixture ${index}`,
          projectCode: `PRJ-B9H-${index}`,
          expectedGoLiveDate: '2027-09-01',
          expectedBusinessLogic: 'Isolated historical matching fixture.',
        },
      },
    })
    fixtureRequestIds.push(request.id)

    const snow = await prisma.serviceNowStg.create({
      data: {
        snowNumber: `RITM-B9H${stamp}`,
        requestId: request.id,
        shortDescription: `Build9 historical fixture ${index}`,
        detailedDescription: 'Isolated fixture for historical estimation tests.',
        requesterName: 'Build9 Historical Requester',
        requesterEmail: 'build9.historical@example.com',
        projectName: `Build9 Historical Fixture ${index}`,
        businessPriority: 'Medium',
        status: 'Open',
      },
    })

    const flow = await prisma.intakeFlow.create({
      data: {
        requestId: request.id,
        flowKey: 'INT-001',
        name: `Fixture Flow ${index}`,
        platform: category.platform,
        requestType: category.requestType,
        sortOrder: 0,
        assessmentStatus: 'ESTIMATED',
        values: {
          platform: category.platform,
          flowRequestType: category.requestType,
        },
      },
    })

    const assessment = await prisma.flowAssessment.create({
      data: {
        requestId: request.id,
        flowId: flow.id,
        architectId,
        status: 'FINALIZED',
        estimationVersion: 1,
        solutionApproach: 'Isolated fixture solution approach.',
        assessmentNotes: 'Fixture notes',
        assumptions: 'Fixture assumptions',
        dependencies: 'Fixture dependencies',
        risksConstraints: 'Fixture risks',
        discoveryHours: category.hours.discovery,
        developmentHours: category.hours.development,
        sitHours: category.hours.sit,
        uatHours: category.hours.uat,
        productionHours: category.hours.production,
        totalHours: total,
        finalizedAt: category.finalizedAt,
      },
    })

    await prisma.jiraStg.create({
      data: {
        issueKey: `B9H-${stamp}`,
        requestId: request.id,
        flowId: flow.id,
        serviceNowId: snow.id,
        summary: `Build9 historical fixture ${index}`,
        requirementDescription: 'Isolated fixture requirement.',
        platform: category.platform,
        requestType: category.requestType,
        acceptanceCriteria: 'Fixture acceptance criteria',
        status: 'Estimated',
        estimatedEffortHours: total,
        estimationBreakdown: category.hours,
        assessmentId: assessment.id,
      },
    })

    return { requestId: request.id, flowId: flow.id }
  }

  beforeAll(async () => {
    const template = await ensurePublishedTemplate(prisma)
    const passwordHash = await hashPassword('Build9Hist!pass')
    const suffix = Date.now()
    const requester = await prisma.user.create({
      data: {
        email: `build9.hist.req.${suffix}@example.com`,
        name: 'Build9 Historical Requester',
        role: 'REQUESTER',
        passwordHash,
        isActive: true,
      },
    })
    const architect = await prisma.user.create({
      data: {
        email: `build9.hist.arch.${suffix}@example.com`,
        name: 'Build9 Historical Architect',
        role: 'SOLUTION_ARCHITECT',
        passwordHash,
        isActive: true,
      },
    })

    const baseHours = {
      discovery: 2,
      development: 8,
      sit: 3,
      uat: 2,
      production: 1,
    }

    // Four OIC + NEW fixtures with deterministic finalization order.
    // Matching must return the latest three only.
    const oicNewDates = [
      new Date('2026-01-01T10:00:00.000Z'),
      new Date('2026-01-02T10:00:00.000Z'),
      new Date('2026-01-03T10:00:00.000Z'),
      new Date('2026-01-04T10:00:00.000Z'),
    ]
    oicNewRequestIds = []
    for (let i = 0; i < oicNewDates.length; i += 1) {
      const created = await createFinalizedFixture(
        i + 1,
        architect.id,
        requester.id,
        template.id,
        template.version,
        {
          platform: 'OIC',
          requestType: 'NEW',
          finalizedAt: oicNewDates[i]!,
          hours: {
            ...baseHours,
            development: baseHours.development + i,
          },
        },
      )
      oicNewRequestIds.push(created.requestId)
    }

    // Exactly one fixture per sparse category.
    const sparseCategories: Array<{
      key: string
      platform: 'OIC' | 'OMFT'
      requestType: 'NEW' | 'ENHANCEMENT'
      index: number
    }> = [
      {
        key: 'OIC:ENHANCEMENT',
        platform: 'OIC',
        requestType: 'ENHANCEMENT',
        index: 11,
      },
      {
        key: 'OMFT:NEW',
        platform: 'OMFT',
        requestType: 'NEW',
        index: 12,
      },
      {
        key: 'OMFT:ENHANCEMENT',
        platform: 'OMFT',
        requestType: 'ENHANCEMENT',
        index: 13,
      },
    ]

    sparseRequestIds = {}
    for (const sparse of sparseCategories) {
      const created = await createFinalizedFixture(
        sparse.index,
        architect.id,
        requester.id,
        template.id,
        template.version,
        {
          platform: sparse.platform,
          requestType: sparse.requestType,
          finalizedAt: new Date('2026-02-01T12:00:00.000Z'),
          hours: baseHours,
        },
      )
      sparseRequestIds[sparse.key] = created.requestId
    }

    // Additional OIC + NEW fixture used only for exclusion assertions.
    const exclusion = await createFinalizedFixture(
      20,
      architect.id,
      requester.id,
      template.id,
      template.version,
      {
        platform: 'OIC',
        requestType: 'NEW',
        finalizedAt: new Date('2026-01-05T10:00:00.000Z'),
        hours: baseHours,
      },
    )
    exclusionTargetRequestId = exclusion.requestId
    exclusionTargetFlowId = exclusion.flowId

    await refreshExclusionScope()
  }, 60000)

  afterAll(async () => {
    for (const requestId of [...fixtureRequestIds].reverse()) {
      await prisma.intakeRequest
        .delete({ where: { id: requestId } })
        .catch(() => undefined)
    }
    await prisma.user
      .deleteMany({
        where: {
          email: {
            startsWith: 'build9.hist.',
          },
        },
      })
      .catch(() => undefined)
    await prisma.$disconnect()
  })

  it('matches OIC NEW with latest three finalized timestamps', async () => {
    const scopedExclude = [
      ...excludeNonFixtureIds,
      exclusionTargetRequestId,
    ]

    const eligible = await retrieveHistoricalEstimates(prisma, {
      platform: 'OIC',
      requestType: 'NEW',
      excludeRequestIds: scopedExclude,
      limit: 10,
    })
    // Controlled set contains four OIC + NEW fixtures when the window is raised.
    expect(eligible.length).toBe(4)
    expect(eligible.map((row) => row.requestId)).toEqual([
      oicNewRequestIds[3],
      oicNewRequestIds[2],
      oicNewRequestIds[1],
      oicNewRequestIds[0],
    ])

    // Product matching window remains the latest three.
    const records = await retrieveHistoricalEstimates(prisma, {
      platform: 'OIC',
      requestType: 'NEW',
      excludeRequestIds: scopedExclude,
    })
    expect(records.length).toBe(3)
    expect(records.map((row) => row.requestId)).toEqual([
      oicNewRequestIds[3],
      oicNewRequestIds[2],
      oicNewRequestIds[1],
    ])
    for (let i = 1; i < records.length; i += 1) {
      const prev = records[i - 1]!.finalizedAt!.getTime()
      const curr = records[i]!.finalizedAt!.getTime()
      expect(prev).toBeGreaterThanOrEqual(curr)
    }
    expect(new Set(records.map((r) => r.platform))).toEqual(new Set(['OIC']))
    expect(new Set(records.map((r) => r.requestType))).toEqual(new Set(['NEW']))
    expect(records.some((row) => row.requestId === oicNewRequestIds[0])).toBe(
      false,
    )
  })

  it('matches sparse categories without cross-category fallback', async () => {
    for (const cat of [
      { platform: 'OIC' as const, requestType: 'ENHANCEMENT' as const },
      { platform: 'OMFT' as const, requestType: 'NEW' as const },
      { platform: 'OMFT' as const, requestType: 'ENHANCEMENT' as const },
    ]) {
      const result = await calculateHistoricalEstimation(prisma, {
        ...cat,
        excludeRequestIds: excludeNonFixtureIds,
      })
      expect(result.classificationResolved).toBe(true)
      expect(result.available).toBe(true)
      expect(result.records.length).toBe(1)
      expect(result.records[0]!.platform).toBe(cat.platform)
      expect(result.records[0]!.requestType).toBe(cat.requestType)
      expect(result.records[0]!.requestId).toBe(
        sparseRequestIds[`${cat.platform}:${cat.requestType}`],
      )
    }
  })

  it('returns unavailable for UNKNOWN classification', async () => {
    const result = await calculateHistoricalEstimation(prisma, {
      platform: 'UNKNOWN',
      requestType: 'NEW',
      excludeRequestIds: excludeNonFixtureIds,
    })
    expect(result.available).toBe(false)
    expect(result.classificationResolved).toBe(false)
    expect(result.snapshot).toBeNull()
    expect(result.records).toEqual([])
  })

  it('excludes the current request flows from matching', async () => {
    const included = await retrieveHistoricalEstimates(prisma, {
      platform: 'OIC',
      requestType: 'NEW',
      excludeRequestIds: excludeNonFixtureIds,
      limit: 10,
    })
    expect(
      included.some((row) => row.requestId === exclusionTargetRequestId),
    ).toBe(true)

    const without = await retrieveHistoricalEstimates(prisma, {
      platform: 'OIC',
      requestType: 'NEW',
      excludeRequestIds: [
        ...excludeNonFixtureIds,
        exclusionTargetRequestId,
      ],
      excludeFlowIds: [exclusionTargetFlowId],
      limit: 10,
    })

    expect(
      without.every((row) => row.requestId !== exclusionTargetRequestId),
    ).toBe(true)
    expect(without.every((row) => row.flowId !== exclusionTargetFlowId)).toBe(
      true,
    )
    expect(without.length).toBe(4)
    expect(without.map((row) => row.requestId)).toEqual([
      oicNewRequestIds[3],
      oicNewRequestIds[2],
      oicNewRequestIds[1],
      oicNewRequestIds[0],
    ])
  })
})
