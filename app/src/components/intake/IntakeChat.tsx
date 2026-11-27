import { useEffect, useRef, useState, type FormEvent } from 'react'
import { PrimaryButton, TextTextarea } from '../ui/Field'

export interface ChatMessage {
  id: string
  role: 'USER' | 'ASSISTANT' | 'SYSTEM'
  content: string
  createdAt: string
}

interface IntakeChatProps {
  messages: ChatMessage[]
  sending: boolean
  aiConfigured: boolean | null
  error: string | null
  onSend: (content: string) => Promise<void>
  onRetry?: () => Promise<void>
  canRetry?: boolean
}

export function IntakeChat({
  messages,
  sending,
  aiConfigured,
  error,
  onSend,
  onRetry,
  canRetry,
}: IntakeChatProps) {
  const [draft, setDraft] = useState('')
  const bottomRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages, sending])

  async function submit(event: FormEvent) {
    event.preventDefault()
    const content = draft.trim()
    if (!content || sending) return
    setDraft('')
    await onSend(content)
  }

  return (
    <div className="flex h-full min-h-[28rem] flex-col rounded-2xl border border-of-border bg-of-surface shadow-of-panel">
      <div className="border-b border-of-border px-4 py-3">
        <p className="text-sm font-semibold text-of-ink">AI Intake Conversation</p>
        <p className="mt-1 text-xs text-of-ink-muted">
          Describe requirements in natural language. The live form updates from
          confirmed extractions.
        </p>
        {aiConfigured === false ? (
          <p className="mt-2 text-xs text-amber-700">
            OpenAI is not configured. You can still complete the form manually.
          </p>
        ) : null}
      </div>

      <div className="flex-1 space-y-3 overflow-y-auto px-4 py-4">
        {messages.length === 0 ? (
          <p className="text-sm text-of-ink-muted">
            Start by describing the project and the OIC or OMFT integrations you
            need. Example: “We need a new integration from Maximo to Oracle ERP
            for asset master data.”
          </p>
        ) : null}
        {messages.map((message) => (
          <div
            key={message.id}
            className={`max-w-[95%] rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed ${
              message.role === 'USER'
                ? 'ml-auto bg-of-primary text-white'
                : 'mr-auto bg-of-canvas text-of-ink'
            }`}
          >
            <p className="whitespace-pre-wrap">{message.content}</p>
          </div>
        ))}
        {sending ? (
          <p className="text-sm text-of-ink-muted">Analyzing your message…</p>
        ) : null}
        <div ref={bottomRef} />
      </div>

      {error ? (
        <div className="border-t border-of-border px-4 py-2">
          <p className="text-sm text-rose-700" role="alert">
            {error}
          </p>
          {canRetry && onRetry ? (
            <button
              type="button"
              className="mt-1 text-sm font-medium text-of-primary"
              onClick={() => void onRetry()}
            >
              Retry last message
            </button>
          ) : null}
        </div>
      ) : null}

      <form
        onSubmit={(event) => void submit(event)}
        className="border-t border-of-border p-4"
      >
        <TextTextarea
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          placeholder="Describe requirements, corrections, or ask a question…"
          disabled={sending}
          className="min-h-24"
        />
        <div className="mt-3 flex justify-end">
          <PrimaryButton type="submit" disabled={sending || draft.trim().length === 0}>
            {sending ? 'Sending…' : 'Send'}
          </PrimaryButton>
        </div>
      </form>
    </div>
  )
}
