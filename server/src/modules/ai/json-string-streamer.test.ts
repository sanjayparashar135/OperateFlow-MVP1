import { describe, expect, it } from 'vitest'
import { JsonStringFieldStreamer } from './json-string-streamer.js'

describe('JsonStringFieldStreamer', () => {
  it('streams only assistantMessage characters from structured JSON chunks', () => {
    const streamer = new JsonStringFieldStreamer('assistantMessage')
    const chunks = [
      '{"assistantMessage":"Hello',
      ' there","projectUpdates":[]}',
    ]
    const visible = chunks.map((chunk) => streamer.push(chunk)).join('')
    expect(visible).toBe('Hello there')
  })

  it('decodes escaped newlines without exposing JSON structure', () => {
    const streamer = new JsonStringFieldStreamer('assistantMessage')
    const visible = streamer.push(
      '{"assistantMessage":"Line 1\\nLine 2","ambiguities":[]}',
    )
    expect(visible).toBe('Line 1\nLine 2')
    expect(visible.includes('{')).toBe(false)
  })
})
