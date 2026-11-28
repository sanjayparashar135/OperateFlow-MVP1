import { z } from 'zod'

const reasoningEffortSchema = z.enum(['none', 'low', 'medium', 'high'])

const envSchema = z
  .object({
    NODE_ENV: z
      .enum(['development', 'test', 'production'])
      .default('development'),
    HOST: z.string().default('127.0.0.1'),
    PORT: z.coerce.number().int().positive().default(3001),
    DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
    LOG_LEVEL: z
      .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
      .default('info'),
    CORS_ORIGIN: z
      .string()
      .default('http://127.0.0.1:5173,http://localhost:5173'),
    SESSION_SECRET: z
      .string()
      .min(32, 'SESSION_SECRET must be at least 32 characters'),
    SESSION_TTL_HOURS: z.coerce.number().int().positive().default(12),
    COOKIE_SECURE: z
      .enum(['true', 'false'])
      .default('false')
      .transform((value) => value === 'true'),
    AUTH_MODE: z.enum(['local', 'demo']).default('local'),
    OPENAI_API_KEY: z.string().optional().default(''),
    OPENAI_PRIMARY_MODEL: z.string().default('gpt-6.2-sol'),
    OPENAI_CLASSIFIER_MODEL: z.string().default('gpt-6-luna'),
    OPENAI_REASONING_EFFORT: reasoningEffortSchema.default('low'),
    OPENAI_CLASSIFIER_REASONING_EFFORT: reasoningEffortSchema.default('none'),
    OPENAI_MAX_OUTPUT_TOKENS: z.coerce.number().int().positive().default(1800),
    OPENAI_TIMEOUT_MS: z.coerce.number().int().positive().default(60000),
    OPENAI_MAX_RETRIES: z.coerce.number().int().min(0).max(5).default(2),
    OPENAI_USD_TO_CAD: z.coerce.number().positive().default(1.39),
  })
  .superRefine((data, ctx) => {
    if (data.NODE_ENV === 'production' && data.AUTH_MODE === 'demo') {
      ctx.addIssue({
        code: 'custom',
        path: ['AUTH_MODE'],
        message:
          'AUTH_MODE=demo is not allowed when NODE_ENV=production',
      })
    }
  })

export type Env = z.infer<typeof envSchema>
export type ReasoningEffort = z.infer<typeof reasoningEffortSchema>

export function loadEnv(
  source: NodeJS.ProcessEnv = process.env,
): Env {
  const parsed = envSchema.safeParse(source)
  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
      .join('; ')
    throw new Error(`Invalid environment configuration: ${details}`)
  }
  return parsed.data
}

export function parseCorsOrigins(raw: string): string[] {
  return raw
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean)
}

export function isOpenAiConfigured(env: Env): boolean {
  return Boolean(env.OPENAI_API_KEY && env.OPENAI_API_KEY.trim().length > 0)
}

/**
 * Models that reject reasoning.effort=none (Responses API).
 * Adjusts only the effort value — never silently switches models.
 */
export function resolveReasoningEffort(
  model: string,
  configured: ReasoningEffort,
): ReasoningEffort {
  const rejectsNone =
    /^gpt-6\.2-sol/i.test(model) ||
    /^gpt-6\.2-astra/i.test(model) ||
    /^gpt-6-astra/i.test(model) ||
    /^gpt-6\.1-sol/i.test(model) ||
    /^gpt-6-sol/i.test(model)

  if (rejectsNone && configured === 'none') {
    return 'low'
  }
  return configured
}
