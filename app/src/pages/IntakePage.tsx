import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { ErrorBoundary } from '../components/ErrorBoundary'
import {
  IntakeChat,
  type ChatMessage,
} from '../components/intake/IntakeChat'
import {
  IntakeForm,
  type IntakeFlowView,
  type TemplateField,
} from '../components/intake/IntakeForm'
import { RequirementSummary } from '../components/intake/RequirementSummary'
import { SecondaryButton } from '../components/ui/Field'
import { Panel } from '../components/ui/Panel'
import { useAuth } from '../context/AuthContext'
import { apiRequest, ApiError } from '../lib/api'
import {
  GREETING_RESPONSE,
  isStandaloneGreeting,
} from '../lib/greetings'
import {
  computeIntakeReadiness,
  type IntakeReadinessSummary,
} from '../lib/intake-display'
import {
  streamIntakeMessage,
  type IntakeSseEvent,
  type ResponseOptionGroup,
} from '../lib/sse'

interface RequestPayload {
  request: {
    id: string
    publicId: string
    status?: string
    completenessPercent: number
    contentRevision?: number
    projectValues: Record<string, unknown>
    flows: IntakeFlowView[]
    template?: { fields: TemplateField[]; version: number }
  }
  completeness: { missing: unknown[]; percent?: number }
  intakeReadiness?: IntakeReadinessSummary
  readOnly?: boolean
}

type MobilePane = 'conversation' | 'summary'

function messageKey(message: Pick<ChatMessage, 'role' | 'content'>) {
  return `${message.role}:${message.content}`
}

function reconcileMessages(
  serverMessages: ChatMessage[],
  localExtras: ChatMessage[],
): ChatMessage[] {
  const serverKeys = new Set(serverMessages.map(messageKey))
  const extras = localExtras.filter(
    (message) =>
      message.id.startsWith('local') && !serverKeys.has(messageKey(message)),
  )
  return [...extras, ...serverMessages]
}

function withTemplate(
  request: RequestPayload['request'],
  fallbackFields: TemplateField[],
  fallbackVersion: number | null,
  previous?: RequestPayload['request'] | null,
): RequestPayload['request'] {
  if (request.template?.fields?.length) return request
  if (previous?.template?.fields?.length) {
    return { ...request, template: previous.template }
  }
  if (fallbackFields.length > 0) {
    return {
      ...request,
      template: {
        fields: fallbackFields,
        version: fallbackVersion ?? 0,
      },
    }
  }
  // Keep a non-null template object so summary/form never crash on .fields.
  return {
    ...request,
    template: request.template ?? { fields: [], version: fallbackVersion ?? 0 },
  }
}

function hydrateConversationMessages(
  rawMessages: Array<
    ChatMessage & {
      metadata?: unknown
    }
  >,
): ChatMessage[] {
  const hydrated = rawMessages.map((message) => {
    const metadata =
      message.metadata &&
      typeof message.metadata === 'object' &&
      !Array.isArray(message.metadata)
        ? (message.metadata as Record<string, unknown>)
        : null
    const responseOptions = Array.isArray(metadata?.responseOptions)
      ? (metadata.responseOptions as ResponseOptionGroup[])
      : message.responseOptions
    return {
      id: message.id,
      role: message.role,
      content: message.content,
      createdAt: message.createdAt,
      responseOptions:
        responseOptions && responseOptions.length > 0
          ? responseOptions
          : undefined,
      intakeReady: Boolean(metadata?.intakeReady),
      optionsAnswered: false,
    }
  })

  let latestOptionsIndex = -1
  for (let index = hydrated.length - 1; index >= 0; index -= 1) {
    const message = hydrated[index]
    if (
      message?.role === 'ASSISTANT' &&
      message.responseOptions &&
      message.responseOptions.length > 0
    ) {
      latestOptionsIndex = index
      break
    }
  }

  return hydrated.map((message, index) =>
    message.responseOptions && index !== latestOptionsIndex
      ? { ...message, optionsAnswered: true }
      : message,
  )
}

export function IntakePage() {
  const { requestId: routeRequestId } = useParams()
  const navigate = useNavigate()
  const { permissions } = useAuth()

  const [requestId, setRequestId] = useState<string | null>(
    routeRequestId ?? null,
  )
  const [data, setData] = useState<RequestPayload | null>(null)
  const [templateFields, setTemplateFields] = useState<TemplateField[]>([])
  const [templateVersion, setTemplateVersion] = useState<number | null>(null)
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [saveLabel, setSaveLabel] = useState('Not saved yet')
  const [sending, setSending] = useState(false)
  const [streaming, setStreaming] = useState(false)
  const [chatError, setChatError] = useState<string | null>(null)
  const [aiConfigured, setAiConfigured] = useState<boolean | null>(null)
  const [highlightedKeys, setHighlightedKeys] = useState<string[]>([])
  const [lastFailedMessage, setLastFailedMessage] = useState<string | null>(
    null,
  )
  const [fullFormOpen, setFullFormOpen] = useState(false)
  const [mobilePane, setMobilePane] = useState<MobilePane>('conversation')
  const creatingDraftRef = useRef<Promise<string> | null>(null)
  const localExtrasRef = useRef<ChatMessage[]>([])
  const skipNextRouteBootstrapRef = useRef(false)
  const requestIdRef = useRef<string | null>(routeRequestId ?? null)
  const templateFieldsRef = useRef<TemplateField[]>([])
  const templateVersionRef = useRef<number | null>(null)

  useEffect(() => {
    requestIdRef.current = requestId
  }, [requestId])

  useEffect(() => {
    templateFieldsRef.current = templateFields
  }, [templateFields])

  useEffect(() => {
    templateVersionRef.current = templateVersion
  }, [templateVersion])

  const applyRequestPayload = useCallback((payload: RequestPayload) => {
    setData((prev) => ({
      ...payload,
      request: withTemplate(
        payload.request,
        payload.request.template?.fields?.length
          ? payload.request.template.fields
          : templateFieldsRef.current,
        payload.request.template?.version ?? templateVersionRef.current,
        prev?.request,
      ),
    }))
    if (payload.request.template?.fields?.length) {
      setTemplateFields(payload.request.template.fields)
      setTemplateVersion(payload.request.template.version)
    }
    setSaveLabel('Saved')
  }, [])

  const loadRequest = useCallback(
    async (id: string, options?: { replaceMessages?: boolean }) => {
      const payload = await apiRequest<RequestPayload>(
        `/api/v1/requests/${id}`,
      )
      if (payload.readOnly || payload.request.status !== 'DRAFT') {
        navigate(`/requests/${id}`, { replace: true })
        return null
      }
      applyRequestPayload(payload)
      const conversation = await apiRequest<{
        conversation: {
          messages: Array<ChatMessage & { metadata?: unknown }>
        }
        aiConfigured: boolean
      }>(`/api/v1/requests/${id}/conversation`)
      setAiConfigured(conversation.aiConfigured)
      if (options?.replaceMessages !== false) {
        setMessages(
          reconcileMessages(
            hydrateConversationMessages(conversation.conversation.messages),
            localExtrasRef.current,
          ),
        )
      }
      return payload
    },
    [navigate, applyRequestPayload],
  )

  const loadTemplate = useCallback(async () => {
    const payload = await apiRequest<{
      template: { fields: TemplateField[]; version: number }
    }>('/api/v1/templates/current')
    setTemplateFields(payload.template.fields)
    setTemplateVersion(payload.template.version)
  }, [])

  useEffect(() => {
    if (!permissions?.canCreateDraft) {
      setLoading(false)
      return
    }

    // First-message draft creation navigates /intake → /intake/:id.
    // Keep the mounted conversation; do not blink via loading bootstrap.
    if (
      skipNextRouteBootstrapRef.current &&
      routeRequestId &&
      routeRequestId === requestIdRef.current
    ) {
      skipNextRouteBootstrapRef.current = false
      setLoading(false)
      return
    }

    let cancelled = false
    async function bootstrap() {
      setLoading(true)
      setError(null)
      try {
        if (routeRequestId) {
          setRequestId(routeRequestId)
          await loadRequest(routeRequestId)
        } else {
          setRequestId(null)
          setData(null)
          setMessages([])
          await loadTemplate()
          const status = await apiRequest<{ configured: boolean }>(
            '/api/v1/ai/status',
          )
          if (!cancelled) setAiConfigured(status.configured)
        }
      } catch (err) {
        if (!cancelled) {
          setError(
            err instanceof ApiError ? err.message : 'Unable to open intake',
          )
        }
      } finally {
        if (!cancelled) setLoading(false)
      }
    }

    void bootstrap()
    return () => {
      cancelled = true
    }
  }, [
    routeRequestId,
    permissions?.canCreateDraft,
    loadRequest,
    loadTemplate,
  ])

  const ensureDraft = useCallback(async (): Promise<string> => {
    if (requestIdRef.current) return requestIdRef.current
    if (creatingDraftRef.current) return creatingDraftRef.current

    creatingDraftRef.current = (async () => {
      const created = await apiRequest<{ request: { id: string } }>(
        '/api/v1/requests',
        { method: 'POST' },
      )
      const id = created.request.id
      requestIdRef.current = id
      setRequestId(id)
      skipNextRouteBootstrapRef.current = true
      navigate(`/intake/${id}`, { replace: true })
      await loadRequest(id, { replaceMessages: false })
      return id
    })()

    try {
      return await creatingDraftRef.current
    } finally {
      creatingDraftRef.current = null
    }
  }, [navigate, loadRequest])

  function applyDraftUpdate(
    event: Extract<IntakeSseEvent, { type: 'draft_update' }>,
  ) {
    const request = event.request as RequestPayload['request']
    const missing = Array.isArray(event.missingRequired)
      ? event.missingRequired
      : []
    setData((prev) => {
      const nextRequest = withTemplate(
        request,
        templateFieldsRef.current,
        templateVersionRef.current,
        prev?.request,
      )
      return {
        request: nextRequest,
        completeness: {
          missing,
          percent: request.completenessPercent,
        },
        intakeReadiness: computeIntakeReadiness({
          projectValues: nextRequest.projectValues,
          flows: nextRequest.flows.map((flow) => ({
            platform: flow.platform,
            requestType: flow.requestType,
            values: flow.values,
          })),
        }),
        readOnly: prev?.readOnly,
      }
    })
    if (event.highlightedKeys?.length) {
      setHighlightedKeys(event.highlightedKeys)
      window.setTimeout(() => setHighlightedKeys([]), 4000)
    }
  }

  async function sendMessage(content: string, options?: { isRetry?: boolean }) {
    if (sending) return
    setSending(true)
    setStreaming(false)
    setChatError(null)
    if (!options?.isRetry) setLastFailedMessage(null)

    const hadNoDraft = !requestIdRef.current
    const optimisticId = `local-user-${Date.now()}`
    const optimistic: ChatMessage = {
      id: optimisticId,
      role: 'USER',
      content,
      createdAt: new Date().toISOString(),
      pending: true,
    }

    if (!options?.isRetry) {
      setMessages((prev) => [
        ...prev.map((message) =>
          message.responseOptions && !message.optionsAnswered
            ? { ...message, optionsAnswered: true }
            : message,
        ),
        optimistic,
      ])
    } else {
      setMessages((prev) => {
        const hasUser = prev.some(
          (message) =>
            message.role === 'USER' && message.content === content,
        )
        return hasUser ? prev : [...prev, optimistic]
      })
    }

    if (hadNoDraft && isStandaloneGreeting(content)) {
      const greeting: ChatMessage = {
        id: `local-greeting-${Date.now()}`,
        role: 'ASSISTANT',
        content: GREETING_RESPONSE,
        createdAt: new Date().toISOString(),
      }
      localExtrasRef.current = [...localExtrasRef.current, optimistic, greeting]
      setMessages((prev) =>
        prev
          .map((message) =>
            message.id === optimisticId
              ? { ...message, pending: false }
              : message,
          )
          .concat(greeting),
      )
      setSending(false)
      return
    }

    const streamAssistantId = `local-assistant-${Date.now()}`
    let sawAssistantDelta = false
    let pendingOptions: ResponseOptionGroup[] = []

    try {
      const id = await ensureDraft()
      await streamIntakeMessage(id, content, (event) => {
        if (event.type === 'user_message') {
          setMessages((prev) => {
            const withoutOptimistic = prev.filter(
              (message) => message.id !== optimisticId,
            )
            const exists = withoutOptimistic.some(
              (message) => message.id === event.message.id,
            )
            if (exists) return withoutOptimistic
            return [
              ...withoutOptimistic,
              { ...event.message, pending: false },
            ]
          })
          return
        }

        if (event.type === 'draft_update') {
          applyDraftUpdate(event)
          return
        }

        if (event.type === 'assistant_delta') {
          if (!sawAssistantDelta) {
            sawAssistantDelta = true
            setStreaming(true)
            setMessages((prev) => [
              ...prev.filter((message) => message.id !== streamAssistantId),
              {
                id: streamAssistantId,
                role: 'ASSISTANT',
                content: event.delta,
                createdAt: new Date().toISOString(),
                pending: true,
              },
            ])
          } else {
            setMessages((prev) =>
              prev.map((message) =>
                message.id === streamAssistantId
                  ? { ...message, content: message.content + event.delta }
                  : message,
              ),
            )
          }
          return
        }

        if (event.type === 'response_options') {
          pendingOptions = event.groups
          setMessages((prev) =>
            prev.map((message) =>
              message.id === streamAssistantId ||
              (message.role === 'ASSISTANT' && !message.optionsAnswered)
                ? { ...message, responseOptions: event.groups }
                : message,
            ),
          )
          return
        }

        if (event.type === 'assistant_done') {
          setStreaming(false)
          const options =
            event.responseOptions && event.responseOptions.length > 0
              ? event.responseOptions
              : pendingOptions
          setMessages((prev) => {
            const withoutStream = prev.filter(
              (message) =>
                message.id !== streamAssistantId &&
                message.id !== event.message.id,
            )
            return [
              ...withoutStream,
              {
                ...event.message,
                pending: false,
                responseOptions: options,
                optionsAnswered: false,
                intakeReady: Boolean(event.intakeReady),
              },
            ]
          })
          const request = event.request as RequestPayload['request']
          const missing = Array.isArray(event.missingRequired)
            ? event.missingRequired
            : []
          setData((prev) => {
            const nextRequest = withTemplate(
              request,
              templateFieldsRef.current,
              templateVersionRef.current,
              prev?.request,
            )
            return {
              request: nextRequest,
              completeness: {
                missing,
                percent: request.completenessPercent,
              },
              intakeReadiness: computeIntakeReadiness({
                projectValues: nextRequest.projectValues,
                flows: nextRequest.flows.map((flow) => ({
                  platform: flow.platform,
                  requestType: flow.requestType,
                  values: flow.values,
                })),
              }),
              readOnly: prev?.readOnly,
            }
          })
          setLastFailedMessage(null)
          return
        }

        if (event.type === 'error') {
          setChatError(event.message)
          setLastFailedMessage(content)
          setStreaming(false)
          setMessages((prev) =>
            prev.filter((message) => message.id !== streamAssistantId),
          )
        }
      })
    } catch (err) {
      setLastFailedMessage(content)
      setChatError(
        err instanceof Error ? err.message : 'Unable to send message',
      )
      setStreaming(false)
      setMessages((prev) =>
        prev
          .filter((message) => message.id !== streamAssistantId)
          .map((message) =>
            message.id === optimisticId
              ? { ...message, pending: false }
              : message,
          ),
      )
    } finally {
      setSending(false)
      setStreaming(false)
    }
  }

  async function saveProject(values: Record<string, unknown>) {
    setSaving(true)
    setSaveLabel('Saving...')
    try {
      const id = await ensureDraft()
      await apiRequest(`/api/v1/requests/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ projectValues: values }),
      })
      await loadRequest(id, { replaceMessages: false })
      setSaveLabel('Saved')
    } catch (err) {
      setSaveLabel('Unable to save')
      setError(err instanceof ApiError ? err.message : 'Unable to save')
    } finally {
      setSaving(false)
    }
  }

  async function addFlow(input: {
    name: string
    platform: 'OIC' | 'OMFT' | 'UNKNOWN'
    requestType: 'NEW' | 'ENHANCEMENT' | 'UNKNOWN'
    unresolvedIdentity?: Array<'platform' | 'requestType'>
  }) {
    setSaving(true)
    setSaveLabel('Saving...')
    try {
      const id = await ensureDraft()
      await apiRequest(`/api/v1/requests/${id}/flows`, {
        method: 'POST',
        body: JSON.stringify(input),
      })
      await loadRequest(id, { replaceMessages: false })
      setSaveLabel('Saved')
    } catch {
      setSaveLabel('Unable to save')
    } finally {
      setSaving(false)
    }
  }

  async function updateFlow(
    flowId: string,
    input: {
      name?: string
      platform?: 'OIC' | 'OMFT' | 'UNKNOWN'
      requestType?: 'NEW' | 'ENHANCEMENT' | 'UNKNOWN'
      values?: Record<string, unknown>
      confirmDiscardIncompatible?: boolean
    },
  ) {
    setSaving(true)
    setSaveLabel('Saving...')
    try {
      const id = await ensureDraft()
      await apiRequest(`/api/v1/requests/${id}/flows/${flowId}`, {
        method: 'PATCH',
        body: JSON.stringify(input),
      })
      await loadRequest(id, { replaceMessages: false })
      setSaveLabel('Saved')
    } catch {
      setSaveLabel('Unable to save')
    } finally {
      setSaving(false)
    }
  }

  async function deleteFlow(flowId: string) {
    setSaving(true)
    setSaveLabel('Saving...')
    try {
      const id = await ensureDraft()
      await apiRequest(`/api/v1/requests/${id}/flows/${flowId}`, {
        method: 'DELETE',
      })
      await loadRequest(id, { replaceMessages: false })
      setSaveLabel('Saved')
    } catch {
      setSaveLabel('Unable to save')
    } finally {
      setSaving(false)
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
    return <p className="text-sm text-of-ink-muted">Preparing intake…</p>
  }

  if (error && !data && !templateFields.length) {
    return (
      <Panel>
        <p className="text-sm text-rose-700">{error}</p>
      </Panel>
    )
  }

  const projectValues = data?.request.projectValues ?? {}
  const flows = data?.request.flows ?? []
  const missingCount = data?.completeness.missing.length ?? 0
  const fields = data?.request.template?.fields ?? templateFields
  const intakeReadiness =
    data?.intakeReadiness ??
    computeIntakeReadiness({
      projectValues,
      flows: flows.map((flow) => ({
        platform: flow.platform,
        requestType: flow.requestType,
        values: flow.values,
      })),
    })
  // Five-field resolution is authoritative — never enable from LLM alone.
  const canSubmit =
    Boolean(data) && missingCount === 0 && intakeReadiness.intakeReady
  const publicId = data?.request.publicId

  return (
    <div className="flex h-full min-h-0 min-w-0 flex-col gap-3 overflow-hidden">
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-of-ink">
            Intelligent Intake
            {publicId ? (
              <span className="font-normal text-of-ink-muted">
                {' '}
                · {publicId}
              </span>
            ) : null}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex rounded-lg border border-of-border p-0.5 lg:hidden">
            <button
              type="button"
              className={`rounded-md px-3 py-1.5 text-xs font-semibold ${
                mobilePane === 'conversation'
                  ? 'bg-of-primary text-white'
                  : 'text-of-ink-muted'
              }`}
              onClick={() => setMobilePane('conversation')}
            >
              Conversation
            </button>
            <button
              type="button"
              className={`rounded-md px-3 py-1.5 text-xs font-semibold ${
                mobilePane === 'summary'
                  ? 'bg-of-primary text-white'
                  : 'text-of-ink-muted'
              }`}
              onClick={() => setMobilePane('summary')}
            >
              Summary
            </button>
          </div>
        </div>
      </div>

      {error ? (
        <p className="shrink-0 break-words text-sm text-rose-700" role="alert">
          {error}
        </p>
      ) : null}

      <div className="grid min-h-0 min-w-0 flex-1 gap-3 overflow-hidden lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        <div
          className={`min-h-0 min-w-0 overflow-hidden ${
            mobilePane === 'conversation' ? 'block' : 'hidden'
          } lg:block`}
        >
          <ErrorBoundary title="Conversation view hit a rendering error.">
            <IntakeChat
              messages={messages}
              sending={sending}
              streaming={streaming}
              aiConfigured={aiConfigured}
              error={chatError}
              canRetry={Boolean(lastFailedMessage) && !sending}
              onRetry={
                lastFailedMessage
                  ? async () =>
                      sendMessage(lastFailedMessage, { isRetry: true })
                  : undefined
              }
              onSend={sendMessage}
              onReviewSubmit={() => {
                if (data) navigate(`/requests/${data.request.id}`)
              }}
              onMessageFeedback={async (messageId, helpful) => {
                const id = requestIdRef.current
                if (!id) return
                try {
                  await apiRequest(
                    `/api/v1/requests/${id}/messages/${messageId}/feedback`,
                    {
                      method: 'POST',
                      body: JSON.stringify({
                        helpful,
                        reason: helpful ? undefined : 'unhelpful_response',
                      }),
                    },
                  )
                } catch {
                  // Non-blocking for the requester.
                }
              }}
            />
          </ErrorBoundary>
        </div>

        <div
          className={`min-h-0 min-w-0 overflow-hidden ${
            mobilePane === 'summary' ? 'block' : 'hidden'
          } lg:block`}
        >
          <ErrorBoundary title="Requirement summary hit a rendering error.">
            <RequirementSummary
              fields={fields}
              projectValues={projectValues}
              flows={flows}
              completenessPercent={data?.request.completenessPercent ?? 0}
              missingCount={missingCount}
              saving={saving}
              saveLabel={saveLabel}
              canSubmit={canSubmit}
              intakeReadiness={intakeReadiness}
              onEditFullForm={() => setFullFormOpen(true)}
              onReviewSubmit={() => {
                if (data) navigate(`/requests/${data.request.id}`)
              }}
            />
          </ErrorBoundary>
        </div>
      </div>

      {fullFormOpen ? (
        <div className="fixed inset-0 z-40 flex items-stretch justify-end bg-slate-900/35">
          <button
            type="button"
            className="h-full flex-1 cursor-default"
            aria-label="Close full form"
            onClick={() => setFullFormOpen(false)}
          />
          <aside className="flex h-full w-full max-w-3xl flex-col border-l border-of-border bg-of-surface shadow-of-panel">
            <div className="flex items-center justify-between gap-3 border-b border-of-border px-5 py-4">
              <div className="min-w-0">
                <p className="text-sm font-semibold text-of-ink">
                  Edit full intake form
                </p>
                <p className="text-xs text-of-ink-muted">
                  Changes sync with the conversation and requirement summary.
                </p>
              </div>
              <SecondaryButton
                type="button"
                onClick={() => setFullFormOpen(false)}
              >
                Close
              </SecondaryButton>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
              <IntakeForm
                fields={fields}
                projectValues={projectValues}
                flows={flows}
                completenessPercent={data?.request.completenessPercent ?? 0}
                missingCount={missingCount}
                saving={saving}
                highlightedKeys={highlightedKeys}
                onSaveProject={saveProject}
                onAddFlow={addFlow}
                onUpdateFlow={updateFlow}
                onDeleteFlow={deleteFlow}
              />
            </div>
          </aside>
        </div>
      ) : null}
    </div>
  )
}
