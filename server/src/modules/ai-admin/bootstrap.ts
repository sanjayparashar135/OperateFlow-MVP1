import type { Env } from '../../config/env.js'
import { loadEnv } from '../../config/env.js'
import type { PrismaClient } from '../../db/prisma.js'
import { ensurePublishedConfigs } from './model-config-registry.js'
import { ensurePublishedPrompts } from './prompt-registry.js'

export async function ensurePublishedPromptAndConfigRegistry(
  prisma: PrismaClient,
  env?: Env,
): Promise<{ prompts: number; configs: number }> {
  const resolvedEnv = env ?? loadEnv()
  const prompts = await ensurePublishedPrompts(prisma)
  const configs = await ensurePublishedConfigs(prisma, resolvedEnv)
  return { prompts, configs }
}
