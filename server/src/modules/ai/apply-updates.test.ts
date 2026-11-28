import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createPrismaClient } from '../../db/prisma.js'
import { hashPassword } from '../auth/password.js'
import {
  createDraftRequest,
  updateProjectValues,
} from '../intake/request-service.js'
import { ensurePublishedTemplate } from '../intake/template-service.js'
import { applyIntakeTurnUpdates } from './apply-updates.js'
import type { ExtractionResult, PendingFlowDiscovery } from './schemas.js'

const DATABASE_URL =
  process.env.DATABASE_URL ??
  'postgresql://operateflow:operateflow_dev_password@127.0.0.1:5432/operateflow?schema=public'

function extraction(
  partial: Partial<ExtractionResult>,
): ExtractionResult {
  return {
    projectUpdates: [],
    flowOperations: [],
    pendingFlowDiscoveries: [],
    ambiguities: [],
    ...partial,
  }
}

describe('AI apply-updates refinement', () => {
  const prisma = createPrismaClient(DATABASE_URL)
  const suffix = `aiapply${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
  let requesterId = ''
  const requestIds: string[] = []

  beforeAll(async () => {
    await ensurePublishedTemplate(prisma)
    const user = await prisma.user.create({
      data: {
        email: `ai-apply-${suffix}@example.com`,
        name: 'AI Apply Tester',
        role: 'REQUESTER',
        passwordHash: await hashPassword('TestPassword1!'),
      },
    })
    requesterId = user.id
  })

  afterAll(async () => {
    if (requestIds.length > 0) {
      await prisma.intakeRequest.deleteMany({
        where: { id: { in: requestIds } },
      })
    }
    if (requesterId) {
      await prisma.session.deleteMany({ where: { userId: requesterId } })
      await prisma.user.deleteMany({ where: { id: requesterId } })
    }
    await prisma.$disconnect()
  })

  async function newDraft() {
    const draft = await createDraftRequest(prisma, {
      id: requesterId,
      name: 'AI Apply Tester',
    })
    requestIds.push(draft.id)
    return draft
  }

  it('A/D: persists project name and business value from partial extraction', async () => {
    const draft = await newDraft()
    const result = await applyIntakeTurnUpdates(
      prisma,
      draft.id,
      draft.contentRevision,
      extraction({
        projectUpdates: [
          {
            fieldKey: 'projectName',
            value: 'Asset Management Modernization',
            confidence: 'high',
            explicitCorrection: false,
          },
          {
            fieldKey: 'valueStatement',
            value:
              'Automate asset synchronization to improve financial asset record accuracy and eliminate manual processing.',
            confidence: 'high',
            explicitCorrection: false,
          },
        ],
      }),
    )

    expect(result.errors).toEqual([])
    expect(result.appliedProjectKeys).toEqual(
      expect.arrayContaining(['projectName', 'valueStatement']),
    )

    const refreshed = await prisma.intakeRequest.findUniqueOrThrow({
      where: { id: draft.id },
    })
    const values = refreshed.projectValues as Record<string, unknown>
    expect(values.projectName).toBe('Asset Management Modernization')
    expect(String(values.valueStatement)).toContain('asset synchronization')
  })

  it('B: keeps source/target as pending without creating an invalid flow', async () => {
    const draft = await newDraft()
    const pending: PendingFlowDiscovery = {
      provisionalKey: 'asset-sync',
      name: 'Asset sync',
      sourceSystem: 'Maximo',
      targetSystem: 'Oracle ERP',
      businessProblem: 'Manual synchronization causes discrepancies.',
      notes: null,
      platform: null,
      requestType: null,
      otherFacts: [],
    }

    const result = await applyIntakeTurnUpdates(
      prisma,
      draft.id,
      draft.contentRevision,
      extraction({ pendingFlowDiscoveries: [pending] }),
    )

    expect(result.errors).toEqual([])
    expect(result.appliedFlowKeys).toEqual([])
    expect(result.pendingFlowDiscoveries).toHaveLength(1)
    expect(result.pendingFlowDiscoveries[0]?.sourceSystem).toBe('Maximo')

    const flows = await prisma.intakeFlow.findMany({
      where: { requestId: draft.id },
    })
    expect(flows).toHaveLength(0)
  })

  it('materializes pending facts once platform and request type are known', async () => {
    const draft = await newDraft()
    const result = await applyIntakeTurnUpdates(
      prisma,
      draft.id,
      draft.contentRevision,
      extraction({
        pendingFlowDiscoveries: [
          {
            provisionalKey: 'asset-sync',
            name: 'Asset Sync',
            sourceSystem: 'Maximo',
            targetSystem: 'Oracle ERP',
            businessProblem: 'Manual synchronization causes discrepancies.',
            notes: null,
            platform: 'OIC',
            requestType: 'NEW',
            otherFacts: [],
          },
        ],
      }),
    )

    expect(result.errors).toEqual([])
    expect(result.appliedFlowKeys.length).toBeGreaterThan(0)
    expect(result.pendingFlowDiscoveries).toHaveLength(0)

    const flow = await prisma.intakeFlow.findFirstOrThrow({
      where: { requestId: draft.id },
    })
    const values = flow.values as Record<string, unknown>
    expect(values.providerSystems).toBe('Maximo')
    expect(values.consumerSystems).toBe('Oracle ERP')
    expect(String(values.businessProcessContext)).toContain('discrepancies')
  })

  it('G: user corrections update the appropriate fields', async () => {
    const draft = await newDraft()
    await updateProjectValues(prisma, draft.id, {
      projectName: 'Old Name',
    })
    const current = await prisma.intakeRequest.findUniqueOrThrow({
      where: { id: draft.id },
    })

    const result = await applyIntakeTurnUpdates(
      prisma,
      draft.id,
      current.contentRevision,
      extraction({
        projectUpdates: [
          {
            fieldKey: 'projectName',
            value: 'Asset Management Modernization',
            confidence: 'high',
            explicitCorrection: true,
          },
        ],
      }),
    )

    expect(result.appliedProjectKeys).toContain('projectName')
    const refreshed = await prisma.intakeRequest.findUniqueOrThrow({
      where: { id: draft.id },
    })
    expect((refreshed.projectValues as Record<string, unknown>).projectName).toBe(
      'Asset Management Modernization',
    )
  })

  it('H: ambiguous information does not overwrite confirmed values', async () => {
    const draft = await newDraft()
    await updateProjectValues(prisma, draft.id, {
      projectName: 'Asset Management Modernization',
    })
    const current = await prisma.intakeRequest.findUniqueOrThrow({
      where: { id: draft.id },
    })

    const result = await applyIntakeTurnUpdates(
      prisma,
      draft.id,
      current.contentRevision,
      extraction({
        projectUpdates: [
          {
            fieldKey: 'projectName',
            value: 'Something Vague',
            confidence: 'low',
            explicitCorrection: false,
          },
        ],
      }),
    )

    expect(result.appliedProjectKeys).not.toContain('projectName')
    const refreshed = await prisma.intakeRequest.findUniqueOrThrow({
      where: { id: draft.id },
    })
    expect((refreshed.projectValues as Record<string, unknown>).projectName).toBe(
      'Asset Management Modernization',
    )
  })

  it('J: extraction/apply failures preserve previously saved data', async () => {
    const draft = await newDraft()
    await updateProjectValues(prisma, draft.id, {
      projectName: 'Asset Management Modernization',
      valueStatement: 'Keep this value',
    })
    const current = await prisma.intakeRequest.findUniqueOrThrow({
      where: { id: draft.id },
    })

    const result = await applyIntakeTurnUpdates(
      prisma,
      draft.id,
      current.contentRevision,
      extraction({
        projectUpdates: [
          {
            fieldKey: 'notARealField',
            value: 'nope',
            confidence: 'high',
            explicitCorrection: false,
          },
        ],
      }),
    )

    expect(result.errors.length).toBeGreaterThan(0)
    const refreshed = await prisma.intakeRequest.findUniqueOrThrow({
      where: { id: draft.id },
    })
    const values = refreshed.projectValues as Record<string, unknown>
    expect(values.projectName).toBe('Asset Management Modernization')
    expect(values.valueStatement).toBe('Keep this value')
  })

  it('I: multiple integration flows remain distinguishable', async () => {
    const draft = await newDraft()
    const result = await applyIntakeTurnUpdates(
      prisma,
      draft.id,
      draft.contentRevision,
      extraction({
        flowOperations: [
          {
            operation: 'add_flow',
            flowKey: null,
            name: 'HR Sync',
            platform: 'OIC',
            requestType: 'NEW',
            fieldUpdates: [
              {
                fieldKey: 'providerSystems',
                value: 'Workday',
                confidence: 'high',
                explicitCorrection: false,
              },
            ],
          },
          {
            operation: 'add_flow',
            flowKey: null,
            name: 'Asset Sync',
            platform: 'OIC',
            requestType: 'NEW',
            fieldUpdates: [
              {
                fieldKey: 'providerSystems',
                value: 'Maximo',
                confidence: 'high',
                explicitCorrection: false,
              },
            ],
          },
        ],
      }),
    )

    expect(result.errors).toEqual([])
    const flows = await prisma.intakeFlow.findMany({
      where: { requestId: draft.id },
      orderBy: { sortOrder: 'asc' },
    })
    expect(flows).toHaveLength(2)
    expect(flows.map((flow) => flow.name).sort()).toEqual([
      'Asset Sync',
      'HR Sync',
    ])
    expect(
      (flows.find((flow) => flow.name === 'HR Sync')?.values as Record<string, unknown>)
        .providerSystems,
    ).toBe('Workday')
    expect(
      (flows.find((flow) => flow.name === 'Asset Sync')?.values as Record<
        string,
        unknown
      >).providerSystems,
    ).toBe('Maximo')
  })
})
