/**
 * Extracts live character deltas for a JSON string field while structured
 * Responses API output streams in. Structural JSON is never yielded.
 */
export class JsonStringFieldStreamer {
  private buffer = ''
  private emitted = 0
  private readonly keyPattern: RegExp
  private keyEnd = -1
  private valueStart = -1
  private done = false

  constructor(fieldName: string) {
    this.keyPattern = new RegExp(`"${escapeRegExp(fieldName)}"\\s*:\\s*"`)
  }

  push(chunk: string): string {
    if (this.done || !chunk) return ''
    this.buffer += chunk

    if (this.valueStart < 0) {
      const match = this.keyPattern.exec(this.buffer)
      if (!match || match.index == null) return ''
      this.keyEnd = match.index + match[0].length
      this.valueStart = this.keyEnd
      this.emitted = 0
    }

    const { decoded, complete, consumed } = decodeJsonStringPrefix(
      this.buffer.slice(this.valueStart),
    )
    const delta = decoded.slice(this.emitted)
    this.emitted = decoded.length
    if (complete) {
      this.done = true
      // Retain consumed marker so late chunks are ignored.
      void consumed
    }
    return delta
  }
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function decodeJsonStringPrefix(raw: string): {
  decoded: string
  complete: boolean
  consumed: number
} {
  let decoded = ''
  let i = 0
  while (i < raw.length) {
    const ch = raw[i]!
    if (ch === '"') {
      return { decoded, complete: true, consumed: i + 1 }
    }
    if (ch === '\\') {
      if (i + 1 >= raw.length) {
        return { decoded, complete: false, consumed: i }
      }
      const next = raw[i + 1]!
      const map: Record<string, string> = {
        '"': '"',
        '\\': '\\',
        '/': '/',
        b: '\b',
        f: '\f',
        n: '\n',
        r: '\r',
        t: '\t',
      }
      if (next === 'u') {
        if (i + 5 >= raw.length) {
          return { decoded, complete: false, consumed: i }
        }
        const hex = raw.slice(i + 2, i + 6)
        if (!/^[0-9a-fA-F]{4}$/.test(hex)) {
          decoded += next
          i += 2
          continue
        }
        decoded += String.fromCharCode(Number.parseInt(hex, 16))
        i += 6
        continue
      }
      decoded += map[next] ?? next
      i += 2
      continue
    }
    decoded += ch
    i += 1
  }
  return { decoded, complete: false, consumed: i }
}
