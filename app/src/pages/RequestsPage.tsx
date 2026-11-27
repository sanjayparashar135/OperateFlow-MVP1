import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { PageHeader } from '../components/layout/PageHeader'
import { EmptyState } from '../components/ui/EmptyState'
import { Badge } from '../components/ui/Badge'
import { Panel } from '../components/ui/Panel'
import { TextInput, TextSelect } from '../components/ui/Field'
import { ClipboardList } from 'lucide-react'
import { apiRequest, ApiError } from '../lib/api'

interface RequestListItem {
  id: string
  publicId: string
  completenessPercent: number
  updatedAt: string
  projectValues: Record<string, unknown>
  flows: Array<{ platform: string; name: string }>
}

export function RequestsPage() {
  const [requests, setRequests] = useState<RequestListItem[]>([])
  const [q, setQ] = useState('')
  const [platform, setPlatform] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let cancelled = false
    async function load() {
      setLoading(true)
      try {
        const params = new URLSearchParams()
        if (q.trim()) params.set('q', q.trim())
        if (platform) params.set('platform', platform)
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
  }, [q, platform])

  return (
    <div className="mx-auto w-full max-w-5xl space-y-6">
      <PageHeader
        title="Requests"
        description="Your draft intake requests. Submitted requests will appear here in a later build."
      />

      <Panel>
        <div className="mb-4 flex flex-wrap gap-3">
          <TextInput
            placeholder="Search by ID or name"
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
            title="No drafts yet"
            description="Start Intelligent Intake to create your first project request."
          />
        ) : null}

        {!loading && requests.length > 0 ? (
          <div className="overflow-x-auto">
            <table className="min-w-full text-left text-sm">
              <thead className="border-b border-of-border text-of-ink-muted">
                <tr>
                  <th className="px-2 py-2 font-medium">ID</th>
                  <th className="px-2 py-2 font-medium">Project</th>
                  <th className="px-2 py-2 font-medium">Flows</th>
                  <th className="px-2 py-2 font-medium">Completeness</th>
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
                    </td>
                    <td className="px-2 py-3 text-of-ink-secondary">
                      {item.flows.length}
                    </td>
                    <td className="px-2 py-3">
                      <Badge
                        tone={
                          item.completenessPercent === 100
                            ? 'success'
                            : 'primary'
                        }
                      >
                        {item.completenessPercent}%
                      </Badge>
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
    </div>
  )
}
