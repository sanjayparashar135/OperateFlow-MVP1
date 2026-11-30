import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { MessageSquareWarning } from 'lucide-react'
import { PageHeader } from '../../components/layout/PageHeader'
import { SideDrawer } from '../../components/admin/SideDrawer'
import { Panel, PanelHeader } from '../../components/ui/Panel'
import { Badge } from '../../components/ui/Badge'
import { EmptyState } from '../../components/ui/EmptyState'
import {
  FieldLabel,
  PrimaryButton,
  SecondaryButton,
  TextInput,
  TextSelect,
  TextTextarea,
} from '../../components/ui/Field'
import { apiRequest, ApiError } from '../../lib/api'
import { formatDateTime } from '../../lib/format'
import {
  feedbackCategoryLabel,
  feedbackStatusLabel,
  feedbackStatusTone,
} from '../../lib/admin-display'

interface FeedbackItem {
  id: string
  title: string
  category: string
  severity: string
  status: string
  source: string
  rootCauseClass: string | null
  observedBehavior: string
  expectedBehavior: string
  traceId: string | null
  createdAt: string
}

export function AdminFeedbackPage() {
  const [items, setItems] = useState<FeedbackItem[]>([])
  const [categories, setCategories] = useState<string[]>([])
  const [rootCauses, setRootCauses] = useState<string[]>([])
  const [error, setError] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const [categoryFilter, setCategoryFilter] = useState('')
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [createOpen, setCreateOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [title, setTitle] = useState('')
  const [category, setCategory] = useState('other')
  const [observed, setObserved] = useState('')
  const [expected, setExpected] = useState('')

  async function refresh() {
    const data = await apiRequest<{
      items: FeedbackItem[]
      categories: string[]
      rootCauseClasses: string[]
    }>('/api/v1/admin/ai/feedback')
    setItems(data.items)
    setCategories(data.categories)
    setRootCauses(data.rootCauseClasses)
    if (data.categories.length > 0 && !data.categories.includes(category)) {
      setCategory(data.categories[0]!)
    }
  }

  useEffect(() => {
    void refresh().catch((err) =>
      setError(err instanceof ApiError ? err.message : 'Unable to load feedback'),
    )
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    return items.filter((item) => {
      if (statusFilter && item.status !== statusFilter) return false
      if (categoryFilter && item.category !== categoryFilter) return false
      if (!q) return true
      return (
        item.title.toLowerCase().includes(q) ||
        item.observedBehavior.toLowerCase().includes(q) ||
        feedbackCategoryLabel(item.category).toLowerCase().includes(q) ||
        feedbackStatusLabel(item.status).toLowerCase().includes(q)
      )
    })
  }, [items, query, statusFilter, categoryFilter])

  const selected = items.find((item) => item.id === selectedId) ?? null

  async function createFeedback() {
    setBusy(true)
    setError(null)
    try {
      await apiRequest('/api/v1/admin/ai/feedback', {
        method: 'POST',
        body: JSON.stringify({
          title,
          category,
          observedBehavior: observed,
          expectedBehavior: expected,
          source: 'MANUAL',
        }),
      })
      setTitle('')
      setObserved('')
      setExpected('')
      setCreateOpen(false)
      setMessage('Feedback item created')
      await refresh()
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to create feedback')
    } finally {
      setBusy(false)
    }
  }

  async function markInvestigating(item: FeedbackItem) {
    setError(null)
    try {
      await apiRequest(`/api/v1/admin/ai/feedback/${item.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          status: 'INVESTIGATING',
          rootCauseClass: rootCauses[0] ?? 'unknown',
        }),
      })
      setMessage('Marked as investigating')
      await refresh()
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Update failed')
    }
  }

  async function convertScenario(item: FeedbackItem) {
    setError(null)
    try {
      await apiRequest(`/api/v1/admin/ai/feedback/${item.id}/convert-scenario`, {
        method: 'POST',
        body: JSON.stringify({
          key: `feedback-${item.id.slice(-8)}`,
          name: `Regression: ${item.title}`.slice(0, 120),
          expectedReview: {
            notes:
              'Administrator must review expected outcomes before trusting this regression.',
            projectFields: {},
          },
        }),
      })
      setMessage('Converted to evaluation scenario')
      await refresh()
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Convert failed')
    }
  }

  async function resolveItem(item: FeedbackItem) {
    setError(null)
    try {
      await apiRequest(`/api/v1/admin/ai/feedback/${item.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          status: 'RESOLVED',
          resolutionNotes: 'Resolved after administrator review',
        }),
      })
      setMessage('Marked as implemented')
      await refresh()
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Resolve failed')
    }
  }

  return (
    <div className="of-page space-y-5">
      <PageHeader
        description="Track AI issues from identified to implemented, and create regression scenarios."
        actions={
          <PrimaryButton type="button" onClick={() => setCreateOpen(true)}>
            New feedback
          </PrimaryButton>
        }
      />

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
        <PanelHeader
          title="Feedback items"
          count={filtered.length}
        />
        <div className="mb-4 flex flex-wrap items-end gap-3">
          <div className="min-w-[12rem] flex-1">
            <FieldLabel htmlFor="fb-q" showOptionalHint={false}>
              Search
            </FieldLabel>
            <TextInput
              id="fb-q"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Title or observed behavior"
            />
          </div>
          <div className="w-40">
            <FieldLabel htmlFor="fb-status" showOptionalHint={false}>
              Status
            </FieldLabel>
            <TextSelect
              id="fb-status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
            >
              <option value="">All</option>
              <option value="OPEN">Identified</option>
              <option value="INVESTIGATING">Investigating</option>
              <option value="EVALUATING">Evaluating</option>
              <option value="RESOLVED">Implemented</option>
              <option value="WONT_FIX">Won’t fix</option>
            </TextSelect>
          </div>
          <div className="w-48">
            <FieldLabel htmlFor="fb-category" showOptionalHint={false}>
              Category
            </FieldLabel>
            <TextSelect
              id="fb-category"
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
            >
              <option value="">All</option>
              {categories.map((item) => (
                <option key={item} value={item}>
                  {feedbackCategoryLabel(item)}
                </option>
              ))}
            </TextSelect>
          </div>
        </div>

        {filtered.length === 0 ? (
          <EmptyState
            icon={MessageSquareWarning}
            title="No feedback items"
            description="Create a feedback item when an AI outcome needs investigation or a regression scenario."
            action={
              <PrimaryButton type="button" onClick={() => setCreateOpen(true)}>
                New feedback
              </PrimaryButton>
            }
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="of-table">
              <thead>
                <tr>
                  <th>Title</th>
                  <th>Status</th>
                  <th>Category</th>
                  <th>Source</th>
                  <th>Created</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((item) => (
                  <tr
                    key={item.id}
                    className={`cursor-pointer ${
                      selectedId === item.id ? 'bg-of-primary-soft/40' : ''
                    }`}
                    onClick={() => setSelectedId(item.id)}
                  >
                    <td>
                      <p className="m-0 font-medium text-of-ink">{item.title}</p>
                      <p className="mt-0.5 m-0 line-clamp-1 text-xs text-of-ink-muted">
                        {item.observedBehavior}
                      </p>
                    </td>
                    <td>
                      <Badge tone={feedbackStatusTone(item.status)}>
                        {feedbackStatusLabel(item.status)}
                      </Badge>
                    </td>
                    <td>{feedbackCategoryLabel(item.category)}</td>
                    <td>{item.source}</td>
                    <td className="whitespace-nowrap">
                      {formatDateTime(item.createdAt)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      <SideDrawer
        open={Boolean(selected)}
        size="lg"
        title={selected?.title ?? 'Feedback'}
        subtitle={
          selected
            ? `${feedbackCategoryLabel(selected.category)} · ${formatDateTime(selected.createdAt)}`
            : undefined
        }
        onClose={() => setSelectedId(null)}
        footer={
          selected ? (
            <>
              {selected.traceId ? (
                <Link
                  className="inline-flex"
                  to={`/admin/debugger?traceId=${selected.traceId}`}
                >
                  <SecondaryButton type="button">Open debugger</SecondaryButton>
                </Link>
              ) : null}
              {selected.status === 'OPEN' ? (
                <SecondaryButton
                  type="button"
                  onClick={() => void markInvestigating(selected)}
                >
                  Mark investigating
                </SecondaryButton>
              ) : null}
              <SecondaryButton
                type="button"
                onClick={() => void convertScenario(selected)}
              >
                Convert to scenario
              </SecondaryButton>
              {selected.status !== 'RESOLVED' ? (
                <PrimaryButton
                  type="button"
                  onClick={() => void resolveItem(selected)}
                >
                  Mark implemented
                </PrimaryButton>
              ) : null}
            </>
          ) : null
        }
      >
        {selected ? (
          <div className="space-y-4 text-sm">
            <div className="flex flex-wrap gap-2">
              <Badge tone={feedbackStatusTone(selected.status)}>
                {feedbackStatusLabel(selected.status)}
              </Badge>
              <Badge tone="neutral">
                {feedbackCategoryLabel(selected.category)}
              </Badge>
              <Badge tone="neutral">{selected.severity}</Badge>
              <Badge tone="neutral">{selected.source}</Badge>
            </div>
            {selected.rootCauseClass ? (
              <div>
                <p className="m-0 text-xs font-medium uppercase tracking-wide text-of-ink-muted">
                  Root cause class
                </p>
                <p className="mt-1 m-0 text-of-ink">{selected.rootCauseClass}</p>
              </div>
            ) : null}
            <div>
              <p className="m-0 text-xs font-medium uppercase tracking-wide text-of-ink-muted">
                Observed behavior
              </p>
              <p className="mt-1 m-0 whitespace-pre-wrap text-of-ink">
                {selected.observedBehavior}
              </p>
            </div>
            <div>
              <p className="m-0 text-xs font-medium uppercase tracking-wide text-of-ink-muted">
                Expected behavior
              </p>
              <p className="mt-1 m-0 whitespace-pre-wrap text-of-ink">
                {selected.expectedBehavior}
              </p>
            </div>
            <p className="m-0 text-xs text-of-ink-muted">
              Resolving feedback records an operational outcome. It does not
              automatically retrain or update models.
            </p>
          </div>
        ) : null}
      </SideDrawer>

      <SideDrawer
        open={createOpen}
        title="New feedback"
        subtitle="Capture an observed AI issue for investigation. Manual entry only."
        onClose={() => setCreateOpen(false)}
        footer={
          <>
            <SecondaryButton
              type="button"
              disabled={busy}
              onClick={() => setCreateOpen(false)}
            >
              Cancel
            </SecondaryButton>
            <PrimaryButton
              type="button"
              disabled={busy || !title.trim() || !observed.trim()}
              onClick={() => void createFeedback()}
            >
              {busy ? 'Creating…' : 'Create feedback'}
            </PrimaryButton>
          </>
        }
      >
        <div className="space-y-3">
          <div>
            <FieldLabel htmlFor="fb-title">Title</FieldLabel>
            <TextInput
              id="fb-title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Short summary"
            />
          </div>
          <div>
            <FieldLabel htmlFor="fb-create-category">Category</FieldLabel>
            <TextSelect
              id="fb-create-category"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
            >
              {(categories.length > 0 ? categories : ['other']).map((item) => (
                <option key={item} value={item}>
                  {feedbackCategoryLabel(item)}
                </option>
              ))}
            </TextSelect>
          </div>
          <div>
            <FieldLabel htmlFor="fb-observed">Observed behavior</FieldLabel>
            <TextTextarea
              id="fb-observed"
              rows={4}
              value={observed}
              onChange={(e) => setObserved(e.target.value)}
              placeholder="What happened"
            />
          </div>
          <div>
            <FieldLabel htmlFor="fb-expected">Expected behavior</FieldLabel>
            <TextTextarea
              id="fb-expected"
              rows={4}
              value={expected}
              onChange={(e) => setExpected(e.target.value)}
              placeholder="What should have happened"
            />
          </div>
        </div>
      </SideDrawer>
    </div>
  )
}
