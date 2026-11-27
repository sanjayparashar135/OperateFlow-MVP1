import { useCallback, useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import {
  IntakeChat,
  type ChatMessage,
} from '../components/intake/IntakeChat'
import {
  IntakeForm,
  type IntakeFlowView,
  type TemplateField,
} from '../components/intake/IntakeForm'
import { PageHeader } from '../components/layout/PageHeader'
import { Panel } from '../components/ui/Panel'
import { PrimaryButton } from '../components/ui/Field'
import { useAuth } from '../context/AuthContext'
import { apiRequest, ApiError } from '../lib/api'

interface RequestPayload {
  request: {
    id: string
    publicId: string
    status?: string
    completenessPercent: number
    contentRevision?: number
    projectValues: Record<string, unknown>
    flows: IntakeFlowView[]
    template: { fields: TemplateField[]; version: number }
  }
  completeness: { missing: unknown[] }
  readOnly?: boolean
}

export function IntakePage() {
  const { requestId } = useParams()
  const navigate = useNavigate()
  const { permissions } = useAuth()
  const [data, setData] = useState<RequestPayload | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [sending, setSending] = useState(false)
  const [chatError, setChatError] = useState<string | null>(null)
  const [aiConfigured, setAiConfigured] = useState<boolean | null>(null)
  const [highlightedKeys, setHighlightedKeys] = useState<string[]>([])
  const [lastFailedMessage, setLastFailedMessage] = useState<string | null>(
    null,
  )

  const load = useCallback(
    async (id: string) => {
      setLoading(true)
      setError(null)
      try {
        const payload = await apiRequest<RequestPayload>(
          `/api/v1/requests/${id}`,
        )
        if (payload.readOnly || payload.request.status !== 'DRAFT') {
          navigate(`/requests/${id}`, { replace: true })
          return
        }
        setData(payload)
        const conversation = await apiRequest<{
          conversation: { messages: ChatMessage[] }
          aiConfigured: boolean
        }>(`/api/v1/requests/${id}/conversation`)
        setMessages(conversation.conversation.messages)
        setAiConfigured(conversation.aiConfigured)
      } catch (err) {
        setError(err instanceof ApiError ? err.message : 'Failed to load draft')
      } finally {
        setLoading(false)
      }
    },
    [navigate],
  )

  useEffect(() => {
    if (!permissions?.canCreateDraft) {
      setLoading(false)
      return
    }

    async function bootstrap() {
      try {
        if (requestId) {
          await load(requestId)
          return
        }
        const created = await apiRequest<{ request: { id: string } }>(
          '/api/v1/requests',
          { method: 'POST' },
        )
        navigate(`/intake/${created.request.id}`, { replace: true })
      } catch (err) {
        setError(
          err instanceof ApiError ? err.message : 'Unable to start intake',
        )
        setLoading(false)
      }
    }

    void bootstrap()
  }, [requestId, permissions?.canCreateDraft, load, navigate])

  async function sendMessage(content: string) {
    if (!data) return
    setSending(true)
    setChatError(null)
    setLastFailedMessage(null)
    const optimisticId = `local-${Date.now()}`
    setMessages((current) => [
      ...current,
      {
        id: optimisticId,
        role: 'USER',
        content,
        createdAt: new Date().toISOString(),
      },
    ])

    try {
      const result = await apiRequest<{
        message: ChatMessage
        applySummary?: {
          appliedProjectKeys: string[]
          appliedFlowKeys: string[]
        }
        request: RequestPayload['request']
        missingRequired: unknown[]
      }>(`/api/v1/requests/${data.request.id}/conversation/messages`, {
        method: 'POST',
        body: JSON.stringify({ content }),
      })

      setMessages((current) => [
        ...current.filter((item) => item.id !== optimisticId),
        {
          id: `user-${Date.now()}`,
          role: 'USER',
          content,
          createdAt: new Date().toISOString(),
        },
        result.message,
      ])
      setData({
        request: {
          ...result.request,
          template: data.request.template,
        },
        completeness: { missing: result.missingRequired },
      })
      const keys = [
        ...(result.applySummary?.appliedProjectKeys ?? []),
        ...(result.applySummary?.appliedFlowKeys ?? []),
      ]
      setHighlightedKeys(keys)
      window.setTimeout(() => setHighlightedKeys([]), 4000)
      await load(data.request.id)
    } catch (err) {
      setMessages((current) =>
        current.filter((item) => item.id !== optimisticId),
      )
      if (err instanceof ApiError) {
        const payload = err.payload as
          | { assistantMessage?: ChatMessage }
          | undefined
        if (payload?.assistantMessage) {
          setMessages((current) => [
            ...current,
            {
              id: `user-${Date.now()}`,
              role: 'USER',
              content,
              createdAt: new Date().toISOString(),
            },
            payload.assistantMessage!,
          ])
        }
        setChatError(err.message)
      } else {
        setChatError('AI request failed')
      }
      setLastFailedMessage(content)
      await load(data.request.id).catch(() => undefined)
    } finally {
      setSending(false)
    }
  }

  if (!permissions?.canCreateDraft) {
    return (
      <Panel>
        <p className="text-sm text-of-ink-muted">
          Only requesters can create and edit intake drafts.
        </p>
      </Panel>
    )
  }

  if (loading) {
    return <p className="text-sm text-of-ink-muted">Loading intake draft…</p>
  }

  if (error || !data) {
    return (
      <Panel>
        <p className="text-sm text-rose-700" role="alert">
          {error ?? 'Draft unavailable'}
        </p>
      </Panel>
    )
  }

  const { request, completeness } = data

  return (
    <div className="mx-auto w-full max-w-7xl space-y-4">
      <PageHeader
        title="Intelligent Intake"
        description={`${request.publicId} · Template v${request.template.version}`}
      />
      <div className="flex flex-wrap items-center gap-3">
        <Link
          to={`/requests/${request.id}`}
          className="text-sm font-medium text-of-primary"
        >
          Open request review
        </Link>
        <PrimaryButton onClick={() => navigate(`/requests/${request.id}`)}>
          Review & submit
        </PrimaryButton>
      </div>

      <div className="grid gap-4 xl:grid-cols-2 xl:items-start">
        <IntakeChat
          messages={messages}
          sending={sending}
          aiConfigured={aiConfigured}
          error={chatError}
          canRetry={Boolean(lastFailedMessage)}
          onRetry={
            lastFailedMessage
              ? async () => sendMessage(lastFailedMessage)
              : undefined
          }
          onSend={sendMessage}
        />

        <div className="min-w-0">
          <IntakeForm
            fields={request.template.fields}
            projectValues={request.projectValues}
            flows={request.flows}
            completenessPercent={request.completenessPercent}
            missingCount={completeness.missing.length}
            saving={saving}
            highlightedKeys={highlightedKeys}
            onSaveProject={async (values) => {
              setSaving(true)
              try {
                await apiRequest(`/api/v1/requests/${request.id}`, {
                  method: 'PATCH',
                  body: JSON.stringify({ projectValues: values }),
                })
                await load(request.id)
              } finally {
                setSaving(false)
              }
            }}
            onAddFlow={async (input) => {
              setSaving(true)
              try {
                await apiRequest(`/api/v1/requests/${request.id}/flows`, {
                  method: 'POST',
                  body: JSON.stringify(input),
                })
                await load(request.id)
              } finally {
                setSaving(false)
              }
            }}
            onUpdateFlow={async (flowId, input) => {
              setSaving(true)
              try {
                await apiRequest(
                  `/api/v1/requests/${request.id}/flows/${flowId}`,
                  {
                    method: 'PATCH',
                    body: JSON.stringify(input),
                  },
                )
                await load(request.id)
              } finally {
                setSaving(false)
              }
            }}
            onDeleteFlow={async (flowId) => {
              setSaving(true)
              try {
                await apiRequest(
                  `/api/v1/requests/${request.id}/flows/${flowId}`,
                  { method: 'DELETE' },
                )
                await load(request.id)
              } finally {
                setSaving(false)
              }
            }}
          />
        </div>
      </div>
    </div>
  )
}
