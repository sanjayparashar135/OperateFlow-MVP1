/**
 * Bounded live OpenAI smoke test for Build 3.
 * Requires OPENAI_API_KEY. Makes a single small Responses API call.
 */
import OpenAI from 'openai'
import { zodTextFormat } from 'openai/helpers/zod'
import { z } from 'zod'
import { loadEnv, isOpenAiConfigured } from '../src/config/env.js'

const Smoke = z.object({
  ok: z.boolean(),
  note: z.string(),
})

async function run() {
  const env = loadEnv()
  if (!isOpenAiConfigured(env)) {
    console.error('OPENAI_API_KEY is not set — live AI smoke pending.')
    process.exitCode = 2
    return
  }

  const client = new OpenAI({
    apiKey: env.OPENAI_API_KEY,
    timeout: env.OPENAI_TIMEOUT_MS,
    maxRetries: 0,
  })

  const response = await client.responses.parse({
    model: env.OPENAI_CLASSIFIER_MODEL,
    instructions: 'Return a tiny structured acknowledgement only.',
    input: 'Ping OperateFlow AI smoke test.',
    text: { format: zodTextFormat(Smoke, 'smoke') },
    max_output_tokens: 64,
  })

  console.log('Smoke OK')
  console.log('model:', env.OPENAI_CLASSIFIER_MODEL)
  console.log('parsed:', response.output_parsed)
  console.log('usage:', response.usage)
}

void run().catch((error) => {
  console.error('Smoke failed:', error instanceof Error ? error.message : error)
  process.exitCode = 1
})
