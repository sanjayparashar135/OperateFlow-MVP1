import { useEffect, useMemo, useState } from 'react'
import { Settings2 } from 'lucide-react'
import { PageHeader } from '../../components/layout/PageHeader'
import { AgentSelect } from '../../components/admin/AgentSelect'
import { Panel, PanelHeader } from '../../components/ui/Panel'
import { Badge } from '../../components/ui/Badge'
import { EmptyState } from '../../components/ui/EmptyState'
import { ConfirmDialog } from '../../components/ui/ConfirmDialog'
import {
  DangerButton,
  FieldLabel,
  PrimaryButton,
  SecondaryButton,
  TextInput,
  TextSelect,
} from '../../components/ui/Field'
import { apiRequest, ApiError } from '../../lib/api'
import {
  agentLabel,
  debugCaptureLabel,
  versionStatusLabel,
  versionStatusTone,
} from '../../lib/admin-display'

interface ConfigVersion {
  id: string
  agentId: string
  version: string
  model: string
  reasoningEffort: string
  maxOutputTokens: number
  status: string
  description: string
}

export function AdminConfigPage() {
  const [configs, setConfigs] = useState<ConfigVersion[]>([])
  const [agentId, setAgentId] = useState('intelligent_intake')
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [version, setVersion] = useState('config-v2-candidate')
  const [model, setModel] = useState('gpt-6.2-sol')
  const [reasoningEffort, setReasoningEffort] = useState('low')
  const [maxOutputTokens, setMaxOutputTokens] = useState(1800)
  const [error, setError] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [debugMode, setDebugMode] = useState<'disabled' | 'enabled'>('disabled')
  const [retentionDays, setRetentionDays] = useState(14)
  const [clearConfirmOpen, setClearConfirmOpen] = useState(false)
  const [clearBusy, setClearBusy] = useState(false)
  const [showCandidateForm, setShowCandidateForm] = useState(false)

  async function refresh() {
    const [configData, debugData] = await Promise.all([
      apiRequest<{ configs: ConfigVersion[] }>(
        `/api/v1/admin/ai/configs?agentId=${agentId}`,
      ),
      apiRequest<{
        settings: { mode: 'disabled' | 'enabled'; retentionDays: number }
      }>('/api/v1/admin/ai/debug/settings'),
    ])
    setConfigs(configData.configs)
    setDebugMode(debugData.settings.mode)
    setRetentionDays(debugData.settings.retentionDays)
    const published = configData.configs.find((c) => c.status === 'PUBLISHED')
    setSelectedId(published?.id ?? configData.configs[0]?.id ?? null)
    if (published) {
      setModel(published.model)
      setReasoningEffort(published.reasoningEffort)
      setMaxOutputTokens(published.maxOutputTokens)
      setVersion(`${published.version}-candidate`)
    }
  }

  useEffect(() => {
    void refresh().catch((err) =>
      setError(
        err instanceof ApiError ? err.message : 'Unable to load configuration',
      ),
    )
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [agentId])

  const published = useMemo(
    () => configs.find((c) => c.status === 'PUBLISHED') ?? null,
    [configs],
  )

  const selected = useMemo(
    () => configs.find((c) => c.id === selectedId) ?? null,
    [configs, selectedId],
  )

  async function createCandidate() {
    setError(null)
    try {
      await apiRequest('/api/v1/admin/ai/configs/candidates', {
        method: 'POST',
        body: JSON.stringify({
          agentId,
          version,
          model,
          reasoningEffort,
          maxOutputTokens,
          description: 'Administrator candidate configuration',
        }),
      })
      setMessage('Candidate configuration created')
      setShowCandidateForm(false)
      await refresh()
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : 'Unable to create config',
      )
    }
  }

  async function publish(id: string) {
    setError(null)
    try {
      await apiRequest(`/api/v1/admin/ai/configs/${id}/publish`, {
        method: 'POST',
        body: JSON.stringify({}),
      })
      setMessage('Configuration published')
      await refresh()
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Publish failed')
    }
  }

  async function rollback(id: string) {
    setError(null)
    try {
      await apiRequest(`/api/v1/admin/ai/configs/${id}/rollback`, {
        method: 'POST',
        body: JSON.stringify({ reason: 'Administrator rollback' }),
      })
      setMessage('Configuration rolled back')
      await refresh()
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Rollback failed')
    }
  }

  async function clearDebugRecords() {
    setClearBusy(true)
    setError(null)
    try {
      await apiRequest('/api/v1/admin/ai/debug/clear', {
        method: 'POST',
        body: JSON.stringify({}),
      })
      setMessage('Debug captures cleared')
      setClearConfirmOpen(false)
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Clear failed')
    } finally {
      setClearBusy(false)
    }
  }

  return (
    <div className="of-page space-y-5">
      <PageHeader description="Manage model settings for agents. API keys are never exposed in this interface." />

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
            title="Active configuration"
            description={`${agentLabel(agentId)} · published model settings`}
            action={
              <Badge tone={versionStatusTone(published.status)}>
                {versionStatusLabel(published.status)}
              </Badge>
            }
          />
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <p className="m-0 text-xs text-of-ink-muted">Version</p>
              <p className="mt-1 m-0 text-base font-semibold text-of-ink">
                {published.version}
              </p>
            </div>
            <div>
              <p className="m-0 text-xs text-of-ink-muted">Model</p>
              <p className="mt-1 m-0 text-base font-semibold text-of-ink">
                {published.model}
              </p>
            </div>
            <div>
              <p className="m-0 text-xs text-of-ink-muted">Reasoning effort</p>
              <p className="mt-1 m-0 text-base font-semibold text-of-ink">
                {published.reasoningEffort}
              </p>
            </div>
            <div>
              <p className="m-0 text-xs text-of-ink-muted">Max output tokens</p>
              <p className="mt-1 m-0 text-base font-semibold text-of-ink">
                {published.maxOutputTokens}
              </p>
            </div>
          </div>
        </Panel>
      ) : null}

      <div className="grid gap-4 xl:grid-cols-[280px_minmax(0,1fr)]">
        <Panel>
          <PanelHeader
            title="Version history"
            description="Published, candidate, and archived configurations."
          />
          {configs.length === 0 ? (
            <EmptyState
              icon={Settings2}
              title="No configurations"
              description="Model configuration versions for this agent will appear here."
            />
          ) : (
            <ul className="m-0 list-none space-y-2 p-0">
              {configs.map((config) => {
                const archived = config.status === 'ARCHIVED'
                return (
                  <li key={config.id}>
                    <button
                      type="button"
                      className={`w-full rounded-lg border px-3 py-2 text-left text-sm ${
                        selectedId === config.id
                          ? 'border-of-primary bg-of-primary-soft'
                          : archived
                            ? 'border-of-border/60 bg-of-canvas/60 opacity-75'
                            : 'border-of-border'
                      }`}
                      onClick={() => {
                        setSelectedId(config.id)
                        setShowCandidateForm(false)
                      }}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-medium text-of-ink">
                          {config.version}
                        </span>
                        <Badge tone={versionStatusTone(config.status)}>
                          {versionStatusLabel(config.status)}
                        </Badge>
                      </div>
                      <p className="mt-1 m-0 text-[11px] text-of-ink-muted">
                        {config.model} · {config.reasoningEffort} ·{' '}
                        {config.maxOutputTokens} tokens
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
              showCandidateForm
                ? 'Candidate configuration'
                : selected
                  ? selected.version
                  : 'Configuration detail'
            }
            action={
              selected && !showCandidateForm ? (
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
                  <SecondaryButton
                    type="button"
                    onClick={() => {
                      if (selected) {
                        setModel(selected.model)
                        setReasoningEffort(selected.reasoningEffort)
                        setMaxOutputTokens(selected.maxOutputTokens)
                        setVersion(`${selected.version}-candidate`)
                      }
                      setShowCandidateForm(true)
                    }}
                  >
                    New candidate
                  </SecondaryButton>
                </div>
              ) : showCandidateForm ? (
                <SecondaryButton
                  type="button"
                  onClick={() => setShowCandidateForm(false)}
                >
                  Cancel
                </SecondaryButton>
              ) : null
            }
          />

          {showCandidateForm ? (
            <div className="space-y-3">
              <div>
                <FieldLabel htmlFor="cfg-version">Version id</FieldLabel>
                <TextInput
                  id="cfg-version"
                  value={version}
                  onChange={(e) => setVersion(e.target.value)}
                  placeholder="version"
                />
              </div>
              <div>
                <FieldLabel htmlFor="cfg-model">Model</FieldLabel>
                <TextInput
                  id="cfg-model"
                  value={model}
                  onChange={(e) => setModel(e.target.value)}
                />
              </div>
              <div>
                <FieldLabel htmlFor="cfg-reasoning">Reasoning effort</FieldLabel>
                <TextSelect
                  id="cfg-reasoning"
                  value={reasoningEffort}
                  onChange={(e) => setReasoningEffort(e.target.value)}
                >
                  <option value="none">None</option>
                  <option value="low">Low</option>
                  <option value="medium">Medium</option>
                  <option value="high">High</option>
                </TextSelect>
              </div>
              <div>
                <FieldLabel htmlFor="cfg-tokens">Max output tokens</FieldLabel>
                <TextInput
                  id="cfg-tokens"
                  type="number"
                  value={maxOutputTokens}
                  onChange={(e) => setMaxOutputTokens(Number(e.target.value))}
                />
              </div>
              <PrimaryButton type="button" onClick={() => void createCandidate()}>
                Save candidate configuration
              </PrimaryButton>
            </div>
          ) : selected ? (
            <div className="space-y-3 text-sm">
              <dl className="grid gap-3 sm:grid-cols-2">
                <div>
                  <dt className="text-of-ink-muted">Status</dt>
                  <dd className="mt-0.5">
                    <Badge tone={versionStatusTone(selected.status)}>
                      {versionStatusLabel(selected.status)}
                    </Badge>
                  </dd>
                </div>
                <div>
                  <dt className="text-of-ink-muted">Model</dt>
                  <dd className="mt-0.5 font-medium text-of-ink">
                    {selected.model}
                  </dd>
                </div>
                <div>
                  <dt className="text-of-ink-muted">Reasoning effort</dt>
                  <dd className="mt-0.5 font-medium text-of-ink">
                    {selected.reasoningEffort}
                  </dd>
                </div>
                <div>
                  <dt className="text-of-ink-muted">Max output tokens</dt>
                  <dd className="mt-0.5 font-medium text-of-ink">
                    {selected.maxOutputTokens}
                  </dd>
                </div>
              </dl>
              {selected.description ? (
                <p className="m-0 text-of-ink-secondary">{selected.description}</p>
              ) : null}
              {selected.status === 'PUBLISHED' ? (
                <p className="m-0 text-xs text-of-ink-muted">
                  Rollback is available on archived versions only — not on the
                  currently published configuration.
                </p>
              ) : null}
            </div>
          ) : (
            <EmptyState
              icon={Settings2}
              title="Select a configuration"
              description="Choose a version to inspect, publish, or roll back."
            />
          )}
        </Panel>
      </div>

      <Panel className="border-dashed">
        <PanelHeader
          title="Debug capture administration"
          description="Secondary controls for capture retention. Clearing records is destructive and requires confirmation."
        />
        <div className="flex flex-wrap items-end gap-3">
          <div>
            <FieldLabel htmlFor="debugMode">Capture mode</FieldLabel>
            <TextSelect
              id="debugMode"
              value={debugMode}
              onChange={(e) =>
                setDebugMode(e.target.value as 'disabled' | 'enabled')
              }
            >
              <option value="disabled">Disabled</option>
              <option value="enabled">Enabled</option>
            </TextSelect>
          </div>
          <div>
            <FieldLabel htmlFor="retention">Retention days</FieldLabel>
            <TextInput
              id="retention"
              type="number"
              value={retentionDays}
              onChange={(e) => setRetentionDays(Number(e.target.value))}
            />
          </div>
          <PrimaryButton
            type="button"
            onClick={() =>
              void apiRequest('/api/v1/admin/ai/debug/settings', {
                method: 'PUT',
                body: JSON.stringify({ mode: debugMode, retentionDays }),
              })
                .then(() => setMessage('Debug capture settings updated'))
                .catch((err) =>
                  setError(
                    err instanceof ApiError ? err.message : 'Update failed',
                  ),
                )
            }
          >
            Save capture settings
          </PrimaryButton>
          <DangerButton
            type="button"
            onClick={() => setClearConfirmOpen(true)}
          >
            Clear debug records
          </DangerButton>
        </div>
        <p className="mt-3 m-0 text-xs text-of-ink-muted">
          Current mode: {debugCaptureLabel(debugMode)}. Captures may be redacted.
          API keys are never returned by these endpoints.
        </p>
      </Panel>

      <ConfirmDialog
        open={clearConfirmOpen}
        title="Clear debug records?"
        message="This permanently deletes stored debug captures according to server policy. This cannot be undone from the UI."
        confirmLabel="Clear debug records"
        destructive
        busy={clearBusy}
        onConfirm={() => void clearDebugRecords()}
        onCancel={() => setClearConfirmOpen(false)}
      />
    </div>
  )
}
