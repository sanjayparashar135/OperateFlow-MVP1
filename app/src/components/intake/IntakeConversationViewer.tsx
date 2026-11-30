import { useEffect, useState } from 'react'
import { MessagesSquare, X } from 'lucide-react'
import { apiRequest, ApiError } from '../../lib/api'
import { formatDateTime } from '../../lib/format'
import { renderSafeMarkdown } from '../../lib/safeMarkdown'
import { SecondaryButton } from '../ui/Field'
import { EmptyState } from '../ui/EmptyState'

interface ConversationMessage {
  id: string
  role: 'USER' | 'ASSISTANT' | 'SYSTEM'
  content: string
  createdAt: string
}

interface IntakeConversationViewerProps {
  requestId: string
  open: boolean
  onClose: () => void
}

export function IntakeConversationViewer({
  requestId,
  open,
  onClose,
}: IntakeConversationViewerProps) {
  const [messages, setMessages] = useState<ConversationMessage[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!open) return
    let cancelled = false
    setLoading(true)
    setError(null)
    void apiRequest<{
      conversation: { messages: ConversationMessage[] }
      readOnly?: boolean
    }>(`/api/v1/requests/${requestId}/conversation`)
      .then((data) => {
        if (cancelled) return
        const visible = (data.conversation.messages ?? []).filter(
          (message) => message.role !== 'SYSTEM',
        )
        setMessages(visible)
      })
      .catch((err) => {
        if (cancelled) return
        setError(
          err instanceof ApiError
            ? err.message
            : 'Unable to load intake conversation',
        )
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [open, requestId])

  if (!open) return null

  return (
    <div className="fixed inset-0 z-40 flex justify-end bg-slate-900/30">
      <button
        type="button"
        className="h-full flex-1 cursor-default"
        aria-label="Close conversation"
        onClick={onClose}
      />
      <aside
        className="flex h-full w-full max-w-xl flex-col border-l border-of-border bg-of-surface shadow-of-panel"
        role="dialog"
        aria-modal="true"
        aria-label="Intake conversation"
      >
        <div className="flex items-start justify-between gap-3 border-b border-of-border px-5 py-4">
          <div>
            <p className="text-sm font-semibold text-of-ink">
              Original intake conversation
            </p>
            <p className="mt-1 text-xs text-of-ink-muted">
              Read-only record of the requester and assistant exchange.
            </p>
          </div>
          <SecondaryButton type="button" onClick={onClose} aria-label="Close">
            <X className="h-4 w-4" />
          </SecondaryButton>
        </div>

        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-5 py-4">
          {loading ? (
            <p className="text-sm text-of-ink-muted">Loading conversation…</p>
          ) : null}
          {error ? (
            <p className="text-sm text-of-danger" role="alert">
              {error}
            </p>
          ) : null}
          {!loading && !error && messages.length === 0 ? (
            <EmptyState
              icon={MessagesSquare}
              title="No conversation available"
              description="A persisted intake conversation was not found for this request."
            />
          ) : null}
          {messages.map((message) => (
            <div
              key={message.id}
              className={`max-w-[95%] rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed ${
                message.role === 'USER'
                  ? 'ml-auto bg-of-primary text-white'
                  : 'mr-auto border border-of-ai-border/60 bg-of-ai-soft/50 text-of-ink'
              }`}
            >
              <div className="mb-1 flex items-center justify-between gap-3 text-[11px]">
                <span
                  className={
                    message.role === 'USER'
                      ? 'font-medium text-white/80'
                      : 'font-medium text-of-ai'
                  }
                >
                  {message.role === 'USER' ? 'Requester' : 'Assistant'}
                </span>
                <span
                  className={
                    message.role === 'USER'
                      ? 'text-white/70'
                      : 'text-of-ink-muted'
                  }
                >
                  {formatDateTime(message.createdAt)}
                </span>
              </div>
              {renderSafeMarkdown(message.content)}
            </div>
          ))}
        </div>
      </aside>
    </div>
  )
}
