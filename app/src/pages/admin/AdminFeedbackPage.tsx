import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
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
  }

  useEffect(() => {
    void refresh().catch((err) =>
      setError(err instanceof ApiError ? err.message : 'Unable to load feedback'),
    )
  }, [])

  return (
    <div className="space-y-4">
      <PageHeader description="Central workflow for diagnosing AI issues, creating regressions, and tracking resolution." />
      {error ? <p className="text-sm text-red-700">{error}</p> : null}

      <Panel>
        <PanelHeader title="Create feedback item" />
        <div className="grid gap-3">
          <TextInput
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Title"
          />
          <div>
            <FieldLabel htmlFor="category">Category</FieldLabel>
            <TextSelect
              id="category"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
            >
              {categories.map((item) => (
                <option key={item} value={item}>
                  {item}
                </option>
              ))}
            </TextSelect>
          </div>
          <TextTextarea
            rows={3}
            value={observed}
            onChange={(e) => setObserved(e.target.value)}
            placeholder="Observed behavior"
          />
          <TextTextarea
            rows={3}
            value={expected}
            onChange={(e) => setExpected(e.target.value)}
            placeholder="Expected behavior"
          />
          <PrimaryButton
            type="button"
            onClick={() =>
              void apiRequest('/api/v1/admin/ai/feedback', {
                method: 'POST',
                body: JSON.stringify({
                  title,
                  category,
                  observedBehavior: observed,
                  expectedBehavior: expected,
                  source: 'MANUAL',
                }),
              }).then(async () => {
                setTitle('')
                setObserved('')
                setExpected('')
                await refresh()
              })
            }
          >
            Create feedback
          </PrimaryButton>
        </div>
      </Panel>

      <Panel>
        <PanelHeader title={`Open items (${items.length})`} />
        <ul className="m-0 list-none space-y-3 p-0">
          {items.length === 0 ? (
            <li className="text-sm text-of-ink-muted">No feedback items yet.</li>
          ) : (
            items.map((item) => (
              <li
                key={item.id}
                className="rounded-lg border border-of-border px-3 py-3 text-sm"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="m-0 font-medium">{item.title}</p>
                  <Badge tone="neutral">{item.status}</Badge>
                </div>
                <p className="mt-1 m-0 text-xs text-of-ink-muted">
                  {item.source} · {item.category} · {item.severity}
                  {item.rootCauseClass ? ` · ${item.rootCauseClass}` : ''}
                </p>
                <p className="mt-2 m-0 text-of-ink-secondary">
                  {item.observedBehavior.slice(0, 240)}
                </p>
                <div className="mt-2 flex flex-wrap gap-3">
                  {item.traceId ? (
                    <Link
                      className="text-of-primary underline"
                      to={`/admin/debugger?traceId=${item.traceId}`}
                    >
                      Open debugger
                    </Link>
                  ) : null}
                  <button
                    type="button"
                    className="text-of-primary underline"
                    onClick={() =>
                      void apiRequest(`/api/v1/admin/ai/feedback/${item.id}`, {
                        method: 'PATCH',
                        body: JSON.stringify({
                          status: 'INVESTIGATING',
                          rootCauseClass: rootCauses[0] ?? 'unknown',
                        }),
                      }).then(() => refresh())
                    }
                  >
                    Mark investigating
                  </button>
                  <button
                    type="button"
                    className="text-of-primary underline"
                    onClick={() =>
                      void apiRequest(
                        `/api/v1/admin/ai/feedback/${item.id}/convert-scenario`,
                        {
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
                        },
                      ).then(() => refresh())
                    }
                  >
                    Convert to scenario
                  </button>
                  <button
                    type="button"
                    className="text-of-primary underline"
                    onClick={() =>
                      void apiRequest(`/api/v1/admin/ai/feedback/${item.id}`, {
                        method: 'PATCH',
                        body: JSON.stringify({
                          status: 'RESOLVED',
                          resolutionNotes: 'Resolved after administrator review',
                        }),
                      }).then(() => refresh())
                    }
                  >
                    Resolve
                  </button>
                </div>
              </li>
            ))
          )}
        </ul>
      </Panel>
    </div>
  )
}
