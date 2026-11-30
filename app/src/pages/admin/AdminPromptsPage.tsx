import { useEffect, useMemo, useState } from 'react'
import { FileText } from 'lucide-react'
import { PageHeader } from '../../components/layout/PageHeader'
import { AgentSelect } from '../../components/admin/AgentSelect'
import { Panel, PanelHeader } from '../../components/ui/Panel'
import { Badge } from '../../components/ui/Badge'
import { EmptyState } from '../../components/ui/EmptyState'
import {
  DangerButton,
  FieldLabel,
  PrimaryButton,
  SecondaryButton,
  TextInput,
  TextTextarea,
} from '../../components/ui/Field'
import { apiRequest, ApiError } from '../../lib/api'
import { formatDateTime } from '../../lib/format'
import {
  agentLabel,
  versionStatusLabel,
  versionStatusTone,
} from '../../lib/admin-display'

interface PromptVersion {
  id: string
  agentId: string
  version: string
  content: string
  description: string
  changeRationale: string
  status: string
  publishedAt: string | null
  createdAt: string
}

export function AdminPromptsPage() {
  const [prompts, setPrompts] = useState<PromptVersion[]>([])
  const [agentId, setAgentId] = useState('intelligent_intake')
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [candidateVersion, setCandidateVersion] = useState('')
  const [candidateContent, setCandidateContent] = useState('')
  const [rationale, setRationale] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [editorMode, setEditorMode] = useState<'view' | 'candidate'>('view')
  const [compareOpen, setCompareOpen] = useState(false)

  async function refresh() {
    const data = await apiRequest<{ prompts: PromptVersion[] }>(
      `/api/v1/admin/ai/prompts?agentId=${agentId}`,
    )
    setPrompts(data.prompts)
    const published = data.prompts.find((p) => p.status === 'PUBLISHED')
    setSelectedId(published?.id ?? data.prompts[0]?.id ?? null)
    if (published) {
      setCandidateContent(published.content)
      setCandidateVersion(`${published.version}-candidate`)
    }
    setEditorMode('view')
  }

  useEffect(() => {
    void refresh().catch((err) =>
      setError(err instanceof ApiError ? err.message : 'Unable to load prompts'),
    )
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [agentId])

  const published = useMemo(
    () => prompts.find((p) => p.status === 'PUBLISHED') ?? null,
    [prompts],
  )

  const selected = useMemo(
    () => prompts.find((p) => p.id === selectedId) ?? null,
    [prompts, selectedId],
  )

  async function createCandidate() {
    setError(null)
    setMessage(null)
    try {
      await apiRequest('/api/v1/admin/ai/prompts/candidates', {
        method: 'POST',
        body: JSON.stringify({
          agentId,
          version: candidateVersion,
          content: candidateContent,
          changeRationale: rationale,
          fromVersionId: selected?.id,
          description: 'Administrator candidate prompt',
        }),
      })
      setMessage('Candidate prompt created')
      setEditorMode('view')
      await refresh()
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to create candidate')
    }
  }

  async function publish(id: string) {
    setError(null)
    try {
      await apiRequest(`/api/v1/admin/ai/prompts/${id}/publish`, {
        method: 'POST',
        body: JSON.stringify({}),
      })
      setMessage('Prompt published')
      await refresh()
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Publish failed')
    }
  }

  async function rollback(id: string) {
    setError(null)
    try {
      await apiRequest(`/api/v1/admin/ai/prompts/${id}/rollback`, {
        method: 'POST',
        body: JSON.stringify({ reason: 'Administrator rollback' }),
      })
      setMessage('Prompt rolled back')
      await refresh()
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Rollback failed')
    }
  }

  function startCandidateFrom(prompt: PromptVersion) {
    setSelectedId(prompt.id)
    setCandidateContent(prompt.content)
    setCandidateVersion(`${prompt.version}-candidate`)
    setRationale('')
    setEditorMode('candidate')
  }

  return (
    <div className="of-page space-y-5">
      <PageHeader description="Versioned runtime prompts. Published versions are immutable; candidates are edited explicitly before publish." />

      {error ? (
        <p className="text-sm text-of-danger" role="alert">
          {error}
        </p>
      ) : null}
      {message ? (
        <p className="text-sm text-emerald-700" role="status">
          {message}
        </p>
      ) : null}

      <Panel>
        <AgentSelect value={agentId} onChange={setAgentId} />
      </Panel>

      {published ? (
        <Panel className="border-of-primary/25 bg-of-primary-soft/20">
          <PanelHeader
            title="Currently published"
            description={`${agentLabel(agentId)} · active runtime prompt`}
            action={
              <Badge tone={versionStatusTone(published.status)}>
                {versionStatusLabel(published.status)}
              </Badge>
            }
          />
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div>
              <p className="m-0 text-lg font-semibold text-of-ink">
                {published.version}
              </p>
              <p className="mt-1 m-0 text-xs text-of-ink-muted">
                Published{' '}
                {published.publishedAt
                  ? formatDateTime(published.publishedAt)
                  : formatDateTime(published.createdAt)}
              </p>
            </div>
            <SecondaryButton
              type="button"
              className="!px-3 !py-1.5 text-xs"
              onClick={() => startCandidateFrom(published)}
            >
              Create candidate from published
            </SecondaryButton>
          </div>
          <pre className="mt-3 max-h-40 overflow-auto rounded-lg bg-of-surface p-3 text-xs text-of-ink">
            {published.content}
          </pre>
        </Panel>
      ) : null}

      <div className="grid gap-4 xl:grid-cols-[280px_minmax(0,1fr)]">
        <Panel>
          <PanelHeader
            title="Version history"
            description="Published, candidate, and archived. Archived versions are secondary."
          />
          {prompts.length === 0 ? (
            <EmptyState
              icon={FileText}
              title="No prompt versions"
              description="Prompt versions for this agent will appear here."
            />
          ) : (
            <ul className="m-0 list-none space-y-2 p-0">
              {prompts.map((prompt) => {
                const archived = prompt.status === 'ARCHIVED'
                return (
                  <li key={prompt.id}>
                    <button
                      type="button"
                      className={`w-full rounded-lg border px-3 py-2 text-left text-sm ${
                        selectedId === prompt.id
                          ? 'border-of-primary bg-of-primary-soft'
                          : archived
                            ? 'border-of-border/60 bg-of-canvas/60 opacity-75'
                            : 'border-of-border'
                      }`}
                      onClick={() => {
                        setSelectedId(prompt.id)
                        setEditorMode('view')
                        setCandidateContent(prompt.content)
                        setCandidateVersion(`${prompt.version}-candidate`)
                      }}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-medium text-of-ink">
                          {prompt.version}
                        </span>
                        <Badge tone={versionStatusTone(prompt.status)}>
                          {versionStatusLabel(prompt.status)}
                        </Badge>
                      </div>
                      <p className="mt-1 m-0 text-[11px] text-of-ink-muted">
                        {formatDateTime(prompt.createdAt)}
                      </p>
                    </button>
                  </li>
                )
              })}
            </ul>
          )}
        </Panel>

        <Panel>
          <PanelHeader
            title={
              editorMode === 'candidate'
                ? 'Candidate editor'
                : selected
                  ? selected.version
                  : 'Prompt detail'
            }
            action={
              selected && editorMode === 'view' ? (
                <div className="flex flex-wrap gap-2">
                  {selected.status === 'DRAFT' ? (
                    <PrimaryButton
                      type="button"
                      onClick={() => void publish(selected.id)}
                    >
                      Publish
                    </PrimaryButton>
                  ) : null}
                  {selected.status === 'ARCHIVED' ? (
                    <DangerButton
                      type="button"
                      onClick={() => void rollback(selected.id)}
                    >
                      Roll back to this
                    </DangerButton>
                  ) : null}
                  {selected.status !== 'DRAFT' ? (
                    <SecondaryButton
                      type="button"
                      onClick={() => startCandidateFrom(selected)}
                    >
                      New candidate
                    </SecondaryButton>
                  ) : (
                    <SecondaryButton
                      type="button"
                      onClick={() => {
                        setCandidateContent(selected.content)
                        setCandidateVersion(selected.version)
                        setEditorMode('candidate')
                      }}
                    >
                      Edit as candidate form
                    </SecondaryButton>
                  )}
                  {published && selected.id !== published.id ? (
                    <SecondaryButton
                      type="button"
                      className="!px-3 !py-1.5 text-xs"
                      onClick={() => setCompareOpen((open) => !open)}
                    >
                      {compareOpen ? 'Hide comparison' : 'Compare to published'}
                    </SecondaryButton>
                  ) : null}
                </div>
              ) : editorMode === 'candidate' ? (
                <SecondaryButton
                  type="button"
                  onClick={() => setEditorMode('view')}
                >
                  Cancel editor
                </SecondaryButton>
              ) : null
            }
          />

          {editorMode === 'candidate' ? (
            <div className="space-y-3">
              <p className="m-0 text-xs text-of-ink-muted">
                One editor area for candidate creation. Published history remains
                immutable.
              </p>
              <div>
                <FieldLabel htmlFor="candidate-version">
                  Candidate version id
                </FieldLabel>
                <TextInput
                  id="candidate-version"
                  value={candidateVersion}
                  onChange={(e) => setCandidateVersion(e.target.value)}
                  placeholder="candidate version id"
                />
              </div>
              <div>
                <FieldLabel htmlFor="candidate-rationale">
                  Change rationale
                </FieldLabel>
                <TextInput
                  id="candidate-rationale"
                  value={rationale}
                  onChange={(e) => setRationale(e.target.value)}
                  placeholder="Why this change"
                />
              </div>
              {published ? (
                <label className="flex items-center gap-2 text-sm text-of-ink-secondary">
                  <input
                    type="checkbox"
                    checked={compareOpen}
                    onChange={(e) => setCompareOpen(e.target.checked)}
                  />
                  Show published side-by-side while editing
                </label>
              ) : null}
              {compareOpen && published ? (
                <div className="grid gap-3 lg:grid-cols-2">
                  <div>
                    <p className="mb-1 m-0 text-xs font-semibold uppercase tracking-wide text-of-ink-muted">
                      Published ({published.version})
                    </p>
                    <pre className="max-h-[28rem] overflow-auto rounded-lg bg-of-canvas p-3 text-xs">
                      {published.content}
                    </pre>
                  </div>
                  <div>
                    <FieldLabel htmlFor="candidate-content">Candidate</FieldLabel>
                    <TextTextarea
                      id="candidate-content"
                      rows={18}
                      value={candidateContent}
                      onChange={(e) => setCandidateContent(e.target.value)}
                    />
                  </div>
                </div>
              ) : (
                <div>
                  <FieldLabel htmlFor="candidate-content">
                    Candidate content
                  </FieldLabel>
                  <TextTextarea
                    id="candidate-content"
                    rows={16}
                    value={candidateContent}
                    onChange={(e) => setCandidateContent(e.target.value)}
                  />
                </div>
              )}
              <PrimaryButton type="button" onClick={() => void createCandidate()}>
                Save candidate
              </PrimaryButton>
            </div>
          ) : selected ? (
            <div className="space-y-3">
              {selected.changeRationale ? (
                <p className="m-0 text-sm text-of-ink-secondary">
                  Rationale: {selected.changeRationale}
                </p>
              ) : null}
              {compareOpen && published && selected.id !== published.id ? (
                <div className="grid gap-3 lg:grid-cols-2">
                  <div>
                    <p className="mb-1 m-0 text-xs font-semibold uppercase tracking-wide text-of-ink-muted">
                      Published ({published.version})
                    </p>
                    <pre className="max-h-80 overflow-auto rounded-lg bg-of-canvas p-3 text-xs">
                      {published.content}
                    </pre>
                  </div>
                  <div>
                    <p className="mb-1 m-0 text-xs font-semibold uppercase tracking-wide text-of-ink-muted">
                      Selected ({selected.version})
                    </p>
                    <pre className="max-h-80 overflow-auto rounded-lg bg-of-canvas p-3 text-xs">
                      {selected.content}
                    </pre>
                  </div>
                </div>
              ) : (
                <pre className="max-h-[28rem] overflow-auto rounded-lg bg-of-canvas p-3 text-xs">
                  {selected.content}
                </pre>
              )}
              {selected.status === 'PUBLISHED' ? (
                <p className="m-0 text-xs text-of-ink-muted">
                  Rollback is available on archived versions only — not on the
                  currently published prompt.
                </p>
              ) : null}
            </div>
          ) : (
            <EmptyState
              icon={FileText}
              title="Select a version"
              description="Choose a prompt version to inspect or create a candidate."
            />
          )}
        </Panel>
      </div>
    </div>
  )
}
