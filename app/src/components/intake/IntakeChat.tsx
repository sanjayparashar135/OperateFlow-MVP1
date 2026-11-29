import { useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import { Sparkles } from 'lucide-react'
import { renderSafeMarkdown } from '../../lib/safeMarkdown'
import type { ResponseOptionGroup } from '../../lib/sse'
import { PrimaryButton, SecondaryButton, TextTextarea } from '../ui/Field'

export interface ChatMessage {
  id: string
  role: 'USER' | 'ASSISTANT' | 'SYSTEM'
  content: string
  createdAt: string
  pending?: boolean
  responseOptions?: ResponseOptionGroup[]
  optionsAnswered?: boolean
  intakeReady?: boolean
}

const STARTER_ACTIONS = [
  {
    label: 'Describe a business need',
    message:
      'We need employee information from Workday synchronized with Oracle HCM every night.',
  },
  {
    label: 'Enhance an existing integration',
    message:
      'We need to enhance an existing integration. I will describe the business change.',
  },
  {
    label: 'File transfer requirement',
    message:
      'We need to transfer files between two systems on a regular schedule.',
  },
] as const

interface IntakeChatProps {
  messages: ChatMessage[]
  sending: boolean
  streaming: boolean
  aiConfigured: boolean | null
  error: string | null
  onSend: (content: string) => Promise<void>
  onReviewSubmit?: () => void
  onRetry?: () => Promise<void>
  canRetry?: boolean
  disabled?: boolean
  onMessageFeedback?: (
    messageId: string,
    helpful: boolean,
  ) => void | Promise<void>
}

const WELCOME =
  "Hi! I'm your OperateFlow Intake Assistant. What would you like the team to work on?"

function MessageBody({ content }: { content: string }) {
  return renderSafeMarkdown(content)
}

export function IntakeChat({
  messages,
  sending,
  streaming,
  aiConfigured,
  error,
  onSend,
  onReviewSubmit,
  onRetry,
  canRetry,
  disabled,
  onMessageFeedback,
}: IntakeChatProps) {
  const [draft, setDraft] = useState('')
  const [selected, setSelected] = useState<Record<string, string[]>>({})
  const [feedbackGiven, setFeedbackGiven] = useState<Record<string, boolean>>(
    {},
  )
  const bottomRef = useRef<HTMLDivElement>(null)

  const activeOptionsMessage = useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i -= 1) {
      const message = messages[i]
      if (
        message?.role === 'ASSISTANT' &&
        message.responseOptions &&
        message.responseOptions.length > 0 &&
        !message.optionsAnswered &&
        !message.pending
      ) {
        return message
      }
    }
    return null
  }, [messages])

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' })
  }, [messages, sending, streaming, selected])

  useEffect(() => {
    setSelected({})
  }, [activeOptionsMessage?.id])

  async function submit(event?: FormEvent) {
    event?.preventDefault()
    const content = draft.trim()
    if (!content || sending || disabled) return
    setDraft('')
    await onSend(content)
  }

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault()
      void submit()
    }
  }

  function toggleOption(group: ResponseOptionGroup, optionId: string) {
    setSelected((prev) => {
      const current = prev[group.questionId] ?? []
      if (group.selectionMode === 'single') {
        return { ...prev, [group.questionId]: [optionId] }
      }
      const next = current.includes(optionId)
        ? current.filter((id) => id !== optionId)
        : [...current, optionId]
      return { ...prev, [group.questionId]: next }
    })
  }

  async function sendSelectedOptions() {
    if (!activeOptionsMessage?.responseOptions || sending) return
    const groups = activeOptionsMessage.responseOptions
    const parts: string[] = []
    for (const group of groups) {
      const chosenIds = selected[group.questionId] ?? []
      if (chosenIds.length === 0) continue
      const labels = group.options
        .filter((option) => chosenIds.includes(option.id))
        .map((option) => option.label)
      const values = group.options
        .filter((option) => chosenIds.includes(option.id))
        .map((option) => option.value)
      if (groups.length === 1) {
        parts.push(values.join(', '))
      } else {
        parts.push(`${group.prompt} ${labels.join(', ')}`)
      }
    }
    if (parts.length === 0) return
    setSelected({})
    await onSend(parts.join('\n'))
  }

  const showProcessing = sending && !streaming
  // Build 8 refinement: one question per turn — always send a single selection immediately.
  const multiGroup = false
  const hasSelection = Object.values(selected).some((ids) => ids.length > 0)

  return (
    <div className="flex h-full min-h-0 min-w-0 flex-col overflow-hidden rounded-2xl border border-of-border bg-of-surface shadow-of-panel">
      <div className="shrink-0 border-b border-of-border px-4 py-3">
        <div className="flex items-center gap-2">
          <span className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-of-ai-soft text-of-ai">
            <Sparkles className="h-4 w-4" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold text-of-ink">
              AI Intake Assistant
            </p>
          </div>
        </div>
        {aiConfigured === false ? (
          <p className="mt-2 text-xs text-amber-700">
            OpenAI is not configured. You can still complete requirements manually.
          </p>
        ) : null}
      </div>

      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-4">
        <div className="mr-auto max-w-[92%] rounded-2xl bg-of-ai-soft px-3.5 py-2.5 text-sm leading-relaxed text-of-ink">
          <MessageBody content={WELCOME} />
        </div>

        {messages.length === 0 ? (
          <div className="flex flex-wrap gap-2 pt-1">
            {STARTER_ACTIONS.map((action) => (
              <SecondaryButton
                key={action.label}
                type="button"
                className="!px-3 !py-2 text-xs"
                disabled={sending || disabled}
                onClick={() => void onSend(action.message)}
              >
                {action.label}
              </SecondaryButton>
            ))}
          </div>
        ) : null}

        {messages.map((message) => (
          <div key={message.id} className="space-y-2">
            <div
              className={`max-w-[92%] rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed ${
                message.role === 'USER'
                  ? 'ml-auto bg-of-primary text-white'
                  : 'mr-auto bg-of-canvas text-of-ink'
              } ${message.pending ? 'opacity-90' : ''}`}
            >
              <MessageBody content={message.content} />
            </div>

            {message.role === 'ASSISTANT' &&
            onMessageFeedback &&
            !message.pending &&
            !message.id.startsWith('local-') &&
            !feedbackGiven[message.id] ? (
              <div className="mr-auto flex max-w-[92%] items-center gap-2 px-1">
                <span className="text-[11px] text-of-ink-muted">Helpful?</span>
                <button
                  type="button"
                  className="text-[11px] text-of-ink-secondary underline"
                  onClick={() => {
                    setFeedbackGiven((prev) => ({ ...prev, [message.id]: true }))
                    void onMessageFeedback(message.id, true)
                  }}
                >
                  Yes
                </button>
                <button
                  type="button"
                  className="text-[11px] text-of-ink-secondary underline"
                  onClick={() => {
                    setFeedbackGiven((prev) => ({ ...prev, [message.id]: true }))
                    void onMessageFeedback(message.id, false)
                  }}
                >
                  No
                </button>
              </div>
            ) : null}

            {message.role === 'ASSISTANT' &&
            message.responseOptions &&
            message.responseOptions.length > 0 &&
            !message.pending ? (
              <div className="mr-auto max-w-[92%] space-y-3">
                {message.responseOptions.map((group) => (
                  <div key={group.questionId} className="space-y-2">
                    {message.responseOptions!.length > 1 ? (
                      <p className="text-xs font-medium text-of-ink-muted">
                        {group.prompt}
                      </p>
                    ) : null}
                    <div className="flex flex-wrap gap-2">
                      {group.options.map((option) => {
                        const isActive = (
                          selected[group.questionId] ?? []
                        ).includes(option.id)
                        const clickable =
                          activeOptionsMessage?.id === message.id &&
                          !message.optionsAnswered &&
                          !sending
                        return (
                          <button
                            key={option.id}
                            type="button"
                            disabled={!clickable}
                            onClick={() => {
                              if (!clickable) return
                              if (option.value === '__REVIEW_SUBMIT__') {
                                onReviewSubmit?.()
                                return
                              }
                              if (group.selectionMode === 'single') {
                                void onSend(option.value)
                                return
                              }
                              toggleOption(group, option.id)
                            }}
                            className={
                              option.value === '__REVIEW_SUBMIT__'
                                ? `rounded-lg border px-4 py-2 text-sm font-semibold transition ${
                                    clickable
                                      ? 'border-of-primary bg-of-primary text-white hover:opacity-95'
                                      : 'cursor-default border-of-border bg-of-primary/70 text-white opacity-70'
                                  }`
                                : `rounded-full border px-3 py-1.5 text-xs font-medium transition ${
                                    isActive
                                      ? 'border-of-primary bg-of-primary text-white'
                                      : 'border-of-border bg-white text-of-ink hover:border-of-primary/40'
                                  } ${!clickable ? 'cursor-default opacity-70' : ''}`
                            }
                          >
                            {option.label}
                          </button>
                        )
                      })}
                    </div>
                  </div>
                ))}
                {activeOptionsMessage?.id === message.id &&
                multiGroup &&
                !message.optionsAnswered ? (
                  <PrimaryButton
                    type="button"
                    className="!px-3 !py-2 text-xs"
                    disabled={!hasSelection || sending}
                    onClick={() => void sendSelectedOptions()}
                  >
                    Send answers
                  </PrimaryButton>
                ) : null}
              </div>
            ) : null}
          </div>
        ))}

        {showProcessing ? (
          <div className="mr-auto inline-flex items-center gap-2 rounded-2xl bg-of-canvas px-3.5 py-2.5 text-sm text-of-ink-muted">
            <span className="inline-flex gap-1" aria-hidden="true">
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-of-ai" />
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-of-ai [animation-delay:120ms]" />
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-of-ai [animation-delay:240ms]" />
            </span>
            Analyzing your message…
          </div>
        ) : null}
        <div ref={bottomRef} />
      </div>

      {error ? (
        <div className="shrink-0 border-t border-of-border px-4 py-2">
          <p className="break-words text-sm text-rose-700" role="alert">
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
        className="shrink-0 border-t border-of-border bg-of-surface p-4"
      >
        <TextTextarea
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={onKeyDown}
          placeholder="Tell me what you need..."
          disabled={sending || disabled}
          className="min-h-[5.5rem] max-h-40 resize-y"
          rows={3}
        />
        <div className="mt-3 flex items-center justify-between gap-3">
          <p className="min-w-0 text-xs text-of-ink-muted">
            Enter to send · Shift+Enter for new line
          </p>
          <PrimaryButton
            type="submit"
            disabled={sending || disabled || draft.trim().length === 0}
          >
            {sending ? 'Sending…' : 'Send'}
          </PrimaryButton>
        </div>
      </form>
    </div>
  )
}
