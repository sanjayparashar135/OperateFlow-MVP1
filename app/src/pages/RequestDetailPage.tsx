import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { PageHeader } from '../components/layout/PageHeader'
import { Badge } from '../components/ui/Badge'
import { Panel, PanelHeader } from '../components/ui/Panel'
import { PrimaryButton } from '../components/ui/Field'
import { apiRequest, ApiError } from '../lib/api'

export function RequestDetailPage() {
  const { requestId } = useParams()
  const [data, setData] = useState<{
    request: {
      id: string
      publicId: string
      completenessPercent: number
      projectValues: Record<string, unknown>
      flows: Array<{
        flowKey: string
        name: string
        platform: string
        requestType: string
        values: Record<string, unknown>
      }>
      templateVersion: number
    }
    completeness: { missing: Array<{ fieldKey: string; scope: string }> }
  } | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!requestId) return
    void apiRequest<typeof data>(`/api/v1/requests/${requestId}`)
      .then((payload) => setData(payload))
      .catch((err) =>
        setError(err instanceof ApiError ? err.message : 'Failed to load'),
      )
  }, [requestId])

  if (error) {
    return (
      <Panel>
        <p className="text-sm text-rose-700">{error}</p>
      </Panel>
    )
  }

  if (!data) {
    return <p className="text-sm text-of-ink-muted">Loading request…</p>
  }

  const { request, completeness } = data

  return (
    <div className="mx-auto w-full max-w-5xl space-y-6">
      <PageHeader
        title={request.publicId}
        description={`Draft review · Template v${request.templateVersion}`}
      />

      <div className="flex flex-wrap items-center gap-3">
        <Badge
          tone={request.completenessPercent === 100 ? 'success' : 'primary'}
        >
          {request.completenessPercent}% complete
        </Badge>
        <Link to={`/intake/${request.id}`}>
          <PrimaryButton>Resume draft</PrimaryButton>
        </Link>
      </div>

      <Panel>
        <PanelHeader title="Project summary" />
        <dl className="grid gap-3 sm:grid-cols-2">
          {Object.entries(request.projectValues).map(([key, value]) => (
            <div key={key}>
              <dt className="text-xs font-medium tracking-wide text-of-ink-muted uppercase">
                {key}
              </dt>
              <dd className="mt-1 text-sm text-of-ink">
                {Array.isArray(value) ? value.join(', ') : String(value || '—')}
              </dd>
            </div>
          ))}
        </dl>
      </Panel>

      <Panel>
        <PanelHeader title="Flows" />
        <ul className="space-y-4">
          {request.flows.map((flow) => (
            <li
              key={flow.flowKey}
              className="rounded-xl border border-of-border p-4"
            >
              <p className="font-medium text-of-ink">
                {flow.flowKey} · {flow.name}
              </p>
              <p className="mt-1 text-sm text-of-ink-muted">
                {flow.platform} · {flow.requestType}
              </p>
            </li>
          ))}
        </ul>
      </Panel>

      {completeness.missing.length > 0 ? (
        <Panel>
          <PanelHeader title="Missing required items" />
          <ul className="list-disc space-y-1 pl-5 text-sm text-of-ink-secondary">
            {completeness.missing.map((item, index) => (
              <li key={`${item.fieldKey}-${index}`}>
                {item.scope}: {item.fieldKey}
              </li>
            ))}
          </ul>
        </Panel>
      ) : null}
    </div>
  )
}
