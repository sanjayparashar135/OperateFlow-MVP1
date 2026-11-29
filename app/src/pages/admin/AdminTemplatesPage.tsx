import { useCallback, useEffect, useMemo, useState } from 'react'
import { PageHeader } from '../../components/layout/PageHeader'
import { Panel, PanelHeader } from '../../components/ui/Panel'
import {
  FieldLabel,
  PrimaryButton,
  TextSelect,
  TextTextarea,
} from '../../components/ui/Field'
import { Badge } from '../../components/ui/Badge'
import { useAuth } from '../../context/AuthContext'
import { apiRequest, ApiError } from '../../lib/api'

interface TemplateField {
  id: string
  fieldKey: string
  label: string
  scope: string
  platform: string | null
  requestType: string | null
  groupKey: string
  requiredMode: string
  dataType?: string
  allowedValues?: string[] | null
  aiGuidance: string
  exampleText: string
  structurallyEssential: boolean
  systemManaged: boolean
  displayOrder: number
  description?: string
}

const FIVE_AREA_KEYS = new Set([
  'platform',
  'flowRequestType',
  'projectCode',
  'expectedGoLiveDate',
  'expectedBusinessLogic',
])

function resolutionLabel(field: TemplateField): string {
  if (field.systemManaged && field.fieldKey !== 'platform' && field.fieldKey !== 'flowRequestType') {
    return 'System-managed'
  }
  if (FIVE_AREA_KEYS.has(field.fieldKey)) {
    return 'Must be addressed (PROVIDED or CONFIRMED_TBD)'
  }
  return field.requiredMode
}

export function AdminTemplatesPage() {
  const { permissions } = useAuth()
  const [fields, setFields] = useState<TemplateField[]>([])
  const [draftVersion, setDraftVersion] = useState<number | null>(null)
  const [publishedVersion, setPublishedVersion] = useState<number | null>(null)
  const [systemOpen, setSystemOpen] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const refresh = useCallback(async () => {
    const [draft, published] = await Promise.all([
      apiRequest<{
        template: { version: number; fields: TemplateField[] }
      }>('/api/v1/admin/templates/draft'),
      apiRequest<{
        template: { version: number; fields: TemplateField[] }
      }>('/api/v1/templates/current'),
    ])
    setDraftVersion(draft.template.version)
    setFields(draft.template.fields)
    setPublishedVersion(published.template.version)
  }, [])

  useEffect(() => {
    if (!permissions?.canConfigureTemplates) return
    void refresh().catch((err) =>
      setError(
        err instanceof ApiError ? err.message : 'Failed to load template data',
      ),
    )
  }, [permissions, refresh])

  const businessFields = useMemo(
    () =>
      fields
        .filter(
          (field) =>
            FIVE_AREA_KEYS.has(field.fieldKey) ||
            (field.scope === 'PROJECT' &&
              field.groupKey === 'business' &&
              !field.systemManaged),
        )
        .sort((a, b) => a.displayOrder - b.displayOrder),
    [fields],
  )

  const systemFields = useMemo(() => {
    const businessIds = new Set(
      fields
        .filter(
          (field) =>
            FIVE_AREA_KEYS.has(field.fieldKey) ||
            (field.scope === 'PROJECT' &&
              field.groupKey === 'business' &&
              !field.systemManaged),
        )
        .map((field) => field.id),
    )
    return fields
      .filter((field) => !businessIds.has(field.id))
      .sort((a, b) => a.displayOrder - b.displayOrder)
  }, [fields])

  if (!permissions?.canConfigureTemplates) {
    return (
      <Panel>
        <p className="text-sm text-of-ink-muted">
          Template management is available to administrators only.
        </p>
      </Panel>
    )
  }

  async function saveField(
    fieldId: string,
    patch: Partial<
      Pick<TemplateField, 'aiGuidance' | 'exampleText' | 'requiredMode'>
    >,
  ) {
    setError(null)
    try {
      await apiRequest(`/api/v1/admin/templates/draft/fields/${fieldId}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      })
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Field update failed')
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader
        description="Simplified Intelligent Intake template — five business information areas for delivery assessment."
        actions={
          <PrimaryButton
            type="button"
            onClick={() => {
              void apiRequest('/api/v1/admin/templates/publish', {
                method: 'POST',
              })
                .then(() => {
                  setMessage('Template published')
                  return refresh()
                })
                .catch((err) =>
                  setError(
                    err instanceof ApiError ? err.message : 'Publish failed',
                  ),
                )
            }}
          >
            Publish draft
          </PrimaryButton>
        }
      />

      {message ? (
        <p className="text-sm text-emerald-700" role="status">
          {message}
        </p>
      ) : null}
      {error ? (
        <p className="text-sm text-rose-700" role="alert">
          {error}
        </p>
      ) : null}

      <div className="grid gap-3 sm:grid-cols-3">
        <div className="rounded-xl border border-of-border bg-of-surface px-4 py-3">
          <p className="m-0 text-xs text-of-ink-muted">Active published version</p>
          <p className="mt-1 m-0 text-lg font-semibold text-of-ink">
            {publishedVersion ?? '—'}
          </p>
        </div>
        <div className="rounded-xl border border-of-border bg-of-surface px-4 py-3">
          <p className="m-0 text-xs text-of-ink-muted">Editable draft version</p>
          <p className="mt-1 m-0 text-lg font-semibold text-of-ink">
            {draftVersion ?? '—'}
          </p>
        </div>
        <div className="rounded-xl border border-of-border bg-of-surface px-4 py-3">
          <p className="m-0 text-xs text-of-ink-muted">Business information areas</p>
          <p className="mt-1 m-0 text-lg font-semibold text-of-ink">
            {businessFields.length}
          </p>
        </div>
      </div>

      <Panel>
        <PanelHeader
          title="Five information areas"
          description="Technology, request type, project code, expected go-live date, and expected business logic."
        />
        <div className="space-y-4">
          {businessFields.map((field) => (
            <div
              key={field.id}
              className="rounded-xl border border-of-border p-4"
            >
              <div className="mb-3 flex flex-wrap items-center gap-2">
                <p className="m-0 font-medium text-of-ink">{field.label}</p>
                <Badge tone="neutral">{field.fieldKey}</Badge>
                <Badge tone="primary">{resolutionLabel(field)}</Badge>
                {Array.isArray(field.allowedValues) &&
                field.allowedValues.length > 0 ? (
                  <Badge tone="neutral">
                    Values: {field.allowedValues.join(', ')}
                  </Badge>
                ) : null}
              </div>
              <div className="grid gap-3 md:grid-cols-2">
                <div className="md:col-span-2">
                  <FieldLabel htmlFor={`guidance-${field.id}`}>
                    Field guidance
                  </FieldLabel>
                  <TextTextarea
                    id={`guidance-${field.id}`}
                    value={field.aiGuidance}
                    onChange={(event) => {
                      const value = event.target.value
                      setFields((current) =>
                        current.map((item) =>
                          item.id === field.id
                            ? { ...item, aiGuidance: value }
                            : item,
                        ),
                      )
                    }}
                    onBlur={(event) => {
                      void saveField(field.id, {
                        aiGuidance: event.target.value,
                      })
                    }}
                  />
                </div>
                <div>
                  <FieldLabel htmlFor={`example-${field.id}`}>Example</FieldLabel>
                  <TextTextarea
                    id={`example-${field.id}`}
                    value={field.exampleText}
                    onChange={(event) => {
                      const value = event.target.value
                      setFields((current) =>
                        current.map((item) =>
                          item.id === field.id
                            ? { ...item, exampleText: value }
                            : item,
                        ),
                      )
                    }}
                    onBlur={(event) => {
                      void saveField(field.id, {
                        exampleText: event.target.value,
                      })
                    }}
                  />
                </div>
                <div>
                  <FieldLabel htmlFor={`mode-${field.id}`}>
                    Required mode
                  </FieldLabel>
                  <TextSelect
                    id={`mode-${field.id}`}
                    value={field.requiredMode}
                    disabled={field.structurallyEssential || field.systemManaged}
                    onChange={(event) => {
                      const value = event.target.value
                      setFields((current) =>
                        current.map((item) =>
                          item.id === field.id
                            ? { ...item, requiredMode: value }
                            : item,
                        ),
                      )
                      void saveField(field.id, { requiredMode: value })
                    }}
                  >
                    <option value="MANDATORY">Mandatory</option>
                    <option value="OPTIONAL">Optional</option>
                    <option value="CONDITIONAL">Conditional</option>
                  </TextSelect>
                </div>
              </div>
            </div>
          ))}
        </div>
      </Panel>

      <Panel>
        <button
          type="button"
          className="flex w-full items-center justify-between gap-3 text-left"
          onClick={() => setSystemOpen((open) => !open)}
        >
          <div>
            <p className="m-0 text-base font-semibold text-of-ink">
              System-managed & identity fields
            </p>
            <p className="mt-1 m-0 text-sm text-of-ink-muted">
              Request title, requester, request date, and flow identifiers.
            </p>
          </div>
          <span className="text-sm text-of-primary">
            {systemOpen ? 'Hide' : 'Show'}
          </span>
        </button>
        {systemOpen ? (
          <ul className="mt-4 m-0 space-y-2 p-0 list-none">
            {systemFields.map((field) => (
              <li
                key={field.id}
                className="rounded-lg border border-of-border px-3 py-2 text-sm"
              >
                <span className="font-medium text-of-ink">{field.label}</span>
                <span className="text-of-ink-muted"> · {field.fieldKey}</span>
                {field.systemManaged ? (
                  <Badge tone="neutral" className="ml-2">
                    System
                  </Badge>
                ) : null}
              </li>
            ))}
          </ul>
        ) : null}
      </Panel>

      <p className="text-xs text-of-ink-muted">
        Historical published template versions remain immutable. Editing updates
        the unpublished draft; publish to create the next active version.
      </p>
    </div>
  )
}
