import { useCallback, useState } from 'react'
import { apiRequest, ApiError } from '../lib/api'
import type { IntegrationKind } from '../components/integrations/IntegrationRecordDrawer'

export function useIntegrationDrawer() {
  const [open, setOpen] = useState(false)
  const [kind, setKind] = useState<IntegrationKind>('servicenow')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [label, setLabel] = useState<string | null>(null)
  const [record, setRecord] = useState<Record<string, unknown> | null>(null)

  const close = useCallback(() => {
    setOpen(false)
  }, [])

  const openRecord = useCallback(async (nextKind: IntegrationKind, id: string) => {
    setKind(nextKind)
    setOpen(true)
    setLoading(true)
    setError(null)
    setRecord(null)
    setLabel(null)
    try {
      const path =
        nextKind === 'servicenow'
          ? `/api/v1/integrations/servicenow/${encodeURIComponent(id)}`
          : `/api/v1/integrations/jira/${encodeURIComponent(id)}`
      const data = await apiRequest<{
        label: string
        record: Record<string, unknown>
      }>(path)
      setLabel(data.label)
      setRecord(data.record)
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to load record')
    } finally {
      setLoading(false)
    }
  }, [])

  return {
    open,
    kind,
    loading,
    error,
    label,
    record,
    openRecord,
    close,
  }
}
