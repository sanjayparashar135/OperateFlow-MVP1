import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { PageHeader } from '../components/layout/PageHeader'
import { EmptyState } from '../components/ui/EmptyState'
import { Badge } from '../components/ui/Badge'
import { Panel } from '../components/ui/Panel'
import { TextInput, TextSelect } from '../components/ui/Field'
import { ClipboardList } from 'lucide-react'
import { apiRequest, ApiError } from '../lib/api'
import {
  projectStatusLabel,
  projectStatusTone,
} from '../lib/status'
import { IntegrationRecordDrawer } from '../components/integrations/IntegrationRecordDrawer'
import { useIntegrationDrawer } from '../hooks/useIntegrationDrawer'

interface RequestListItem {
  id: string
  publicId: string
  status: string
  completenessPercent: number
  updatedAt: string
  submittedAt?: string | null
  totalEstimatedHours?: number | null
  projectValues: Record<string, unknown>
  flows: Array<{ platform: string; name: string }>
  serviceNowRecord?: { snowNumber: string } | null
  jiraRecords?: Array<{ issueKey: string }>
}

export function RequestsPage() {
  const [requests, setRequests] = useState<RequestListItem[]>([])
  const [q, setQ] = useState('')
  const [platform, setPlatform] = useState('')
  const [status, setStatus] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const drawer = useIntegrationDrawer()

  useEffect(() => {
    let cancelled = false
    async function load() {
      setLoading(true)
      try {
        const params = new URLSearchParams()
        if (q.trim()) params.set('q', q.trim())
        if (platform) params.set('platform', platform)
        if (status) params.set('status', status)
        const data = await apiRequest<{ requests: RequestListItem[] }>(
          `/api/v1/requests?${params.toString()}`,
        )
        if (!cancelled) setRequests(data.requests)
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof ApiError ? err.message : 'Failed to load')
        }
      } finally {
        if (!cancelled) setLoading(false)
      }
    }
    void load()
    return () => {
      cancelled = true
    }
  }, [q, platform, status])

  return (
    <div className="mx-auto w-full max-w-6xl space-y-6">
      <PageHeader
        title="Requests"
        description="Draft and submitted project requests with linked ServiceNow and Jira identifiers."
      />

      <Panel>
        <div className="mb-4 flex flex-wrap gap-3">
          <TextInput
            placeholder="Search by ID, project, SN, or Jira"
            value={q}
            onChange={(event) => setQ(event.target.value)}
            className="max-w-xs"
          />
          <TextSelect
            value={platform}
            onChange={(event) => setPlatform(event.target.value)}
            className="max-w-[10rem]"
          >
            <option value="">All platforms</option>
            <option value="OIC">OIC</option>
            <option value="OMFT">OMFT</option>
          </TextSelect>
          <TextSelect
            value={status}
            onChange={(event) => setStatus(event.target.value)}
            className="max-w-[14rem]"
          >
            <option value="">All statuses</option>
            <option value="DRAFT">Draft</option>
            <option value="SUBMITTED">Submitted</option>
            <option value="ASSESSMENT_IN_PROGRESS">Assessment in Progress</option>
            <option value="PARTIALLY_ESTIMATED">Partially Estimated</option>
            <option value="ESTIMATION_COMPLETE">Estimation Complete</option>
          </TextSelect>
        </div>

        {loading ? (
          <p className="text-sm text-of-ink-muted">Loading requests…</p>
        ) : null}
        {error ? (
          <p className="text-sm text-rose-700" role="alert">
            {error}
          </p>
        ) : null}

        {!loading && !error && requests.length === 0 ? (
          <EmptyState
            icon={ClipboardList}
            title="No requests yet"
            description="Requests you are authorized to see will appear here from the database."
          />
        ) : null}

        {!loading && requests.length > 0 ? (
          <div className="overflow-x-auto">
            <table className="min-w-full text-left text-sm">
              <thead className="border-b border-of-border text-of-ink-muted">
                <tr>
                  <th className="px-2 py-2 font-medium">ID</th>
                  <th className="px-2 py-2 font-medium">Project</th>
                  <th className="px-2 py-2 font-medium">Status</th>
                  <th className="px-2 py-2 font-medium">ServiceNow</th>
                  <th className="px-2 py-2 font-medium">Jira</th>
                  <th className="px-2 py-2 font-medium">Estimate</th>
                  <th className="px-2 py-2 font-medium">Updated</th>
                </tr>
              </thead>
              <tbody>
                {requests.map((item) => (
                  <tr key={item.id} className="border-b border-of-border/70">
                    <td className="px-2 py-3">
                      <Link
                        to={`/requests/${item.id}`}
                        className="font-medium text-of-primary"
                      >
                        {item.publicId}
                      </Link>
                    </td>
                    <td className="px-2 py-3 text-of-ink">
                      {String(item.projectValues.projectName ?? 'Untitled')}
                      <span className="mt-1 block text-xs text-of-ink-muted">
                        {item.flows.length} flow(s)
                      </span>
                    </td>
                    <td className="px-2 py-3">
                      <Badge tone={projectStatusTone(item.status)}>
                        {projectStatusLabel(item.status)}
                      </Badge>
                    </td>
                    <td className="px-2 py-3">
                      {item.serviceNowRecord ? (
                        <button
                          type="button"
                          className="font-medium text-of-primary hover:underline"
                          onClick={() =>
                            void drawer.openRecord(
                              'servicenow',
                              item.serviceNowRecord!.snowNumber,
                            )
                          }
                        >
                          {item.serviceNowRecord.snowNumber}
                        </button>
                      ) : (
                        <span className="text-of-ink-muted">—</span>
                      )}
                    </td>
                    <td className="px-2 py-3">
                      {item.jiraRecords && item.jiraRecords.length > 0 ? (
                        <div className="flex flex-wrap gap-2">
                          {item.jiraRecords.map((jira) => (
                            <button
                              key={jira.issueKey}
                              type="button"
                              className="font-medium text-of-primary hover:underline"
                              onClick={() =>
                                void drawer.openRecord('jira', jira.issueKey)
                              }
                            >
                              {jira.issueKey}
                            </button>
                          ))}
                        </div>
                      ) : (
                        <span className="text-of-ink-muted">—</span>
                      )}
                    </td>
                    <td className="px-2 py-3 text-of-ink-secondary">
                      {item.totalEstimatedHours != null
                        ? `${item.totalEstimatedHours}h`
                        : '—'}
                    </td>
                    <td className="px-2 py-3 text-of-ink-muted">
                      {new Date(item.updatedAt).toLocaleString()}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
      </Panel>

      <IntegrationRecordDrawer
        open={drawer.open}
        kind={drawer.kind}
        loading={drawer.loading}
        error={drawer.error}
        label={drawer.label}
        record={drawer.record}
        onClose={drawer.close}
      />
    </div>
  )
}
