import type { PrismaClient } from '../../db/prisma.js'
import {
  getTemplateFieldDefinitions,
  templateDefinitionFingerprint,
  TEMPLATE_KEY,
  TEMPLATE_NAME,
  type TemplateFieldDef,
} from './template-fields.js'

function fieldCreateData(field: TemplateFieldDef) {
  return {
    fieldKey: field.fieldKey,
    scope: field.scope,
    platform: field.platform ?? null,
    requestType: field.requestType ?? null,
    groupKey: field.groupKey,
    label: field.label,
    description: field.description ?? '',
    dataType: field.dataType,
    allowedValues: field.allowedValues ?? undefined,
    requiredMode: field.requiredMode,
    condition: field.condition ?? undefined,
    displayOrder: field.displayOrder,
    aiGuidance: field.aiGuidance ?? '',
    exampleText: field.exampleText ?? '',
    systemManaged: field.systemManaged ?? false,
    structurallyEssential: field.structurallyEssential ?? false,
  }
}

function publishedFingerprint(
  fields: Array<{
    fieldKey: string
    scope: string
    platform: string | null
    requestType: string | null
    requiredMode: string
    label: string
    dataType?: string
    allowedValues?: unknown
    aiGuidance?: string
    systemManaged?: boolean
  }>,
): string {
  return fields
    .map(
      (field) =>
        [
          field.fieldKey,
          field.scope,
          field.platform ?? '',
          field.requestType ?? '',
          field.requiredMode,
          field.label,
          field.dataType ?? '',
          Array.isArray(field.allowedValues)
            ? (field.allowedValues as string[]).join(',')
            : '',
          field.aiGuidance ?? '',
          field.systemManaged ? '1' : '0',
        ].join(':'),
    )
    .sort()
    .join('|')
}

async function createPublishedTemplate(
  prisma: PrismaClient,
  version: number,
  defs: TemplateFieldDef[] = getTemplateFieldDefinitions(),
) {
  return prisma.intakeTemplate.create({
    data: {
      key: TEMPLATE_KEY,
      name: TEMPLATE_NAME,
      version,
      isPublished: true,
      publishedAt: new Date(),
      fields: {
        create: defs.map((field) => fieldCreateData(field)),
      },
    },
    include: { fields: { orderBy: { displayOrder: 'asc' } } },
  })
}

/**
 * Ensures a published template exists and that the latest published version
 * matches the current code definitions. Previously published versions remain
 * immutable; existing drafts keep their original templateId/version.
 */
export async function ensurePublishedTemplate(prisma: PrismaClient) {
  // Restore historically published versions that were incorrectly unmarked.
  await prisma.intakeTemplate.updateMany({
    where: {
      key: TEMPLATE_KEY,
      isPublished: false,
      publishedAt: { not: null },
    },
    data: { isPublished: true },
  })

  const existing = await prisma.intakeTemplate.findFirst({
    where: { key: TEMPLATE_KEY, isPublished: true },
    orderBy: { version: 'desc' },
    include: { fields: true },
  })
  if (!existing) {
    return createPublishedTemplate(prisma, 1)
  }

  const currentFp = templateDefinitionFingerprint()
  const existingFp = publishedFingerprint(existing.fields)
  if (currentFp === existingFp) {
    return prisma.intakeTemplate.findFirstOrThrow({
      where: { id: existing.id },
      include: { fields: { orderBy: { displayOrder: 'asc' } } },
    })
  }

  // Prefer an unpublished draft that already matches current defs.
  const draft = await prisma.intakeTemplate.findFirst({
    where: {
      key: TEMPLATE_KEY,
      isPublished: false,
      version: { gt: existing.version },
    },
    orderBy: { version: 'desc' },
    include: { fields: true },
  })
  if (draft && publishedFingerprint(draft.fields) === currentFp) {
    return prisma.intakeTemplate.update({
      where: { id: draft.id },
      data: { isPublished: true, publishedAt: new Date() },
      include: { fields: { orderBy: { displayOrder: 'asc' } } },
    })
  }

  const nextVersion = Math.max(
    existing.version + 1,
    draft?.version ? draft.version + 1 : existing.version + 1,
  )
  return createPublishedTemplate(prisma, nextVersion)
}

export async function getLatestPublishedTemplate(prisma: PrismaClient) {
  await ensurePublishedTemplate(prisma)
  const template = await prisma.intakeTemplate.findFirst({
    where: { key: TEMPLATE_KEY, isPublished: true },
    orderBy: { version: 'desc' },
    include: { fields: { orderBy: { displayOrder: 'asc' } } },
  })
  if (!template) {
    return ensurePublishedTemplate(prisma)
  }
  return template
}

export async function getTemplateByVersion(
  prisma: PrismaClient,
  version: number,
) {
  return prisma.intakeTemplate.findUnique({
    where: { key_version: { key: TEMPLATE_KEY, version } },
    include: { fields: { orderBy: { displayOrder: 'asc' } } },
  })
}

export async function getOrCreateDraftTemplate(prisma: PrismaClient) {
  const published = await getLatestPublishedTemplate(prisma)
  const draft = await prisma.intakeTemplate.findFirst({
    where: {
      key: TEMPLATE_KEY,
      isPublished: false,
      version: { gt: published.version },
    },
    orderBy: { version: 'desc' },
    include: { fields: { orderBy: { displayOrder: 'asc' } } },
  })
  if (draft) return draft

  return prisma.intakeTemplate.create({
    data: {
      key: TEMPLATE_KEY,
      name: published.name,
      version: published.version + 1,
      isPublished: false,
      fields: {
        create: published.fields.map((field) => ({
          fieldKey: field.fieldKey,
          scope: field.scope,
          platform: field.platform,
          requestType: field.requestType,
          groupKey: field.groupKey,
          label: field.label,
          description: field.description,
          dataType: field.dataType,
          allowedValues: field.allowedValues ?? undefined,
          requiredMode: field.requiredMode,
          condition: field.condition ?? undefined,
          displayOrder: field.displayOrder,
          aiGuidance: field.aiGuidance,
          exampleText: field.exampleText,
          systemManaged: field.systemManaged,
          structurallyEssential: field.structurallyEssential,
          validationRules: field.validationRules ?? undefined,
        })),
      },
    },
    include: { fields: { orderBy: { displayOrder: 'asc' } } },
  })
}

export async function publishDraftTemplate(prisma: PrismaClient) {
  return prisma.$transaction(async (tx) => {
    const latestPublished = await tx.intakeTemplate.findFirst({
      where: { key: TEMPLATE_KEY, isPublished: true },
      orderBy: { version: 'desc' },
      select: { version: true },
    })
    const draft = await tx.intakeTemplate.findFirst({
      where: {
        key: TEMPLATE_KEY,
        isPublished: false,
        ...(latestPublished
          ? { version: { gt: latestPublished.version } }
          : {}),
      },
      orderBy: { version: 'desc' },
      include: { fields: true },
    })
    if (!draft) {
      throw Object.assign(new Error('No unpublished template version to publish'), {
        statusCode: 400,
      })
    }

    // Previously published versions remain published and immutable.
    return tx.intakeTemplate.update({
      where: { id: draft.id },
      data: { isPublished: true, publishedAt: new Date() },
      include: { fields: { orderBy: { displayOrder: 'asc' } } },
    })
  })
}
