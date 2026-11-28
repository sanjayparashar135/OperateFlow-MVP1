import type { ReactNode } from 'react'

/**
 * Minimal safe Markdown renderer for assistant chat.
 * Supports paragraphs, bold, unordered/ordered lists. No raw HTML.
 */
export function renderSafeMarkdown(content: string): ReactNode {
  const blocks = content.replace(/\r\n/g, '\n').split(/\n{2,}/)
  return (
    <div className="space-y-2">
      {blocks.map((block, index) => (
        <MarkdownBlock key={index} block={block.trim()} />
      ))}
    </div>
  )
}

function MarkdownBlock({ block }: { block: string }) {
  if (!block) return null

  const lines = block.split('\n')
  const unordered = lines.every((line) => /^\s*[-*]\s+/.test(line))
  if (unordered) {
    return (
      <ul className="list-disc space-y-1 pl-5 leading-relaxed">
        {lines.map((line, index) => (
          <li key={index} className="break-words">
            {renderInline(line.replace(/^\s*[-*]\s+/, ''))}
          </li>
        ))}
      </ul>
    )
  }

  const ordered = lines.every((line) => /^\s*\d+\.\s+/.test(line))
  if (ordered) {
    return (
      <ol className="list-decimal space-y-1 pl-5 leading-relaxed">
        {lines.map((line, index) => (
          <li key={index} className="break-words">
            {renderInline(line.replace(/^\s*\d+\.\s+/, ''))}
          </li>
        ))}
      </ol>
    )
  }

  return (
    <p className="whitespace-pre-wrap break-words leading-relaxed">
      {renderInline(block)}
    </p>
  )
}

function renderInline(text: string): ReactNode[] {
  const nodes: ReactNode[] = []
  const pattern = /\*\*(.+?)\*\*|__(.+?)__/g
  let lastIndex = 0
  let match: RegExpExecArray | null
  let key = 0

  while ((match = pattern.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index))
    }
    nodes.push(
      <strong key={`b-${key++}`} className="font-semibold">
        {match[1] ?? match[2]}
      </strong>,
    )
    lastIndex = match.index + match[0].length
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex))
  }

  return nodes
}
