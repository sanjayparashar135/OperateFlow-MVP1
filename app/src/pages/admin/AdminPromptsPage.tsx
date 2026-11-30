import { useEffect, useMemo, useState } from 'react'
import { PageHeader } from '../../components/layout/PageHeader'
import { Panel, PanelHeader } from '../../components/ui/Panel'
import { Badge } from '../../components/ui/Badge'
import {
  FieldLabel,
  PrimaryButton,
  TextInput,
  TextSelect,
  TextTextarea,
} from '../../components/ui/Field'
import { apiRequest, ApiError } from '../../lib/api'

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
  }

  useEffect(() => {
    void refresh().catch((err) =>
      setError(err instanceof ApiError ? err.message : 'Unable to load prompts'),
    )
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [agentId])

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
      await refresh()
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to create candidate')
    }
  }

  async function publish(id: string) {
    await apiRequest(`/api/v1/admin/ai/prompts/${id}/publish`, {
      method: 'POST',
      body: JSON.stringify({}),
    })
    setMessage('Prompt published')
    await refresh()
  }

  async function rollback(id: string) {
    await apiRequest(`/api/v1/admin/ai/prompts/${id}/rollback`, {
      method: 'POST',
      body: JSON.stringify({ reason: 'Administrator rollback' }),
    })
    setMessage('Prompt rolled back')
    await refresh()
  }

  return (
    <div className="space-y-4">
      <PageHeader description="Versioned runtime prompts. Published versions are immutable." />
      {error ? <p className="text-sm text-red-700">{error}</p> : null}
      {message ? <p className="text-sm text-emerald-700">{message}</p> : null}

      <Panel>
        <div className="max-w-sm">
          <FieldLabel htmlFor="agent">Agent</FieldLabel>
          <TextSelect
            id="agent"
            value={agentId}
            onChange={(e) => setAgentId(e.target.value)}
          >
            <option value="intelligent_intake">IntelligentIntakeAgent</option>
            <option value="intent_classification">IntentClassificationAgent</option>
            <option value="estimation_analysis">
              EstimationAnalysisAgent (legacy)
            </option>
            <option value="request_assessment">RequestAssessmentAgent</option>
          </TextSelect>
        </div>
      </Panel>

      <div className="grid gap-4 xl:grid-cols-[280px_minmax(0,1fr)]">
        <Panel>
          <PanelHeader title="Versions" />
          <ul className="m-0 list-none space-y-2 p-0">
            {prompts.map((prompt) => (
              <li key={prompt.id}>
                <button
                  type="button"
                  className={`w-full rounded-lg border px-3 py-2 text-left text-sm ${
                    selectedId === prompt.id
                      ? 'border-of-primary bg-of-primary-soft'
                      : 'border-of-border'
                  }`}
                  onClick={() => {
                    setSelectedId(prompt.id)
                    setCandidateContent(prompt.content)
                    setCandidateVersion(`${prompt.version}-candidate`)
                  }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium">{prompt.version}</span>
                    <Badge tone={prompt.status === 'PUBLISHED' ? 'success' : 'neutral'}>
                      {prompt.status}
                    </Badge>
                  </div>
                </button>
              </li>
            ))}
          </ul>
        </Panel>

        <Panel>
          <PanelHeader
            title={selected ? selected.version : 'Prompt editor'}
            action={
              selected ? (
                <div className="flex gap-2">
                  {selected.status === 'DRAFT' ? (
                    <PrimaryButton type="button" onClick={() => void publish(selected.id)}>
                      Publish
                    </PrimaryButton>
                  ) : null}
                  {selected.status === 'ARCHIVED' || selected.status === 'PUBLISHED' ? (
                    <PrimaryButton type="button" onClick={() => void rollback(selected.id)}>
                      Roll back to this
                    </PrimaryButton>
                  ) : null}
                </div>
              ) : null
            }
          />
          {selected ? (
            <pre className="max-h-72 overflow-auto rounded-lg bg-of-canvas p-3 text-xs">
              {selected.content}
            </pre>
          ) : null}

          <div className="mt-4 space-y-3 border-t border-of-border pt-4">
            <p className="m-0 text-sm font-semibold">Create candidate from selected</p>
            <TextInput
              value={candidateVersion}
              onChange={(e) => setCandidateVersion(e.target.value)}
              placeholder="candidate version id"
            />
            <TextInput
              value={rationale}
              onChange={(e) => setRationale(e.target.value)}
              placeholder="Change rationale"
            />
            <TextTextarea
              rows={12}
              value={candidateContent}
              onChange={(e) => setCandidateContent(e.target.value)}
            />
            <PrimaryButton type="button" onClick={() => void createCandidate()}>
              Save candidate
            </PrimaryButton>
          </div>
        </Panel>
      </div>
    </div>
  )
}
