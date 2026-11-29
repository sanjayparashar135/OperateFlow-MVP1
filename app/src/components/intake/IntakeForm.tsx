import { useEffect, useMemo, useState } from 'react'
import { Panel, PanelHeader } from '../ui/Panel'
import {
  FieldHint,
  FieldLabel,
  PrimaryButton,
  TextInput,
  TextSelect,
  TextTextarea,
} from '../ui/Field'
import { UNKNOWN_FIELD_VALUE } from '../../lib/intake-display'

export interface TemplateField {
  id: string
  fieldKey: string
  scope: 'PROJECT' | 'FLOW'
  platform: 'OIC' | 'OMFT' | 'UNKNOWN' | null
  requestType: 'NEW' | 'ENHANCEMENT' | 'UNKNOWN' | null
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
  platform: 'OIC' | 'OMFT' | 'UNKNOWN'
  requestType: 'NEW' | 'ENHANCEMENT' | 'UNKNOWN'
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
    platform: 'OIC' | 'OMFT' | 'UNKNOWN'
    requestType: 'NEW' | 'ENHANCEMENT' | 'UNKNOWN'
    unresolvedIdentity?: Array<'platform' | 'requestType'>
  }) => Promise<void>
  onUpdateFlow: (
    flowId: string,
    input: {
      name?: string
      platform?: 'OIC' | 'OMFT' | 'UNKNOWN'
      requestType?: 'NEW' | 'ENHANCEMENT' | 'UNKNOWN'
      values?: Record<string, unknown>
      confirmDiscardIncompatible?: boolean
    },
  ) => Promise<void>
  onDeleteFlow: (flowId: string) => Promise<void>
}

const EDITABLE_PROJECT_KEYS = new Set([
  'projectName',
  'projectCode',
  'expectedGoLiveDate',
  'expectedBusinessLogic',
])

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
  const display =
    value === UNKNOWN_FIELD_VALUE ? '' : String(value ?? '')

  if (field.dataType === 'TEXT') {
    return (
      <div className="space-y-2">
        <TextTextarea
          id={field.fieldKey}
          value={display}
          disabled={disabled}
          onChange={(event) => onChange(event.target.value)}
        />
        <button
          type="button"
          className="text-xs text-of-primary underline"
          disabled={disabled}
          onClick={() => onChange(UNKNOWN_FIELD_VALUE)}
        >
          Mark as TBD
        </button>
      </div>
    )
  }

  if (field.dataType === 'DATE') {
    return (
      <div className="space-y-2">
        <TextInput
          id={field.fieldKey}
          type="date"
          value={display}
          disabled={disabled}
          onChange={(event) => onChange(event.target.value)}
        />
        <button
          type="button"
          className="text-xs text-of-primary underline"
          disabled={disabled}
          onClick={() => onChange(UNKNOWN_FIELD_VALUE)}
        >
          Mark as TBD
        </button>
      </div>
    )
  }

  return (
    <div className="space-y-2">
      <TextInput
        id={field.fieldKey}
        type="text"
        value={display}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
      />
      {field.fieldKey === 'projectCode' ? (
        <button
          type="button"
          className="text-xs text-of-primary underline"
          disabled={disabled}
          onClick={() => onChange(UNKNOWN_FIELD_VALUE)}
        >
          Mark as TBD
        </button>
      ) : null}
    </div>
  )
}

export function IntakeForm({
  fields,
  projectValues,
  flows,
  saving,
  highlightedKeys = [],
  onSaveProject,
  onAddFlow,
  onUpdateFlow,
}: IntakeFormProps) {
  const [draftProject, setDraftProject] = useState(projectValues)
  const [dirty, setDirty] = useState(false)
  const primaryFlow = flows[0] ?? null
  const highlight = new Set(highlightedKeys)

  useEffect(() => {
    setDraftProject(projectValues)
    setDirty(false)
  }, [projectValues])

  const projectFields = useMemo(
    () =>
      fields
        .filter(
          (field) =>
            field.scope === 'PROJECT' &&
            EDITABLE_PROJECT_KEYS.has(field.fieldKey),
        )
        .sort((a, b) => a.displayOrder - b.displayOrder),
    [fields],
  )

  function fieldClass(fieldKey: string, dataType: string) {
    const base = dataType === 'TEXT' ? 'md:col-span-2' : ''
    return highlight.has(fieldKey)
      ? `${base} rounded-lg ring-2 ring-of-primary/30`.trim()
      : base
  }

  return (
    <div className="space-y-6">
      <Panel>
        <PanelHeader
          title="Request details"
          description="Address all five details. Use TBD when information is unavailable."
          action={
            <PrimaryButton
              disabled={saving || !dirty}
              onClick={() => {
                void onSaveProject(draftProject).then(() => setDirty(false))
              }}
            >
              {saving ? 'Saving…' : 'Save details'}
            </PrimaryButton>
          }
        />
        <div className="grid gap-4 md:grid-cols-2">
          {projectFields.map((field) => (
            <div
              key={field.fieldKey}
              className={fieldClass(field.fieldKey, field.dataType)}
            >
              <FieldLabel htmlFor={field.fieldKey}>{field.label}</FieldLabel>
              <FieldControl
                field={field}
                value={draftProject[field.fieldKey]}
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

        <div className="mt-6 grid gap-4 border-t border-of-border pt-4 md:grid-cols-2">
          <div>
            <FieldLabel htmlFor="edit-technology">Technology</FieldLabel>
            <TextSelect
              id="edit-technology"
              value={primaryFlow?.platform ?? ''}
              onChange={(event) => {
                const platform = event.target.value as
                  | 'OIC'
                  | 'OMFT'
                  | 'UNKNOWN'
                if (!platform) return
                if (primaryFlow) {
                  void onUpdateFlow(primaryFlow.id, {
                    platform,
                    confirmDiscardIncompatible: true,
                  })
                } else {
                  void onAddFlow({
                    name:
                      String(draftProject.projectName ?? '').trim() ||
                      'Integration requirement',
                    platform,
                    requestType: 'UNKNOWN',
                    unresolvedIdentity: ['requestType'],
                  })
                }
              }}
            >
              <option value="">TBD</option>
              <option value="OIC">Oracle Integration Cloud (OIC)</option>
              <option value="OMFT">Oracle Managed File Transfer (OMFT)</option>
              <option value="UNKNOWN">Not sure</option>
            </TextSelect>
          </div>
          <div>
            <FieldLabel htmlFor="edit-request-type">Request type</FieldLabel>
            <TextSelect
              id="edit-request-type"
              value={primaryFlow?.requestType ?? ''}
              onChange={(event) => {
                const requestType = event.target.value as
                  | 'NEW'
                  | 'ENHANCEMENT'
                  | 'UNKNOWN'
                if (!requestType) return
                if (primaryFlow) {
                  void onUpdateFlow(primaryFlow.id, {
                    requestType,
                    confirmDiscardIncompatible: true,
                  })
                } else {
                  void onAddFlow({
                    name:
                      String(draftProject.projectName ?? '').trim() ||
                      'Integration requirement',
                    platform: 'UNKNOWN',
                    requestType,
                    unresolvedIdentity: ['platform'],
                  })
                }
              }}
            >
              <option value="">TBD</option>
              <option value="NEW">New development</option>
              <option value="ENHANCEMENT">Enhancement</option>
              <option value="UNKNOWN">Not sure</option>
            </TextSelect>
          </div>
        </div>

        {dirty ? (
          <p className="mt-4 text-xs text-amber-700">Unsaved changes</p>
        ) : null}
      </Panel>
    </div>
  )
}
