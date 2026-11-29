import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createPrismaClient } from '../../db/prisma.js'
import {
  countMandatoryTemplateFields,
  getTemplateFieldDefinitions,
  TEMPLATE_KEY,
} from './template-fields.js'
import { ensurePublishedTemplate } from './template-service.js'

const DATABASE_URL =
  process.env.DATABASE_URL ??
  'postgresql://operateflow:operateflow_dev_password@127.0.0.1:5432/operateflow?schema=public'

describe('simplified intake template publishing (Build 8)', () => {
  const prisma = createPrismaClient(DATABASE_URL)
  let previousLatestVersion = 0

  beforeAll(async () => {
    const before = await prisma.intakeTemplate.findFirst({
      where: { key: TEMPLATE_KEY, isPublished: true },
      orderBy: { version: 'desc' },
    })
    previousLatestVersion = before?.version ?? 0
    await ensurePublishedTemplate(prisma)
  })

  afterAll(async () => {
    await prisma.$disconnect()
  })

  it('publishes all-optional five-area template without mandatory business fields', async () => {
    const counts = countMandatoryTemplateFields(getTemplateFieldDefinitions())
    expect(counts.totalRequired).toBe(0)
    expect(counts.mandatory).toBe(0)

    const defs = getTemplateFieldDefinitions()
    const keys = defs.map((field) => field.fieldKey)
    expect(keys).toEqual(
      expect.arrayContaining([
        'projectName',
        'projectCode',
        'expectedGoLiveDate',
        'expectedBusinessLogic',
        'platform',
        'flowRequestType',
      ]),
    )
    expect(keys).not.toContain('functionalContact')
    expect(keys).not.toContain('acceptanceCriteria')
    expect(keys).not.toContain('priority')

    const latest = await prisma.intakeTemplate.findFirstOrThrow({
      where: { key: TEMPLATE_KEY, isPublished: true },
      orderBy: { version: 'desc' },
      include: { fields: true },
    })

    expect(latest.version).toBeGreaterThanOrEqual(previousLatestVersion)
    expect(latest.name).toContain('Simplified')

    const businessLogic = latest.fields.find(
      (field) => field.fieldKey === 'expectedBusinessLogic',
    )
    expect(businessLogic?.requiredMode).toBe('OPTIONAL')

    const platform = latest.fields.find((field) => field.fieldKey === 'platform')
    expect(platform?.allowedValues).toEqual(
      expect.arrayContaining(['OIC', 'OMFT', 'UNKNOWN']),
    )
  })
})
