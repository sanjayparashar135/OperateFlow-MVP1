import { useEffect, useMemo, useState } from 'react'
import { PageHeader } from '../../components/layout/PageHeader'
import { Panel, PanelHeader } from '../../components/ui/Panel'
import { Badge } from '../../components/ui/Badge'
import {
  FieldLabel,
  PrimaryButton,
  SecondaryButton,
  TextInput,
  TextSelect,
  TextTextarea,
} from '../../components/ui/Field'
import { ConfirmDialog } from '../../components/ui/ConfirmDialog'
import { apiRequest, ApiError } from '../../lib/api'

interface DemoTable {
  key: string
  friendlyName: string
  tableName: string
  category: string
  categoryLabel: string
  canView: boolean
  canEdit: boolean
  canDelete: boolean
  recordCount: number
  editableFields?: string[]
}

interface ResetPreview {
  environment: {
    nodeEnv: string
    authMode: string
    host: string
    dbName: string
  }
  counts: {
    businessTransactions: Record<string, number>
    aiOperations: Record<string, number>
  }
  preserved: Record<string, number>
  willPreserve: string[]
  backupDestination: string
}

function cellPreview(value: unknown): string {
  if (value == null) return '—'
  if (typeof value === 'string') {
    return value.length > 80 ? `${value.slice(0, 80)}…` : value
  }
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  try {
    const json = JSON.stringify(value)
    return json.length > 80 ? `${json.slice(0, 80)}…` : json
  } catch {
    return String(value)
  }
}

export function AdminBackendDataPage() {
  const [tables, setTables] = useState<DemoTable[]>([])
  const [environment, setEnvironment] = useState<ResetPreview['environment'] | null>(
    null,
  )
  const [selectedKey, setSelectedKey] = useState('')
  const [rows, setRows] = useState<Record<string, unknown>[]>([])
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(1)
  const [q, setQ] = useState('')
  const [selectedIds, setSelectedIds] = useState<string[]>([])
  const [detailRow, setDetailRow] = useState<Record<string, unknown> | null>(null)
  const [editValues, setEditValues] = useState<Record<string, string>>({})
  const [error, setError] = useState<string | null>(null)
  const [status, setStatus] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [resetPreview, setResetPreview] = useState<ResetPreview | null>(null)
  const [resetOpen, setResetOpen] = useState(false)
  const [includeAiOps, setIncludeAiOps] = useState(false)
  const [resetPhrase, setResetPhrase] = useState('')
  const [deleteConfirm, setDeleteConfirm] = useState<{
    mode: 'rows' | 'request'
    ids: string[]
  } | null>(null)

  const selectedTable = useMemo(
    () => tables.find((table) => table.key === selectedKey) ?? null,
    [tables, selectedKey],
  )

  const grouped = useMemo(() => {
    const map = new Map<string, DemoTable[]>()
    for (const table of tables) {
      const list = map.get(table.categoryLabel) ?? []
      list.push(table)
      map.set(table.categoryLabel, list)
    }
    return [...map.entries()]
  }, [tables])

  async function loadTables() {
    const data = await apiRequest<{
      tables: DemoTable[]
      environment: ResetPreview['environment']
    }>('/api/v1/admin/demo-data/tables')
    setTables(data.tables)
    setEnvironment(data.environment)
    if (!selectedKey && data.tables[0]) {
      setSelectedKey(data.tables.find((table) => table.canView)?.key ?? '')
    }
  }

  async function loadRows(tableKey = selectedKey, nextPage = page, query = q) {
    if (!tableKey) return
    const params = new URLSearchParams({
      page: String(nextPage),
      pageSize: '25',
    })
    if (query.trim()) params.set('q', query.trim())
    const data = await apiRequest<{
      rows: Record<string, unknown>[]
      total: number
    }>(`/api/v1/admin/demo-data/tables/${tableKey}/rows?${params}`)
    setRows(data.rows)
    setTotal(data.total)
    setSelectedIds([])
  }

  useEffect(() => {
    void loadTables()
      .then(() => undefined)
      .catch((err) =>
        setError(err instanceof ApiError ? err.message : 'Unable to load tables'),
      )
  }, [])

  useEffect(() => {
    if (!selectedKey) return
    void loadRows(selectedKey, 1, q)
      .then(() => setPage(1))
      .catch((err) =>
        setError(err instanceof ApiError ? err.message : 'Unable to load rows'),
      )
  }, [selectedKey])

  async function openResetPreview() {
    setBusy(true)
    setError(null)
    try {
      const data = await apiRequest<ResetPreview>(
        '/api/v1/admin/demo-data/reset/preview',
      )
      setResetPreview(data)
      setResetOpen(true)
      setResetPhrase('')
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to preview reset')
    } finally {
      setBusy(false)
    }
  }

  async function executeReset() {
    if (busy) return
    setBusy(true)
    setError(null)
    try {
      const data = await apiRequest<{
        backupPath: string
        deleted: Record<string, number>
      }>('/api/v1/admin/demo-data/reset', {
        method: 'POST',
        body: JSON.stringify({
          confirmation: resetPhrase,
          includeAiOperations: includeAiOps,
        }),
      })
      setStatus(
        `Reset complete. Backup: ${data.backupPath}. Deleted: ${JSON.stringify(data.deleted)}`,
      )
      setResetOpen(false)
      await loadTables()
      await loadRows()
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Reset failed')
    } finally {
      setBusy(false)
    }
  }

  async function saveEdits() {
    if (!selectedTable || !detailRow || !selectedTable.canEdit) return
    const id = String(detailRow.id ?? detailRow.key ?? '')
    const values: Record<string, unknown> = {}
    for (const field of selectedTable.editableFields ?? []) {
      const raw = editValues[field]
      if (raw == null) continue
      try {
        values[field] = JSON.parse(raw)
      } catch {
        values[field] = raw
      }
    }
    setBusy(true)
    try {
      await apiRequest(
        `/api/v1/admin/demo-data/tables/${selectedTable.key}/rows/${id}`,
        {
          method: 'PATCH',
          body: JSON.stringify({ values }),
        },
      )
      setStatus('Record updated.')
      setDetailRow(null)
      await loadRows()
      await loadTables()
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Update failed')
    } finally {
      setBusy(false)
    }
  }

  async function confirmDelete() {
    if (!deleteConfirm || !selectedTable || busy) return
    setBusy(true)
    setError(null)
    try {
      if (deleteConfirm.mode === 'request') {
        const data = await apiRequest<{ affectedRows: number }>(
          `/api/v1/admin/demo-data/business-requests/${deleteConfirm.ids[0]}/delete`,
          { method: 'POST', body: '{}' },
        )
        setStatus(`Business request deleted (${data.affectedRows} rows affected).`)
      } else {
        const data = await apiRequest<{ affectedRows: number }>(
          `/api/v1/admin/demo-data/tables/${selectedTable.key}/delete`,
          {
            method: 'POST',
            body: JSON.stringify({ ids: deleteConfirm.ids }),
          },
        )
        setStatus(`Deleted ${data.affectedRows} row(s).`)
      }
      setDeleteConfirm(null)
      setDetailRow(null)
      await loadRows()
      await loadTables()
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Delete failed')
    } finally {
      setBusy(false)
    }
  }

  const columns = rows[0] ? Object.keys(rows[0]).slice(0, 8) : ['id']

  return (
    <div className="space-y-4">
      <PageHeader description="Local demo-only inspection and cleanup of PostgreSQL demo data. Destructive actions require confirmation and a backup." />

      {environment ? (
        <Panel>
          <PanelHeader title="Database environment" />
          <p className="text-sm text-of-ink">
            {environment.dbName} @ {environment.host} · NODE_ENV=
            {environment.nodeEnv} · AUTH_MODE={environment.authMode}
          </p>
        </Panel>
      ) : null}

      {error ? (
        <p className="text-sm text-rose-700" role="alert">
          {error}
        </p>
      ) : null}
      {status ? (
        <p className="text-sm text-emerald-700" role="status">
          {status}
        </p>
      ) : null}

      <Panel>
        <PanelHeader
          title="Database overview"
          action={
            <PrimaryButton type="button" disabled={busy} onClick={() => void openResetPreview()}>
              Reset Demo Data
            </PrimaryButton>
          }
        />
        <div className="space-y-4">
          {grouped.map(([label, items]) => (
            <div key={label}>
              <p className="mb-2 text-xs font-semibold tracking-wide text-of-ink-muted uppercase">
                {label}
              </p>
              <div className="overflow-x-auto">
                <table className="min-w-full text-left text-sm">
                  <thead className="text-xs text-of-ink-muted uppercase">
                    <tr>
                      <th className="px-2 py-2">Friendly name</th>
                      <th className="px-2 py-2">Table</th>
                      <th className="px-2 py-2">Count</th>
                      <th className="px-2 py-2">View</th>
                      <th className="px-2 py-2">Edit</th>
                      <th className="px-2 py-2">Delete</th>
                    </tr>
                  </thead>
                  <tbody>
                    {items.map((table) => (
                      <tr
                        key={table.key}
                        className={`border-t border-of-border ${
                          selectedKey === table.key ? 'bg-of-primary-soft/30' : ''
                        }`}
                      >
                        <td className="px-2 py-2">
                          <button
                            type="button"
                            className="font-medium text-of-primary hover:underline"
                            disabled={!table.canView}
                            onClick={() => setSelectedKey(table.key)}
                          >
                            {table.friendlyName}
                          </button>
                        </td>
                        <td className="px-2 py-2 font-mono text-xs">
                          {table.tableName}
                        </td>
                        <td className="px-2 py-2">{table.recordCount}</td>
                        <td className="px-2 py-2">
                          <Badge tone={table.canView ? 'success' : 'neutral'}>
                            {table.canView ? 'Yes' : 'No'}
                          </Badge>
                        </td>
                        <td className="px-2 py-2">
                          <Badge tone={table.canEdit ? 'success' : 'neutral'}>
                            {table.canEdit ? 'Yes' : 'No'}
                          </Badge>
                        </td>
                        <td className="px-2 py-2">
                          <Badge tone={table.canDelete ? 'warning' : 'neutral'}>
                            {table.canDelete ? 'Yes' : 'No'}
                          </Badge>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ))}
        </div>
      </Panel>

      <Panel>
        <PanelHeader
          title="Table data viewer"
          description={
            selectedTable
              ? `${selectedTable.friendlyName} · ${total} records`
              : 'Select a table'
          }
          action={
            <div className="flex flex-wrap gap-2">
              <SecondaryButton
                type="button"
                disabled={busy || !selectedKey}
                onClick={() => void loadRows().catch((err) => setError(String(err)))}
              >
                Refresh
              </SecondaryButton>
              {selectedTable?.key === 'intakeRequest' && selectedIds.length === 1 ? (
                <PrimaryButton
                  type="button"
                  className="!bg-rose-700 hover:!bg-rose-800"
                  onClick={() =>
                    setDeleteConfirm({ mode: 'request', ids: selectedIds })
                  }
                >
                  Delete Business Request
                </PrimaryButton>
              ) : null}
              {selectedTable?.canDelete && selectedIds.length > 0 ? (
                <PrimaryButton
                  type="button"
                  className="!bg-rose-700 hover:!bg-rose-800"
                  onClick={() =>
                    setDeleteConfirm({ mode: 'rows', ids: selectedIds })
                  }
                >
                  Delete selected
                </PrimaryButton>
              ) : null}
            </div>
          }
        />

        <div className="mb-4 grid gap-3 md:grid-cols-[1fr_auto_auto]">
          <div>
            <FieldLabel htmlFor="demo-table">Table</FieldLabel>
            <TextSelect
              id="demo-table"
              value={selectedKey}
              onChange={(event) => setSelectedKey(event.target.value)}
            >
              {tables
                .filter((table) => table.canView)
                .map((table) => (
                  <option key={table.key} value={table.key}>
                    {table.friendlyName} ({table.recordCount})
                  </option>
                ))}
            </TextSelect>
          </div>
          <div>
            <FieldLabel htmlFor="demo-q">Search</FieldLabel>
            <TextInput
              id="demo-q"
              value={q}
              onChange={(event) => setQ(event.target.value)}
              placeholder="Filter rows"
            />
          </div>
          <div className="flex items-end">
            <PrimaryButton
              type="button"
              onClick={() => {
                setPage(1)
                void loadRows(selectedKey, 1, q).catch((err) =>
                  setError(
                    err instanceof ApiError ? err.message : 'Search failed',
                  ),
                )
              }}
            >
              Apply
            </PrimaryButton>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="min-w-full text-left text-sm">
            <thead className="text-xs text-of-ink-muted uppercase">
              <tr>
                <th className="px-2 py-2">Select</th>
                {columns.map((column) => (
                  <th key={column} className="px-2 py-2">
                    {column}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => {
                const id = String(row.id ?? row.key ?? '')
                return (
                  <tr key={id} className="border-t border-of-border">
                    <td className="px-2 py-2">
                      <input
                        type="checkbox"
                        checked={selectedIds.includes(id)}
                        onChange={(event) => {
                          setSelectedIds((current) =>
                            event.target.checked
                              ? [...current, id]
                              : current.filter((item) => item !== id),
                          )
                        }}
                      />
                    </td>
                    {columns.map((column) => (
                      <td key={column} className="px-2 py-2 align-top">
                        {column === 'id' || column === columns[0] ? (
                          <button
                            type="button"
                            className="text-left text-of-primary hover:underline"
                            onClick={() => {
                              setDetailRow(row)
                              const editable: Record<string, string> = {}
                              for (const field of selectedTable?.editableFields ?? []) {
                                editable[field] =
                                  typeof row[field] === 'string'
                                    ? String(row[field])
                                    : JSON.stringify(row[field] ?? '', null, 2)
                              }
                              setEditValues(editable)
                            }}
                          >
                            {cellPreview(row[column])}
                          </button>
                        ) : (
                          <span className="break-words">{cellPreview(row[column])}</span>
                        )}
                      </td>
                    ))}
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>

        <div className="mt-3 flex items-center justify-between gap-3 text-sm">
          <span className="text-of-ink-muted">
            Page {page} · {total} total
          </span>
          <div className="flex gap-2">
            <SecondaryButton
              type="button"
              disabled={page <= 1 || busy}
              onClick={() => {
                const next = page - 1
                setPage(next)
                void loadRows(selectedKey, next, q)
              }}
            >
              Previous
            </SecondaryButton>
            <SecondaryButton
              type="button"
              disabled={page * 25 >= total || busy}
              onClick={() => {
                const next = page + 1
                setPage(next)
                void loadRows(selectedKey, next, q)
              }}
            >
              Next
            </SecondaryButton>
          </div>
        </div>
      </Panel>

      {detailRow ? (
        <div className="fixed inset-0 z-40 flex justify-end bg-slate-900/30">
          <button
            type="button"
            className="h-full flex-1"
            aria-label="Close row detail"
            onClick={() => setDetailRow(null)}
          />
          <aside className="flex h-full w-full max-w-xl flex-col border-l border-of-border bg-of-surface shadow-of-panel">
            <div className="flex items-center justify-between border-b border-of-border px-5 py-4">
              <p className="font-semibold text-of-ink">Row detail</p>
              <SecondaryButton type="button" onClick={() => setDetailRow(null)}>
                Close
              </SecondaryButton>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4 space-y-3">
              {Object.entries(detailRow).map(([key, value]) => {
                const editable = selectedTable?.editableFields?.includes(key)
                if (editable) {
                  return (
                    <div key={key}>
                      <FieldLabel htmlFor={`edit-${key}`}>{key}</FieldLabel>
                      <TextTextarea
                        id={`edit-${key}`}
                        value={editValues[key] ?? ''}
                        onChange={(event) =>
                          setEditValues((current) => ({
                            ...current,
                            [key]: event.target.value,
                          }))
                        }
                      />
                    </div>
                  )
                }
                return (
                  <div key={key}>
                    <p className="text-xs font-medium uppercase text-of-ink-muted">
                      {key}
                    </p>
                    <pre className="mt-1 whitespace-pre-wrap break-words rounded-lg bg-of-canvas p-2 text-xs text-of-ink">
                      {typeof value === 'string'
                        ? value
                        : JSON.stringify(value, null, 2)}
                    </pre>
                  </div>
                )
              })}
            </div>
            <div className="flex flex-wrap gap-2 border-t border-of-border px-5 py-4">
              {selectedTable?.canEdit ? (
                <PrimaryButton
                  type="button"
                  disabled={busy}
                  onClick={() => void saveEdits()}
                >
                  Save changes
                </PrimaryButton>
              ) : null}
              {selectedTable?.key === 'intakeRequest' ? (
                <PrimaryButton
                  type="button"
                  className="!bg-rose-700 hover:!bg-rose-800"
                  onClick={() =>
                    setDeleteConfirm({
                      mode: 'request',
                      ids: [String(detailRow.id)],
                    })
                  }
                >
                  Delete Business Request
                </PrimaryButton>
              ) : null}
            </div>
          </aside>
        </div>
      ) : null}

      <ConfirmDialog
        open={Boolean(deleteConfirm)}
        title="Confirm deletion"
        message={
          <div className="space-y-2">
            <p>
              Table: <strong>{selectedTable?.friendlyName}</strong>
            </p>
            <p>
              Record(s):{' '}
              <span className="font-mono text-xs">
                {deleteConfirm?.ids.join(', ')}
              </span>
            </p>
            <p>
              {deleteConfirm?.mode === 'request'
                ? 'This deletes the full business request lifecycle (request, flows, conversation, staging, assessments, and related AI artifacts).'
                : 'Selected records will be permanently deleted where safe.'}
            </p>
          </div>
        }
        confirmLabel="Delete"
        destructive
        busy={busy}
        onCancel={() => {
          if (!busy) setDeleteConfirm(null)
        }}
        onConfirm={() => void confirmDelete()}
      />

      <ConfirmDialog
        open={resetOpen}
        title="Reset Demo Data"
        message={
          <div className="space-y-3">
            {resetPreview ? (
              <>
                <p>
                  Environment: {resetPreview.environment.dbName} @{' '}
                  {resetPreview.environment.host}
                </p>
                <p>Backup destination: {resetPreview.backupDestination}</p>
                <div>
                  <p className="font-medium text-of-ink">Will delete</p>
                  <ul className="mt-1 list-disc pl-5">
                    {Object.entries(resetPreview.counts.businessTransactions).map(
                      ([key, value]) => (
                        <li key={key}>
                          {key}: {value}
                        </li>
                      ),
                    )}
                    {includeAiOps
                      ? Object.entries(resetPreview.counts.aiOperations).map(
                          ([key, value]) => (
                            <li key={key}>
                              {key}: {value}
                            </li>
                          ),
                        )
                      : null}
                  </ul>
                </div>
                <div>
                  <p className="font-medium text-of-ink">Will preserve</p>
                  <ul className="mt-1 list-disc pl-5">
                    {resetPreview.willPreserve.map((item) => (
                      <li key={item}>{item}</li>
                    ))}
                  </ul>
                </div>
                <label className="flex items-center gap-2 text-of-ink">
                  <input
                    type="checkbox"
                    checked={includeAiOps}
                    onChange={(event) => setIncludeAiOps(event.target.checked)}
                  />
                  Also reset AI operational data
                </label>
                <div>
                  <FieldLabel htmlFor="reset-phrase">
                    Type RESET DEMO DATA to confirm
                  </FieldLabel>
                  <TextInput
                    id="reset-phrase"
                    value={resetPhrase}
                    onChange={(event) => setResetPhrase(event.target.value)}
                  />
                </div>
              </>
            ) : (
              <p>Loading preview…</p>
            )}
          </div>
        }
        confirmLabel="Reset Demo Data"
        destructive
        busy={busy}
        onCancel={() => {
          if (!busy) setResetOpen(false)
        }}
        onConfirm={() => void executeReset()}
      />
    </div>
  )
}
