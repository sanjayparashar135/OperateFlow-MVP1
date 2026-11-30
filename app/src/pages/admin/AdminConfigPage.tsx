import { useEffect, useState } from 'react'
import { PageHeader } from '../../components/layout/PageHeader'
import { Panel, PanelHeader } from '../../components/ui/Panel'
import { Badge } from '../../components/ui/Badge'
import {
  FieldLabel,
  PrimaryButton,
  TextInput,
  TextSelect,
} from '../../components/ui/Field'
import { apiRequest, ApiError } from '../../lib/api'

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
  const [version, setVersion] = useState('config-v2-candidate')
  const [model, setModel] = useState('gpt-6.2-sol')
  const [reasoningEffort, setReasoningEffort] = useState('low')
  const [maxOutputTokens, setMaxOutputTokens] = useState(1800)
  const [error, setError] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [debugMode, setDebugMode] = useState<'disabled' | 'enabled'>('disabled')
  const [retentionDays, setRetentionDays] = useState(14)

  async function refresh() {
    const [configData, debugData] = await Promise.all([
      apiRequest<{ configs: ConfigVersion[] }>(
        `/api/v1/admin/ai/configs?agentId=${agentId}`,
      ),
      apiRequest<{ settings: { mode: 'disabled' | 'enabled'; retentionDays: number } }>(
        '/api/v1/admin/ai/debug/settings',
      ),
    ])
    setConfigs(configData.configs)
    setDebugMode(debugData.settings.mode)
    setRetentionDays(debugData.settings.retentionDays)
    const published = configData.configs.find((c) => c.status === 'PUBLISHED')
    if (published) {
      setModel(published.model)
      setReasoningEffort(published.reasoningEffort)
      setMaxOutputTokens(published.maxOutputTokens)
    }
  }

  useEffect(() => {
    void refresh().catch((err) =>
      setError(err instanceof ApiError ? err.message : 'Unable to load configuration'),
    )
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [agentId])

  return (
    <div className="space-y-4">
      <PageHeader description="Manage model settings and debug capture controls. API keys are never exposed." />
      {error ? <p className="text-sm text-red-700">{error}</p> : null}
      {message ? <p className="text-sm text-emerald-700">{message}</p> : null}

      <Panel>
        <PanelHeader title="Debug capture" />
        <div className="flex flex-wrap items-end gap-3">
          <div>
            <FieldLabel htmlFor="debugMode">Mode</FieldLabel>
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
                  setError(err instanceof ApiError ? err.message : 'Update failed'),
                )
            }
          >
            Save capture settings
          </PrimaryButton>
          <PrimaryButton
            type="button"
            onClick={() =>
              void apiRequest('/api/v1/admin/ai/debug/clear', {
                method: 'POST',
                body: JSON.stringify({}),
              }).then(() => setMessage('Debug captures cleared'))
            }
          >
            Clear debug records
          </PrimaryButton>
        </div>
      </Panel>

      <Panel>
        <PanelHeader title="Model configuration versions" />
        <div className="mb-3 max-w-sm">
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
        <ul className="m-0 mb-4 list-none space-y-2 p-0">
          {configs.map((config) => (
            <li
              key={config.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-of-border px-3 py-2 text-sm"
            >
              <span>
                {config.version}: {config.model} / {config.reasoningEffort} /{' '}
                {config.maxOutputTokens} tokens
              </span>
              <div className="flex items-center gap-2">
                <Badge tone={config.status === 'PUBLISHED' ? 'success' : 'neutral'}>
                  {config.status}
                </Badge>
                {config.status === 'DRAFT' ? (
                  <button
                    type="button"
                    className="text-of-primary underline"
                    onClick={() =>
                      void apiRequest(`/api/v1/admin/ai/configs/${config.id}/publish`, {
                        method: 'POST',
                        body: JSON.stringify({}),
                      }).then(async () => {
                        setMessage('Configuration published')
                        await refresh()
                      })
                    }
                  >
                    Publish
                  </button>
                ) : null}
                {config.status !== 'DRAFT' ? (
                  <button
                    type="button"
                    className="text-of-primary underline"
                    onClick={() =>
                      void apiRequest(`/api/v1/admin/ai/configs/${config.id}/rollback`, {
                        method: 'POST',
                        body: JSON.stringify({ reason: 'Administrator rollback' }),
                      }).then(async () => {
                        setMessage('Configuration rolled back')
                        await refresh()
                      })
                    }
                  >
                    Roll back
                  </button>
                ) : null}
              </div>
            </li>
          ))}
        </ul>

        <div className="grid gap-3 md:grid-cols-2">
          <TextInput
            value={version}
            onChange={(e) => setVersion(e.target.value)}
            placeholder="version"
          />
          <TextInput value={model} onChange={(e) => setModel(e.target.value)} />
          <TextSelect
            value={reasoningEffort}
            onChange={(e) => setReasoningEffort(e.target.value)}
          >
            <option value="none">none</option>
            <option value="low">low</option>
            <option value="medium">medium</option>
            <option value="high">high</option>
          </TextSelect>
          <TextInput
            type="number"
            value={maxOutputTokens}
            onChange={(e) => setMaxOutputTokens(Number(e.target.value))}
          />
        </div>
        <div className="mt-3">
          <PrimaryButton
            type="button"
            onClick={() =>
              void apiRequest('/api/v1/admin/ai/configs/candidates', {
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
                .then(async () => {
                  setMessage('Candidate configuration created')
                  await refresh()
                })
                .catch((err) =>
                  setError(
                    err instanceof ApiError ? err.message : 'Unable to create config',
                  ),
                )
            }
          >
            Create candidate configuration
          </PrimaryButton>
        </div>
      </Panel>
    </div>
  )
}
