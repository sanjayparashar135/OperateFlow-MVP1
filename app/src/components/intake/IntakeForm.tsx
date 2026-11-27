import { useEffect, useMemo, useState } from 'react'
import { Badge } from '../ui/Badge'
import { Panel, PanelHeader } from '../ui/Panel'
import {
  FieldHint,
  FieldLabel,
  PrimaryButton,
  SecondaryButton,
  TextInput,
  TextSelect,
  TextTextarea,
} from '../ui/Field'

export interface TemplateField {
  id: string
  fieldKey: string
  scope: 'PROJECT' | 'FLOW'
  platform: 'OIC' | 'OMFT' | null
  requestType: 'NEW' | 'ENHANCEMENT' | null
  groupKey: string
  label: string
  dataType: string
  allowedValues?: string[] | null
  requiredMode: 'MANDATORY' | 'OPTIONAL' | 'CONDITIONAL'
  condition?: { fieldKey?: string; equals?: string } | null
  displayOrder: number
  aiGuidance?: string
  exampleText?: string
  systemManaged: boolean
}

export interface IntakeFlowView {
  id: string
  flowKey: string
  name: string
  platform: 'OIC' | 'OMFT'
  requestType: 'NEW' | 'ENHANCEMENT'
  values: Record<string, unknown>
}

interface IntakeFormProps {
  fields: TemplateField[]
  projectValues: Record<string, unknown>
  flows: IntakeFlowView[]
  completenessPercent: number
  missingCount: number
  saving: boolean
  highlightedKeys?: string[]
  onSaveProject: (values: Record<string, unknown>) => Promise<void>
  onAddFlow: (input: {
    name: string
    platform: 'OIC' | 'OMFT'
    requestType: 'NEW' | 'ENHANCEMENT'
  }) => Promise<void>
  onUpdateFlow: (
    flowId: string,
    input: {
      name?: string
      platform?: 'OIC' | 'OMFT'
      requestType?: 'NEW' | 'ENHANCEMENT'
      values?: Record<string, unknown>
      confirmDiscardIncompatible?: boolean
    },
  ) => Promise<void>
  onDeleteFlow: (flowId: string) => Promise<void>
}

function isEmpty(value: unknown): boolean {
  if (value === null || value === undefined) return true
  if (typeof value === 'string') return value.trim().length === 0
  if (Array.isArray(value)) return value.length === 0
  return false
}

function conditionMet(
  field: TemplateField,
  values: Record<string, unknown>,
): boolean {
  if (field.requiredMode !== 'CONDITIONAL' || !field.condition?.fieldKey) {
    return true
  }
  if (field.condition.equals !== undefined) {
    return String(values[field.condition.fieldKey] ?? '') === field.condition.equals
  }
  return !isEmpty(values[field.condition.fieldKey])
}

function FieldControl({
  field,
  value,
  onChange,
  disabled,
}: {
  field: TemplateField
  value: unknown
  onChange: (value: unknown) => void
  disabled?: boolean
}) {
  const allowed = Array.isArray(field.allowedValues) ? field.allowedValues : []

  if (field.dataType === 'TEXT') {
    return (
      <TextTextarea
        id={field.fieldKey}
        value={String(value ?? '')}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
      />
    )
  }

  if (field.dataType === 'ENUM') {
    return (
      <TextSelect
        id={field.fieldKey}
        value={String(value ?? '')}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
      >
        <option value="">Select…</option>
        {allowed.map((option) => (
          <option key={option} value={option}>
            {option}
          </option>
        ))}
      </TextSelect>
    )
  }

  if (field.dataType === 'MULTI_ENUM') {
    const selected = Array.isArray(value) ? (value as string[]) : []
    return (
      <div className="flex flex-wrap gap-3">
        {allowed.map((option) => {
          const checked = selected.includes(option)
          return (
            <label key={option} className="inline-flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={checked}
                disabled={disabled}
                onChange={(event) => {
                  if (event.target.checked) {
                    onChange([...selected, option])
                  } else {
                    onChange(selected.filter((item) => item !== option))
                  }
                }}
              />
              {option}
            </label>
          )
        })}
      </div>
    )
  }

  return (
    <TextInput
      id={field.fieldKey}
      type={field.dataType === 'DATE' ? 'date' : 'text'}
      value={String(value ?? '')}
      disabled={disabled}
      onChange={(event) => onChange(event.target.value)}
    />
  )
}

export function IntakeForm({
  fields,
  projectValues,
  flows,
  completenessPercent,
  missingCount,
  saving,
  highlightedKeys = [],
  onSaveProject,
  onAddFlow,
  onUpdateFlow,
  onDeleteFlow,
}: IntakeFormProps) {
  const [draftProject, setDraftProject] = useState(projectValues)
  const [activeFlowId, setActiveFlowId] = useState<string | null>(
    flows[0]?.id ?? null,
  )
  const [newFlowName, setNewFlowName] = useState('')
  const [newPlatform, setNewPlatform] = useState<'OIC' | 'OMFT'>('OIC')
  const [newType, setNewType] = useState<'NEW' | 'ENHANCEMENT'>('NEW')
  const [dirty, setDirty] = useState(false)
  const highlight = new Set(highlightedKeys)

  useEffect(() => {
    setDraftProject(projectValues)
    setDirty(false)
  }, [projectValues])

  useEffect(() => {
    if (!flows.some((flow) => flow.id === activeFlowId)) {
      setActiveFlowId(flows[0]?.id ?? null)
    }
  }, [flows, activeFlowId])

  const projectFields = useMemo(
    () =>
      fields
        .filter((field) => field.scope === 'PROJECT')
        .filter((field) => conditionMet(field, draftProject))
        .sort((a, b) => a.displayOrder - b.displayOrder),
    [fields, draftProject],
  )

  const activeFlow = flows.find((flow) => flow.id === activeFlowId) ?? null

  const flowDetailFields = useMemo(() => {
    if (!activeFlow) return []
    return fields
      .filter((field) => field.scope === 'FLOW')
      .filter((field) => {
        // Include common flow fields (null platform/requestType) and matching specifics.
        if (field.platform && field.platform !== activeFlow.platform) return false
        if (field.requestType && field.requestType !== activeFlow.requestType) {
          return false
        }
        if (field.systemManaged) return false
        return conditionMet(field, {
          ...draftProject,
          ...activeFlow.values,
        })
      })
      .sort((a, b) => a.displayOrder - b.displayOrder)
  }, [fields, activeFlow, draftProject])

  function fieldClass(fieldKey: string, dataType: string) {
    const base = dataType === 'TEXT' ? 'md:col-span-2' : ''
    return highlight.has(fieldKey)
      ? `${base} rounded-lg ring-2 ring-of-primary/30`.trim()
      : base
  }

  return (
    <div className="space-y-6">
      <Panel>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-sm font-medium text-of-ink">Form completeness</p>
            <p className="mt-1 text-sm text-of-ink-muted">
              {missingCount === 0
                ? 'All applicable required fields are complete.'
                : `${missingCount} required item(s) remaining.`}
            </p>
          </div>
          <Badge tone={completenessPercent === 100 ? 'success' : 'primary'}>
            {completenessPercent}%
          </Badge>
        </div>
        <div className="mt-4 h-2 overflow-hidden rounded-full bg-of-canvas">
          <div
            className="h-full rounded-full bg-of-primary transition-all"
            style={{ width: `${completenessPercent}%` }}
          />
        </div>
      </Panel>

      <Panel>
        <PanelHeader
          title="Project information"
          description="Capture enough context for architect assessment without requiring technical design detail."
          action={
            <PrimaryButton
              disabled={saving || !dirty}
              onClick={() => {
                void onSaveProject(draftProject).then(() => setDirty(false))
              }}
            >
              {saving ? 'Saving…' : 'Save project'}
            </PrimaryButton>
          }
        />
        <div className="grid gap-4 md:grid-cols-2">
          {projectFields.map((field) => (
            <div
              key={field.fieldKey}
              className={fieldClass(field.fieldKey, field.dataType)}
            >
              <FieldLabel
                htmlFor={field.fieldKey}
                required={
                  field.requiredMode === 'MANDATORY' ||
                  field.requiredMode === 'CONDITIONAL'
                }
              >
                {field.label}
              </FieldLabel>
              <FieldControl
                field={field}
                value={draftProject[field.fieldKey]}
                disabled={field.systemManaged}
                onChange={(value) => {
                  setDraftProject((current) => ({
                    ...current,
                    [field.fieldKey]: value,
                  }))
                  setDirty(true)
                }}
              />
              {field.aiGuidance ? <FieldHint>{field.aiGuidance}</FieldHint> : null}
            </div>
          ))}
        </div>
        {dirty ? (
          <p className="mt-4 text-xs text-amber-700">Unsaved project changes</p>
        ) : null}
      </Panel>

      <Panel>
        <PanelHeader
          title="Integration flows"
          description="Add one or more OIC or OMFT flows. Each flow has its own platform and request type."
        />
        <div className="mb-4 flex flex-wrap gap-2">
          {flows.map((flow) => (
            <button
              key={flow.id}
              type="button"
              onClick={() => setActiveFlowId(flow.id)}
              className={`rounded-lg px-3 py-2 text-sm font-medium ${
                activeFlowId === flow.id
                  ? 'bg-of-primary-soft text-of-primary ring-1 ring-of-primary-border'
                  : 'bg-of-canvas text-of-ink-secondary'
              }`}
            >
              {flow.flowKey} · {flow.name}
            </button>
          ))}
        </div>

        <div className="mb-6 grid gap-3 rounded-xl border border-dashed border-of-border p-4 md:grid-cols-4">
          <TextInput
            placeholder="Flow name"
            value={newFlowName}
            onChange={(event) => setNewFlowName(event.target.value)}
          />
          <TextSelect
            value={newPlatform}
            onChange={(event) =>
              setNewPlatform(event.target.value as 'OIC' | 'OMFT')
            }
          >
            <option value="OIC">OIC</option>
            <option value="OMFT">OMFT</option>
          </TextSelect>
          <TextSelect
            value={newType}
            onChange={(event) =>
              setNewType(event.target.value as 'NEW' | 'ENHANCEMENT')
            }
          >
            <option value="NEW">New</option>
            <option value="ENHANCEMENT">Enhancement</option>
          </TextSelect>
          <PrimaryButton
            disabled={saving || newFlowName.trim().length === 0}
            onClick={() => {
              void onAddFlow({
                name: newFlowName.trim(),
                platform: newPlatform,
                requestType: newType,
              }).then(() => setNewFlowName(''))
            }}
          >
            Add flow
          </PrimaryButton>
        </div>

        {activeFlow ? (
          <div className="space-y-4">
            <div className="flex flex-wrap items-end gap-3">
              <div className="min-w-[12rem] flex-1">
                <FieldLabel htmlFor="active-flow-name" required>
                  Flow name
                </FieldLabel>
                <TextInput
                  id="active-flow-name"
                  value={activeFlow.name}
                  onChange={(event) => {
                    void onUpdateFlow(activeFlow.id, {
                      name: event.target.value,
                    })
                  }}
                />
              </div>
              <div>
                <FieldLabel htmlFor="active-platform" required>
                  Platform
                </FieldLabel>
                <TextSelect
                  id="active-platform"
                  value={activeFlow.platform}
                  onChange={(event) => {
                    const platform = event.target.value as 'OIC' | 'OMFT'
                    const confirmed = window.confirm(
                      'Changing platform may discard incompatible field values. Continue?',
                    )
                    if (!confirmed) return
                    void onUpdateFlow(activeFlow.id, {
                      platform,
                      confirmDiscardIncompatible: true,
                    })
                  }}
                >
                  <option value="OIC">OIC</option>
                  <option value="OMFT">OMFT</option>
                </TextSelect>
              </div>
              <div>
                <FieldLabel htmlFor="active-type" required>
                  Request type
                </FieldLabel>
                <TextSelect
                  id="active-type"
                  value={activeFlow.requestType}
                  onChange={(event) => {
                    const requestType = event.target.value as
                      | 'NEW'
                      | 'ENHANCEMENT'
                    const confirmed = window.confirm(
                      'Changing request type may discard incompatible field values. Continue?',
                    )
                    if (!confirmed) return
                    void onUpdateFlow(activeFlow.id, {
                      requestType,
                      confirmDiscardIncompatible: true,
                    })
                  }}
                >
                  <option value="NEW">New</option>
                  <option value="ENHANCEMENT">Enhancement</option>
                </TextSelect>
              </div>
              <SecondaryButton
                onClick={() => {
                  if (window.confirm('Remove this flow?')) {
                    void onDeleteFlow(activeFlow.id)
                  }
                }}
              >
                Remove
              </SecondaryButton>
            </div>

            <div className="grid gap-4 md:grid-cols-2">
              {flowDetailFields.map((field) => (
                <div
                  key={field.fieldKey}
                  className={fieldClass(field.fieldKey, field.dataType)}
                >
                  <FieldLabel
                    htmlFor={`${activeFlow.id}-${field.fieldKey}`}
                    required={
                      field.requiredMode === 'MANDATORY' ||
                      field.requiredMode === 'CONDITIONAL'
                    }
                  >
                    {field.label}
                  </FieldLabel>
                  <FieldControl
                    field={field}
                    value={activeFlow.values[field.fieldKey]}
                    disabled={field.systemManaged}
                    onChange={(value) => {
                      void onUpdateFlow(activeFlow.id, {
                        values: { [field.fieldKey]: value },
                      })
                    }}
                  />
                  {field.aiGuidance ? (
                    <FieldHint>{field.aiGuidance}</FieldHint>
                  ) : null}
                </div>
              ))}
            </div>
          </div>
        ) : (
          <p className="text-sm text-of-ink-muted">
            Add at least one integration flow to continue.
          </p>
        )}
      </Panel>
    </div>
  )
}
