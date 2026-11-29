import type { Prisma } from '../../generated/prisma/client.js'
import type { PrismaClient } from '../../db/prisma.js'
import { recordAdminAudit } from './audit.js'

export type DebugCaptureMode = 'disabled' | 'enabled'

export interface DebugCaptureSettings {
  mode: DebugCaptureMode
  retentionDays: number
}

const DEFAULT_DEBUG_CAPTURE: DebugCaptureSettings = {
  mode: 'disabled',
  retentionDays: 14,
}

export async function getDebugCaptureSettings(
  prisma: PrismaClient,
): Promise<DebugCaptureSettings> {
  const row = await prisma.aiSystemSetting.findUnique({
    where: { key: 'debug_capture' },
  })
  if (!row || typeof row.value !== 'object' || row.value === null) {
    return { ...DEFAULT_DEBUG_CAPTURE }
  }
  const value = row.value as Record<string, unknown>
  const mode = value.mode === 'enabled' ? 'enabled' : 'disabled'
  const retentionDays =
    typeof value.retentionDays === 'number' &&
    Number.isFinite(value.retentionDays) &&
    value.retentionDays > 0
      ? Math.min(365, Math.floor(value.retentionDays))
      : DEFAULT_DEBUG_CAPTURE.retentionDays
  return { mode, retentionDays }
}

export async function setDebugCaptureSettings(
  prisma: PrismaClient,
  input: {
    actorId: string
    mode: DebugCaptureMode
    retentionDays: number
  },
): Promise<DebugCaptureSettings> {
  const next: DebugCaptureSettings = {
    mode: input.mode,
    retentionDays: Math.min(365, Math.max(1, Math.floor(input.retentionDays))),
  }
  await prisma.aiSystemSetting.upsert({
    where: { key: 'debug_capture' },
    create: {
      key: 'debug_capture',
      value: next as unknown as Prisma.InputJsonValue,
      updatedById: input.actorId,
    },
    update: {
      value: next as unknown as Prisma.InputJsonValue,
      updatedById: input.actorId,
    },
  })
  await recordAdminAudit(prisma, {
    actorId: input.actorId,
    action: 'debug_capture.settings_updated',
    targetType: 'AiSystemSetting',
    targetId: 'debug_capture',
    details: next as unknown as Prisma.InputJsonValue,
  })
  return next
}

export async function cleanupExpiredDebugCaptures(
  prisma: PrismaClient,
): Promise<number> {
  const result = await prisma.aiDebugCapture.deleteMany({
    where: {
      expiresAt: { lte: new Date() },
    },
  })
  return result.count
}
