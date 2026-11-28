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

describe('simplified intake template publishing', () => {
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

  it('reports reduced mandatory field count and preserves prior versions', async () => {
    const counts = countMandatoryTemplateFields(getTemplateFieldDefinitions())
    // Refinement target: fewer required fields than the original 32.
    expect(counts.totalRequired).toBeLessThan(32)
    expect(counts.totalRequired).toBe(25)

    const latest = await prisma.intakeTemplate.findFirstOrThrow({
      where: { key: TEMPLATE_KEY, isPublished: true },
      orderBy: { version: 'desc' },
      include: { fields: true },
    })

    expect(latest.version).toBeGreaterThanOrEqual(previousLatestVersion)
    if (previousLatestVersion > 0 && latest.version > previousLatestVersion) {
      const prior = await prisma.intakeTemplate.findFirst({
        where: {
          key: TEMPLATE_KEY,
          isPublished: true,
          version: previousLatestVersion,
        },
      })
      expect(prior).not.toBeNull()
    }

    const businessOwner = latest.fields.find(
      (field) => field.fieldKey === 'businessOwner',
    )
    const functionalContact = latest.fields.find(
      (field) => field.fieldKey === 'functionalContact',
    )
    const serviceType = latest.fields.find(
      (field) =>
        field.fieldKey === 'serviceType' &&
        field.platform === 'OIC' &&
        field.requestType === 'NEW',
    )
    expect(businessOwner?.requiredMode).toBe('OPTIONAL')
    expect(functionalContact?.requiredMode).toBe('MANDATORY')
    expect(serviceType?.requiredMode).toBe('OPTIONAL')
  })
})
