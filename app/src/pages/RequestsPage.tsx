import { useEffect, useMemo, useState } from 'react'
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
import { OverflowMenu } from '../components/ui/OverflowMenu'
import { apiRequest, ApiError } from '../lib/api'
import {
  formatDateTime,
  formatGoLiveDisplay,
  formatHoursLabel,
} from '../lib/format'
import {
  formatDraftProgress,
  formatRequestType,
  formatTechnology,
} from '../lib/intake-display'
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
  flows: Array<{
    platform: string
    name: string
    requestType: string
    values?: Record<string, unknown>
    indicativeEstimationSnapshot?: { averageTotal?: number } | null
    assessment?: { aiSuggestedTotal?: number | null } | null
  }>
  serviceNowRecord?: { snowNumber: string } | null
  jiraRecords?: Array<{ issueKey: string; estimatedEffortHours?: number | null }>
}

type SortKey = 'updated' | 'title' | 'status' | 'goLive' | 'effort'

function suggestedHours(item: RequestListItem): number | null {
  let total = 0
  let found = false
  for (const flow of item.flows) {
    const value =
      flow.assessment?.aiSuggestedTotal ??
      flow.indicativeEstimationSnapshot?.averageTotal ??
      null
    if (value != null) {
      total += value
      found = true
    }
  }
  return found ? total : null
}

export function RequestsPage() {
  const { permissions } = useAuth()
  const navigate = useNavigate()
  const [requests, setRequests] = useState<RequestListItem[]>([])
  const [q, setQ] = useState('')
  const [platform, setPlatform] = useState('')
  const [status, setStatus] = useState('')
  const [sortKey, setSortKey] = useState<SortKey>('updated')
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

  const sorted = useMemo(() => {
    const copy = [...requests]
    copy.sort((a, b) => {
      if (sortKey === 'title') {
        return String(a.projectValues.projectName ?? '').localeCompare(
          String(b.projectValues.projectName ?? ''),
        )
      }
      if (sortKey === 'status') {
        return a.status.localeCompare(b.status)
      }
      if (sortKey === 'goLive') {
        return String(a.projectValues.expectedGoLiveDate ?? '').localeCompare(
          String(b.projectValues.expectedGoLiveDate ?? ''),
        )
      }
      if (sortKey === 'effort') {
        const aHours = a.totalEstimatedHours ?? suggestedHours(a) ?? -1
        const bHours = b.totalEstimatedHours ?? suggestedHours(b) ?? -1
        return bHours - aHours
      }
      return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
    })
    return copy
  }, [requests, sortKey])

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
    <div className="of-page space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <PageHeader description="Browse integration requests, resume drafts, and review submitted work." />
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
            <option value="AWAITING_REQUESTER_APPROVAL">
              Awaiting Requester Approval
            </option>
            <option value="REVISION_REQUESTED">Revision Requested</option>
            <option value="REASSESSMENT_IN_PROGRESS">
              Reassessment in Progress
            </option>
            <option value="READY_FOR_DELIVERY_PLANNING">
              Ready for Delivery Planning
            </option>
            <option value="WITHDRAWN">Withdrawn</option>
          </TextSelect>
          <TextSelect
            value={sortKey}
            onChange={(event) => setSortKey(event.target.value as SortKey)}
            className="max-w-[12rem]"
            aria-label="Sort requests"
          >
            <option value="updated">Sort: Last updated</option>
            <option value="title">Sort: Title</option>
            <option value="status">Sort: Status</option>
            <option value="goLive">Sort: Go-live</option>
            <option value="effort">Sort: Effort</option>
          </TextSelect>
        </div>

        {discardFeedback ? (
          <p className="mb-3 text-sm text-emerald-700" role="status">
            {discardFeedback}
          </p>
        ) : null}
        {loading ? (
          <p className="text-sm text-of-ink-muted">Loading requests…</p>
        ) : null}
        {error ? (
          <p className="text-sm text-of-danger" role="alert">
            {error}
          </p>
        ) : null}

        {!loading && !error && sorted.length === 0 ? (
          <EmptyState
            icon={ClipboardList}
            title="No requests yet"
            description={
              canCreate
                ? 'Create a new request to capture integration requirements.'
                : 'Requests you are authorized to view will appear here.'
            }
            compact
            action={
              canCreate ? (
                <PrimaryButton type="button" onClick={() => navigate('/intake')}>
                  New Request
                </PrimaryButton>
              ) : undefined
            }
          />
        ) : null}

        {!loading && sorted.length > 0 ? (
          <div className="overflow-x-auto">
            <table className="of-table">
              <thead>
                <tr>
                  <th>Request</th>
                  <th>Technology / Type</th>
                  <th>Status</th>
                  <th>Effort</th>
                  <th>Go-live</th>
                  <th>Updated</th>
                  <th className="text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {sorted.map((item) => {
                  const isDraft = item.status === 'DRAFT'
                  const draftProgress = isDraft
                    ? formatDraftProgress({
                        projectValues: item.projectValues,
                        flows: item.flows,
                      })
                    : null
                  const platforms = [
                    ...new Set(item.flows.map((flow) => flow.platform)),
                  ]
                    .map((value) => formatTechnology(value))
                    .join(', ')
                  const types = [
                    ...new Set(item.flows.map((flow) => flow.requestType)),
                  ]
                    .map((value) => formatRequestType(value))
                    .join(', ')
                  const effort =
                    item.totalEstimatedHours != null
                      ? item.status === 'READY_FOR_DELIVERY_PLANNING'
                        ? `Approved ${formatHoursLabel(item.totalEstimatedHours)}`
                        : `Estimate ${formatHoursLabel(item.totalEstimatedHours)}`
                      : suggestedHours(item) != null
                        ? `Suggested ${formatHoursLabel(suggestedHours(item))}`
                        : '—'
                  const menuItems = []
                  if (isDraft && canCreate) {
                    menuItems.push({
                      id: 'resume',
                      label: 'Resume intake',
                      onSelect: () => navigate(`/intake/${item.id}`),
                    })
                    menuItems.push({
                      id: 'discard',
                      label: 'Discard draft',
                      destructive: true,
                      onSelect: () => setDiscardId(item.id),
                    })
                  } else {
                    menuItems.push({
                      id: 'view',
                      label: 'View request',
                      onSelect: () => navigate(`/requests/${item.id}`),
                    })
                  }
                  if (item.serviceNowRecord) {
                    menuItems.push({
                      id: 'sn',
                      label: `Open ${item.serviceNowRecord.snowNumber}`,
                      onSelect: () =>
                        void drawer.openRecord(
                          'servicenow',
                          item.serviceNowRecord!.snowNumber,
                        ),
                    })
                  }
                  for (const jira of item.jiraRecords ?? []) {
                    menuItems.push({
                      id: `jira-${jira.issueKey}`,
                      label: `Open ${jira.issueKey}`,
                      onSelect: () =>
                        void drawer.openRecord('jira', jira.issueKey),
                    })
                  }

                  return (
                    <tr key={item.id}>
                      <td>
                        <Link
                          to={`/requests/${item.id}`}
                          className="font-medium text-of-primary"
                        >
                          {String(
                            item.projectValues.projectName ?? 'Untitled project',
                          )}
                        </Link>
                        <span className="mt-1 block text-xs text-of-ink-muted">
                          <span className="of-mono-id">{item.publicId}</span>
                          {item.serviceNowRecord
                            ? ` · ${item.serviceNowRecord.snowNumber}`
                            : ''}
                          {item.jiraRecords && item.jiraRecords.length > 0
                            ? ` · ${item.jiraRecords.map((j) => j.issueKey).join(', ')}`
                            : ''}
                          {draftProgress ? ` · ${draftProgress}` : ''}
                        </span>
                      </td>
                      <td className="text-of-ink-secondary">
                        <span className="block text-sm">{platforms || '—'}</span>
                        <span className="mt-0.5 block text-xs text-of-ink-muted">
                          {types || '—'}
                        </span>
                      </td>
                      <td>
                        <Badge tone={projectStatusTone(item.status)}>
                          {isDraft && draftProgress === 'Not started'
                            ? 'Not started'
                            : projectStatusLabel(item.status)}
                        </Badge>
                      </td>
                      <td className="whitespace-nowrap text-of-ink-secondary">
                        {effort}
                      </td>
                      <td className="whitespace-nowrap text-of-ink-secondary">
                        {formatGoLiveDisplay(
                          item.projectValues.expectedGoLiveDate,
                        )}
                      </td>
                      <td className="whitespace-nowrap text-of-ink-muted">
                        {formatDateTime(item.updatedAt)}
                      </td>
                      <td className="text-right">
                        <div className="inline-flex items-center justify-end gap-2">
                          {isDraft && canCreate ? (
                            <Link
                              to={`/intake/${item.id}`}
                              className="text-sm font-medium text-of-primary hover:underline"
                            >
                              Resume
                            </Link>
                          ) : (
                            <Link
                              to={`/requests/${item.id}`}
                              className="text-sm font-medium text-of-primary hover:underline"
                            >
                              View
                            </Link>
                          )}
                          <OverflowMenu items={menuItems} />
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        ) : null}
      </Panel>

      <ConfirmDialog
        open={Boolean(discardId)}
        title="Discard this request?"
        message={
          <div className="space-y-2">
            <p>
              This permanently removes the draft and its intake conversation.
            </p>
            {discardTarget ? (
              <p className="text-sm text-of-ink-muted">
                <span className="of-mono-id">{discardTarget.publicId}</span>
                {typeof discardTarget.projectValues.projectName === 'string' &&
                discardTarget.projectValues.projectName.trim()
                  ? ` · ${discardTarget.projectValues.projectName}`
                  : ''}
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
        simulated={drawer.simulated}
        record={drawer.record}
        onClose={drawer.close}
      />
    </div>
  )
}
