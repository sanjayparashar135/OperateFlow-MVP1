import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ClipboardList, Plus } from 'lucide-react'
import { PageHeader } from '../components/layout/PageHeader'
import { EmptyState } from '../components/ui/EmptyState'
import { Badge } from '../components/ui/Badge'
import { Panel } from '../components/ui/Panel'
import {
  PrimaryButton,
  TextInput,
  TextSelect,
} from '../components/ui/Field'
import { ConfirmDialog } from '../components/ui/ConfirmDialog'
import { apiRequest, ApiError } from '../lib/api'
import {
  projectStatusLabel,
  projectStatusTone,
} from '../lib/status'
import { IntegrationRecordDrawer } from '../components/integrations/IntegrationRecordDrawer'
import { useIntegrationDrawer } from '../hooks/useIntegrationDrawer'
import { useAuth } from '../context/AuthContext'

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
  const { permissions } = useAuth()
  const navigate = useNavigate()
  const [requests, setRequests] = useState<RequestListItem[]>([])
  const [q, setQ] = useState('')
  const [platform, setPlatform] = useState('')
  const [status, setStatus] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [discardId, setDiscardId] = useState<string | null>(null)
  const [discardFeedback, setDiscardFeedback] = useState<string | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)
  const drawer = useIntegrationDrawer()
  const canCreate = Boolean(permissions?.canCreateDraft)
  const discardTarget = requests.find((item) => item.id === discardId) ?? null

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
      setRequests(data.requests)
      setError(null)
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to load')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q, platform, status])

  async function discardDraft(id: string) {
    if (busyId) return
    setBusyId(id)
    setDiscardFeedback(null)
    try {
      await apiRequest(`/api/v1/requests/${id}`, { method: 'DELETE' })
      setDiscardId(null)
      setDiscardFeedback('Draft discarded successfully.')
      await load()
    } catch (err) {
      const message =
        err instanceof ApiError ? err.message : 'Unable to discard draft'
      setError(message)
      setDiscardFeedback(message)
    } finally {
      setBusyId(null)
    }
  }

  return (
    <div className="mx-auto w-full max-w-6xl space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <PageHeader
          title="Requests"
          description="Browse your integration requests, resume drafts, and review submitted work."
        />
        {canCreate ? (
          <PrimaryButton type="button" onClick={() => navigate('/intake')}>
            <Plus className="mr-1.5 h-4 w-4" aria-hidden="true" />
            New Request
          </PrimaryButton>
        ) : null}
      </div>

      <Panel>
        <div className="mb-4 flex flex-wrap gap-3">
          <TextInput
            placeholder="Search by ID, project, ServiceNow, or Jira"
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
            description={
              canCreate
                ? 'Create a new request to capture OIC or OMFT integration requirements.'
                : 'Requests you are authorized to view will appear here.'
            }
            action={
              canCreate ? (
                <PrimaryButton type="button" onClick={() => navigate('/intake')}>
                  New Request
                </PrimaryButton>
              ) : undefined
            }
          />
        ) : null}

        {!loading && requests.length > 0 ? (
          <div className="overflow-x-auto">
            <table className="min-w-full text-left text-sm">
              <thead className="border-b border-of-border text-of-ink-muted">
                <tr>
                  <th className="px-2 py-2 font-medium">Request</th>
                  <th className="px-2 py-2 font-medium">Status</th>
                  <th className="px-2 py-2 font-medium">ServiceNow</th>
                  <th className="px-2 py-2 font-medium">Jira</th>
                  <th className="px-2 py-2 font-medium">Estimate</th>
                  <th className="px-2 py-2 font-medium">Updated</th>
                  <th className="px-2 py-2 font-medium">Actions</th>
                </tr>
              </thead>
              <tbody>
                {requests.map((item) => {
                  const isDraft = item.status === 'DRAFT'
                  return (
                    <tr key={item.id} className="border-b border-of-border/70">
                      <td className="px-2 py-3">
                        <Link
                          to={`/requests/${item.id}`}
                          className="font-medium text-of-primary"
                        >
                          {String(item.projectValues.projectName ?? 'Untitled project')}
                        </Link>
                        <span className="mt-1 block text-xs text-of-ink-muted">
                          {item.publicId} · {item.flows.length} flow(s)
                          {isDraft ? ` · ${item.completenessPercent}%` : ''}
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
                      <td className="px-2 py-3">
                        <div className="flex flex-wrap gap-2">
                          {isDraft ? (
                            <>
                              <Link
                                to={`/intake/${item.id}`}
                                className="text-sm font-medium text-of-primary hover:underline"
                              >
                                Resume
                              </Link>
                              {canCreate ? (
                                <button
                                  type="button"
                                  className="text-sm font-medium text-rose-700 hover:underline"
                                  onClick={() => setDiscardId(item.id)}
                                >
                                  Discard
                                </button>
                              ) : null}
                            </>
                          ) : (
                            <Link
                              to={`/requests/${item.id}`}
                              className="text-sm font-medium text-of-primary hover:underline"
                            >
                              View
                            </Link>
                          )}
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        ) : null}

        {discardFeedback ? (
          <p className="mt-4 text-sm text-of-ink-secondary" role="status">
            {discardFeedback}
          </p>
        ) : null}
      </Panel>

      <ConfirmDialog
        open={Boolean(discardId)}
        title="Discard this request?"
        message={
          <div className="space-y-2">
            <p>
              This draft and its conversation will be permanently deleted.
            </p>
            {discardTarget ? (
              <p>
                Selected request:{' '}
                <span className="font-medium text-of-ink">
                  {discardTarget.publicId}
                  {typeof discardTarget.projectValues.projectName === 'string' &&
                  discardTarget.projectValues.projectName.trim()
                    ? ` · ${discardTarget.projectValues.projectName}`
                    : ''}
                </span>
              </p>
            ) : null}
          </div>
        }
        confirmLabel="Discard Request"
        cancelLabel="Cancel"
        destructive
        busy={busyId === discardId}
        onCancel={() => {
          if (!busyId) setDiscardId(null)
        }}
        onConfirm={() => {
          if (discardId) void discardDraft(discardId)
        }}
      />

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
