import { useEffect, useMemo, useState } from 'react'
import { Database, ShieldAlert } from 'lucide-react'
import { PageHeader } from '../../components/layout/PageHeader'
import { SideDrawer } from '../../components/admin/SideDrawer'
import { Panel, PanelHeader } from '../../components/ui/Panel'
import { Badge } from '../../components/ui/Badge'
import { EmptyState } from '../../components/ui/EmptyState'
import {
  DangerButton,
  FieldLabel,
  PrimaryButton,
  SecondaryButton,
  TextInput,
  TextSelect,
  TextTextarea,
} from '../../components/ui/Field'
import { ConfirmDialog } from '../../components/ui/ConfirmDialog'
import { apiRequest, ApiError } from '../../lib/api'
import {
  executeDemoDeliveryReset,
  fetchDemoDeliveryResetPreview,
  type ResourceAllocationsResetPreview,
} from '../../lib/delivery-api'
import {
  isDisposableTestRequestArtifact,
  isEvaluationRequestArtifact,
} from '../../lib/test-artifacts'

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

function formatRecordCount(count: number): string {
  return `${count.toLocaleString()} record${count === 1 ? '' : 's'}`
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
  const [resourceResetPreview, setResourceResetPreview] =
    useState<ResourceAllocationsResetPreview | null>(null)
  const [resourceResetOpen, setResourceResetOpen] = useState(false)
  const [resourceResetPhrase, setResourceResetPhrase] = useState('')
  const [deleteConfirm, setDeleteConfirm] = useState<{
    mode: 'rows' | 'request'
    ids: string[]
  } | null>(null)
  const [showEvaluationArtifacts, setShowEvaluationArtifacts] = useState(false)

  const selectedTable = useMemo(
    () => tables.find((table) => table.key === selectedKey) ?? null,
    [tables, selectedKey],
  )

  const supportsEvaluationFilter = selectedKey === 'intakeRequest'

  const visibleRows = useMemo(() => {
    if (!supportsEvaluationFilter || showEvaluationArtifacts) return rows
    return rows.filter((row) => !isDisposableTestRequestArtifact(row))
  }, [rows, showEvaluationArtifacts, supportsEvaluationFilter])

  const hiddenEvaluationCount = useMemo(() => {
    if (!supportsEvaluationFilter || showEvaluationArtifacts) return 0
    return rows.filter((row) => isDisposableTestRequestArtifact(row)).length
  }, [rows, showEvaluationArtifacts, supportsEvaluationFilter])

  const grouped = useMemo(() => {
    const map = new Map<string, DemoTable[]>()
    for (const table of tables) {
      const list = map.get(table.categoryLabel) ?? []
      list.push(table)
      map.set(table.categoryLabel, list)
    }
    return [...map.entries()]
  }, [tables])

  const totalRecords = useMemo(
    () => tables.reduce((sum, table) => sum + table.recordCount, 0),
    [tables],
  )

  const isDemoMode = environment?.authMode === 'demo'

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

  function openRowDetail(row: Record<string, unknown>) {
    setDetailRow(row)
    const editable: Record<string, string> = {}
    for (const field of selectedTable?.editableFields ?? []) {
      editable[field] =
        typeof row[field] === 'string'
          ? String(row[field])
          : JSON.stringify(row[field] ?? '', null, 2)
    }
    setEditValues(editable)
  }

  const columns = rows[0] ? Object.keys(rows[0]).slice(0, 8) : ['id']
  const detailId = detailRow
    ? String(detailRow.id ?? detailRow.key ?? '')
    : ''

  return (
    <div className="of-page space-y-5">
      <PageHeader description="Local demo-only inspection and cleanup of PostgreSQL demo data. Destructive actions require confirmation and a backup." />

      {environment ? (
        <Panel>
          <PanelHeader
            title="Database environment"
            description={`${environment.dbName} @ ${environment.host}`}
            action={
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone={environment.nodeEnv === 'production' ? 'danger' : 'neutral'}>
                  NODE_ENV={environment.nodeEnv}
                </Badge>
                <Badge tone={isDemoMode ? 'primary' : 'warning'}>
                  {isDemoMode ? 'Demo Mode' : `AUTH_MODE=${environment.authMode}`}
                </Badge>
              </div>
            }
          />
          <p className="m-0 text-sm text-of-ink-muted">
            Demo data tools are intended for local demonstration environments.
            Server authorization still applies to every destructive operation.
          </p>
        </Panel>
      ) : null}

      {error ? (
        <p className="text-sm text-of-danger" role="alert">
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
          description={
            tables.length === 0
              ? 'Loading table directory…'
              : `${tables.length} tables · ${formatRecordCount(totalRecords)} across catalog`
          }
        />
        {tables.length === 0 ? (
          <EmptyState
            icon={Database}
            title="No tables loaded"
            description="The demo-data table directory will appear once the administrator API responds."
          />
        ) : (
          <div className="space-y-5">
            {grouped.map(([label, items]) => {
              const groupCount = items.reduce(
                (sum, table) => sum + table.recordCount,
                0,
              )
              return (
                <div key={label}>
                  <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                    <p className="m-0 text-xs font-semibold tracking-wide text-of-ink-muted uppercase">
                      {label}
                    </p>
                    <span className="text-xs text-of-ink-muted">
                      {formatRecordCount(groupCount)}
                    </span>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="of-table">
                      <thead>
                        <tr>
                          <th>Friendly name</th>
                          <th>Table</th>
                          <th>Records</th>
                          <th>View</th>
                          <th>Edit</th>
                          <th>Delete</th>
                        </tr>
                      </thead>
                      <tbody>
                        {items.map((table) => (
                          <tr
                            key={table.key}
                            className={
                              selectedKey === table.key
                                ? 'bg-of-primary-soft/30'
                                : undefined
                            }
                          >
                            <td>
                              <button
                                type="button"
                                className="font-medium text-of-primary hover:underline disabled:cursor-not-allowed disabled:opacity-50"
                                disabled={!table.canView}
                                onClick={() => setSelectedKey(table.key)}
                              >
                                {table.friendlyName}
                              </button>
                            </td>
                            <td className="font-mono text-xs text-of-ink-secondary">
                              {table.tableName}
                            </td>
                            <td>
                              <span className="tabular-nums text-of-ink">
                                {table.recordCount.toLocaleString()}
                              </span>
                              <span className="ml-1 text-xs text-of-ink-muted">
                                {table.recordCount === 1 ? 'record' : 'records'}
                              </span>
                            </td>
                            <td>
                              <Badge tone={table.canView ? 'success' : 'neutral'}>
                                {table.canView ? 'Yes' : 'No'}
                              </Badge>
                            </td>
                            <td>
                              <Badge tone={table.canEdit ? 'success' : 'neutral'}>
                                {table.canEdit ? 'Yes' : 'No'}
                              </Badge>
                            </td>
                            <td>
                              <Badge
                                tone={table.canDelete ? 'warning' : 'neutral'}
                              >
                                {table.canDelete ? 'Yes' : 'No'}
                              </Badge>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </Panel>

      <Panel>
        <PanelHeader
          title="Table data viewer"
          description={
            selectedTable
              ? `${selectedTable.friendlyName} · ${visibleRows.length} shown${
                  hiddenEvaluationCount > 0
                    ? ` · ${hiddenEvaluationCount} evaluation artifact${
                        hiddenEvaluationCount === 1 ? '' : 's'
                      } hidden`
                    : ''
                } · ${total.toLocaleString()} loaded`
              : 'Select a table'
          }
          action={
            <div className="flex flex-wrap gap-2">
              {supportsEvaluationFilter ? (
                <SecondaryButton
                  type="button"
                  onClick={() =>
                    setShowEvaluationArtifacts((value) => !value)
                  }
                >
                  {showEvaluationArtifacts
                    ? 'Hide evaluation artifacts'
                    : 'Show all records'}
                </SecondaryButton>
              ) : null}
              <SecondaryButton
                type="button"
                disabled={busy || !selectedKey}
                onClick={() => void loadRows().catch((err) => setError(String(err)))}
              >
                Refresh
              </SecondaryButton>
              {selectedTable?.key === 'intakeRequest' && selectedIds.length === 1 ? (
                <DangerButton
                  type="button"
                  onClick={() =>
                    setDeleteConfirm({ mode: 'request', ids: selectedIds })
                  }
                >
                  Delete Business Request
                </DangerButton>
              ) : null}
              {selectedTable?.canDelete && selectedIds.length > 0 ? (
                <DangerButton
                  type="button"
                  onClick={() =>
                    setDeleteConfirm({ mode: 'rows', ids: selectedIds })
                  }
                >
                  Delete selected
                </DangerButton>
              ) : null}
            </div>
          }
        />

        <div className="mb-4 grid gap-3 md:grid-cols-[1fr_auto_auto]">
          <div>
            <FieldLabel htmlFor="demo-table" showOptionalHint={false}>
              Table
            </FieldLabel>
            <TextSelect
              id="demo-table"
              value={selectedKey}
              onChange={(event) => setSelectedKey(event.target.value)}
            >
              {tables
                .filter((table) => table.canView)
                .map((table) => (
                  <option key={table.key} value={table.key}>
                    {table.friendlyName} ({formatRecordCount(table.recordCount)})
                  </option>
                ))}
            </TextSelect>
          </div>
          <div>
            <FieldLabel htmlFor="demo-q" showOptionalHint={false}>
              Search
            </FieldLabel>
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

        {!selectedKey ? (
          <EmptyState
            icon={Database}
            title="Select a table"
            description="Choose a viewable table from the directory or the selector above."
          />
        ) : visibleRows.length === 0 ? (
          <EmptyState
            icon={Database}
            title="No rows to display"
            description={
              hiddenEvaluationCount > 0
                ? `${hiddenEvaluationCount} evaluation artifact${
                    hiddenEvaluationCount === 1 ? '' : 's'
                  } hidden on this page. Show all records to include them.`
                : q.trim()
                  ? 'No rows matched the current search.'
                  : 'This table has no rows on the current page.'
            }
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="of-table">
              <thead>
                <tr>
                  <th>Select</th>
                  {columns.map((column) => (
                    <th key={column}>{column}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {visibleRows.map((row) => {
                  const id = String(row.id ?? row.key ?? '')
                  const evaluationArtifact = isEvaluationRequestArtifact(row)
                  return (
                    <tr key={id}>
                      <td>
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
                        <td key={column}>
                          {column === 'id' || column === columns[0] ? (
                            <button
                              type="button"
                              className="text-left text-of-primary hover:underline"
                              onClick={() => openRowDetail(row)}
                            >
                              {cellPreview(row[column])}
                            </button>
                          ) : column === 'publicId' && evaluationArtifact ? (
                            <span className="inline-flex flex-wrap items-center gap-2">
                              <span className="break-words">
                                {cellPreview(row[column])}
                              </span>
                              <Badge tone="warning">Evaluation</Badge>
                            </span>
                          ) : (
                            <span className="break-words">
                              {cellPreview(row[column])}
                            </span>
                          )}
                        </td>
                      ))}
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}

        <div className="mt-3 flex items-center justify-between gap-3 text-sm">
          <span className="text-of-ink-muted">
            Page {page} · {total.toLocaleString()} total
            {selectedIds.length > 0
              ? ` · ${selectedIds.length} selected`
              : ''}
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

      <SideDrawer
        open={Boolean(detailRow)}
        title="Row detail"
        subtitle={
          selectedTable
            ? `${selectedTable.friendlyName}${detailId ? ` · ${detailId}` : ''}`
            : undefined
        }
        size="lg"
        onClose={() => {
          if (!busy) setDetailRow(null)
        }}
        footer={
          <>
            {selectedTable?.canEdit ? (
              <PrimaryButton
                type="button"
                disabled={busy}
                onClick={() => void saveEdits()}
              >
                Save changes
              </PrimaryButton>
            ) : null}
            {selectedTable?.key === 'intakeRequest' && detailRow ? (
              <DangerButton
                type="button"
                disabled={busy}
                onClick={() =>
                  setDeleteConfirm({
                    mode: 'request',
                    ids: [String(detailRow.id)],
                  })
                }
              >
                Delete Business Request
              </DangerButton>
            ) : null}
            <SecondaryButton
              type="button"
              disabled={busy}
              onClick={() => setDetailRow(null)}
            >
              Close
            </SecondaryButton>
          </>
        }
      >
        {detailRow ? (
          <div className="space-y-3">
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
                  <p className="m-0 text-xs font-medium uppercase text-of-ink-muted">
                    {key}
                  </p>
                  <pre className="of-readonly mt-1 text-xs text-of-ink">
                    {typeof value === 'string'
                      ? value
                      : JSON.stringify(value, null, 2)}
                  </pre>
                </div>
              )
            })}
          </div>
        ) : null}
      </SideDrawer>

      <Panel>
        <PanelHeader title="Demo tools" />
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0 space-y-1">
            <p className="m-0 text-sm font-medium text-of-ink">
              Reset Demo Delivery
            </p>
            <p className="m-0 text-sm text-of-ink-muted">
              Releases demo-eligible delivery assignments and returns affected
              requests to Ready for Delivery Planning. Preserves business
              history, approvals, estimates, and baseline workload.
            </p>
          </div>
          <SecondaryButton
            type="button"
            disabled={busy || !isDemoMode}
            onClick={() => {
              void (async () => {
                setBusy(true)
                setError(null)
                try {
                  const preview = await fetchDemoDeliveryResetPreview()
                  setResourceResetPreview(preview)
                  setResourceResetPhrase('')
                  setResourceResetOpen(true)
                } catch (err) {
                  setError(
                    err instanceof ApiError
                      ? err.message
                      : 'Unable to preview resource allocation reset',
                  )
                } finally {
                  setBusy(false)
                }
              })()
            }}
          >
            Reset Demo Delivery
          </SecondaryButton>
        </div>
      </Panel>

      <Panel className="border-rose-200/80">
        <PanelHeader
          title="Danger zone"
          description="Irreversible bulk operations. A local backup is created before reset. Typed confirmation is required."
          action={
            <Badge tone="danger">
              <span className="inline-flex items-center gap-1">
                <ShieldAlert className="h-3.5 w-3.5" aria-hidden />
                Destructive
              </span>
            </Badge>
          }
        />
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0 space-y-1">
            <p className="m-0 text-sm font-medium text-of-ink">Reset Demo Data</p>
            <p className="m-0 text-sm text-of-ink-muted">
              Clears business transaction data for a clean demonstration baseline.
              Configuration, users, and published AI assets remain preserved unless
              you explicitly include AI operational data in the confirmation dialog.
              Server authorization and environment safeguards still apply.
            </p>
          </div>
          <DangerButton
            type="button"
            disabled={busy}
            onClick={() => void openResetPreview()}
          >
            Reset Demo Data
          </DangerButton>
        </div>
      </Panel>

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

      <ConfirmDialog
        open={resourceResetOpen}
        title="Reset Demo Delivery"
        message={
          <div className="space-y-3">
            {resourceResetPreview ? (
              <>
                <p>
                  Allocations affected:{' '}
                  {resourceResetPreview.counts.allocationsAffected}. Requests
                  affected: {resourceResetPreview.counts.requestsAffected}.
                  Resources becoming available:{' '}
                  {resourceResetPreview.counts.resourcesBecomingAvailable}.
                </p>
                {resourceResetPreview.resourcesBecomingAvailable.length > 0 ? (
                  <p className="m-0 text-sm text-of-ink-secondary">
                    {resourceResetPreview.resourcesBecomingAvailable.join(', ')}
                  </p>
                ) : null}
                <div>
                  <p className="font-medium text-of-ink">Will clear</p>
                  <ul className="mt-1 list-disc pl-5">
                    {resourceResetPreview.willClear.map((item) => (
                      <li key={item}>{item}</li>
                    ))}
                  </ul>
                </div>
                <div>
                  <p className="font-medium text-of-ink">Will preserve</p>
                  <ul className="mt-1 list-disc pl-5">
                    {resourceResetPreview.willPreserve.map((item) => (
                      <li key={item}>{item}</li>
                    ))}
                  </ul>
                </div>
                <div>
                  <FieldLabel htmlFor="resource-reset-phrase">
                    Type RESET DEMO DELIVERY to confirm
                  </FieldLabel>
                  <TextInput
                    id="resource-reset-phrase"
                    value={resourceResetPhrase}
                    onChange={(event) =>
                      setResourceResetPhrase(event.target.value)
                    }
                    autoComplete="off"
                  />
                </div>
              </>
            ) : (
              <p>Loading preview…</p>
            )}
          </div>
        }
        confirmLabel="Reset demo delivery"
        destructive
        busy={busy}
        confirmDisabled={
          resourceResetPhrase.trim() !== 'RESET DEMO DELIVERY'
        }
        onCancel={() => {
          if (!busy) setResourceResetOpen(false)
        }}
        onConfirm={() => {
          void (async () => {
            setBusy(true)
            setError(null)
            try {
              await executeDemoDeliveryReset(resourceResetPhrase.trim())
              setStatus('Demo delivery reset completed.')
              setResourceResetOpen(false)
              await loadTables()
            } catch (err) {
              setError(
                err instanceof ApiError
                  ? err.message
                  : 'Demo delivery reset failed',
              )
            } finally {
              setBusy(false)
            }
          })()
        }}
      />
    </div>
  )
}
