import { useCallback, useEffect, useMemo, useState } from 'react'
import { ChevronDown, ChevronRight } from 'lucide-react'
import { PageHeader } from '../../components/layout/PageHeader'
import { MetricCard, MetricStrip } from '../../components/admin/MetricCard'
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

const FIVE_AREA_KEYS = [
  'platform',
  'flowRequestType',
  'projectCode',
  'expectedGoLiveDate',
  'expectedBusinessLogic',
] as const

const FIVE_AREA_KEY_SET = new Set<string>(FIVE_AREA_KEYS)

const BUSINESS_AREA_COPY: Record<string, { title: string; summary: string }> = {
  platform: {
    title: 'Technology',
    summary: 'Integration technology for the request (for example OIC or OMFT).',
  },
  flowRequestType: {
    title: 'Request type',
    summary: 'Whether this is a new capability or a change to an existing one.',
  },
  projectCode: {
    title: 'Project code',
    summary: 'Business project identifier used for delivery tracking.',
  },
  expectedGoLiveDate: {
    title: 'Expected go-live date',
    summary: 'Target date when the capability should be live — or confirmed TBD.',
  },
  expectedBusinessLogic: {
    title: 'Expected business logic',
    summary:
      'What the business needs accomplished — not how the solution is implemented.',
  },
}

export function AdminTemplatesPage() {
  const { permissions } = useAuth()
  const [fields, setFields] = useState<TemplateField[]>([])
  const [draftVersion, setDraftVersion] = useState<number | null>(null)
  const [publishedVersion, setPublishedVersion] = useState<number | null>(null)
  const [systemOpen, setSystemOpen] = useState(false)
  const [expandedFieldId, setExpandedFieldId] = useState<string | null>(null)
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

  const businessFields = useMemo(() => {
    const byKey = new Map(
      fields
        .filter((field) => FIVE_AREA_KEY_SET.has(field.fieldKey))
        .map((field) => [field.fieldKey, field]),
    )
    return FIVE_AREA_KEYS.map((key) => byKey.get(key)).filter(
      (field): field is TemplateField => Boolean(field),
    )
  }, [fields])

  const systemFields = useMemo(() => {
    const businessIds = new Set(businessFields.map((field) => field.id))
    return fields
      .filter((field) => !businessIds.has(field.id))
      .sort((a, b) => a.displayOrder - b.displayOrder)
  }, [fields, businessFields])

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
    <div className="of-page space-y-5">
      <PageHeader
        description="Intelligent Intake gathers five business information areas. Each area must be addressed before submission — a provided value or an explicit confirmed TBD both count."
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
        <p className="text-sm text-of-danger" role="alert">
          {error}
        </p>
      ) : null}

      <MetricStrip>
        <MetricCard
          emphasize
          label="Published version"
          value={publishedVersion ?? '—'}
        />
        <MetricCard
          emphasize
          label="Draft version"
          value={draftVersion ?? '—'}
        />
        <MetricCard
          emphasize
          label="Business areas"
          value={`${businessFields.length} / 5`}
          hint="All five must be addressed"
        />
        <MetricCard
          emphasize
          label="System fields"
          value={systemFields.length}
          hint="Identity & structural"
        />
      </MetricStrip>

      <Panel>
        <PanelHeader
          title="Five information areas"
          description="Technology, request type, project code, expected go-live date, and expected business logic. Expand an area to edit guidance. Changes autosave when you leave a field."
        />
        <div className="mb-4 rounded-lg border border-of-border bg-of-canvas px-3 py-2 text-sm text-of-ink-secondary">
          Submission readiness requires all five areas to be addressed. Confirmed
          TBD is acceptable when the business does not yet know a value.
        </div>
        <div className="space-y-2">
          {businessFields.map((field) => {
            const copy = BUSINESS_AREA_COPY[field.fieldKey]
            const open = expandedFieldId === field.id
            return (
              <div
                key={field.id}
                className="rounded-xl border border-of-border overflow-hidden"
              >
                <button
                  type="button"
                  className="flex w-full items-start gap-3 px-4 py-3 text-left hover:bg-of-canvas/80"
                  onClick={() =>
                    setExpandedFieldId((current) =>
                      current === field.id ? null : field.id,
                    )
                  }
                  aria-expanded={open}
                >
                  <span className="mt-0.5 text-of-ink-muted" aria-hidden>
                    {open ? (
                      <ChevronDown className="h-4 w-4" />
                    ) : (
                      <ChevronRight className="h-4 w-4" />
                    )}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-2">
                      <span className="font-medium text-of-ink">
                        {copy?.title ?? field.label}
                      </span>
                      <Badge tone="primary">Must be addressed</Badge>
                      {Array.isArray(field.allowedValues) &&
                      field.allowedValues.length > 0 ? (
                        <Badge tone="neutral">
                          {field.allowedValues.join(', ')}
                        </Badge>
                      ) : null}
                    </span>
                    <span className="mt-1 block text-sm text-of-ink-muted">
                      {copy?.summary ?? field.description ?? field.label}
                    </span>
                  </span>
                </button>
                {open ? (
                  <div className="border-t border-of-border bg-of-surface px-4 py-4">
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
                        <FieldLabel htmlFor={`example-${field.id}`}>
                          Example
                        </FieldLabel>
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
                          disabled={
                            field.structurallyEssential || field.systemManaged
                          }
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
                ) : null}
              </div>
            )
          })}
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
              Request title, requester, request date, and flow identifiers —
              not part of the five business areas.
            </p>
          </div>
          <span className="text-sm text-of-primary">
            {systemOpen ? 'Hide' : 'Show'}
          </span>
        </button>
        {systemOpen ? (
          <ul className="mt-4 m-0 list-none space-y-2 p-0">
            {systemFields.map((field) => (
              <li
                key={field.id}
                className="rounded-lg border border-of-border px-3 py-2 text-sm"
              >
                <span className="font-medium text-of-ink">{field.label}</span>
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

      <p className="m-0 text-xs text-of-ink-muted">
        Historical published template versions remain immutable. Editing updates
        the unpublished draft; publish to create the next active version.
      </p>
    </div>
  )
}
