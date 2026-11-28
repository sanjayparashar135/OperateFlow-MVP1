import { useMemo, useState } from 'react'
import { ChevronDown, ChevronRight } from 'lucide-react'
import { Badge } from '../ui/Badge'
import { PrimaryButton, SecondaryButton } from '../ui/Field'
import { displayValue } from '../../lib/status'
import type { IntakeFlowView, TemplateField } from './IntakeForm'

interface RequirementSummaryProps {
  fields: TemplateField[]
  projectValues: Record<string, unknown>
  flows: IntakeFlowView[]
  completenessPercent: number
  missingCount: number
  saving: boolean
  saveLabel?: string
  onEditFullForm: () => void
  onReviewSubmit: () => void
  canSubmit: boolean
  onInlineProjectSave?: (values: Record<string, unknown>) => Promise<void>
}

function isEmpty(value: unknown): boolean {
  if (value === null || value === undefined) return true
  if (typeof value === 'string') return value.trim().length === 0
  if (Array.isArray(value)) return value.length === 0
  return false
}

function Section({
  title,
  progressLabel,
  defaultOpen = true,
  children,
}: {
  title: string
  progressLabel?: string
  defaultOpen?: boolean
  children: React.ReactNode
}) {
  const [open, setOpen] = useState(defaultOpen)
  return (
    <section className="rounded-xl border border-of-border">
      <button
        type="button"
        className="flex w-full items-center gap-2 px-3 py-2.5 text-left"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
      >
        {open ? (
          <ChevronDown className="h-4 w-4 text-of-ink-muted" />
        ) : (
          <ChevronRight className="h-4 w-4 text-of-ink-muted" />
        )}
        <span className="flex-1 text-sm font-semibold text-of-ink">{title}</span>
        {progressLabel ? (
          <span className="text-xs text-of-ink-muted">{progressLabel}</span>
        ) : null}
      </button>
      {open ? <div className="border-t border-of-border px-3 py-3">{children}</div> : null}
    </section>
  )
}

function FieldList({
  fields,
  values,
}: {
  fields: TemplateField[]
  values: Record<string, unknown>
}) {
  if (fields.length === 0) {
    return <p className="text-sm text-of-ink-muted">No fields in this section.</p>
  }
  const filled = fields.filter((field) => !isEmpty(values[field.fieldKey]))
  if (filled.length === 0) {
    return (
      <p className="text-sm text-of-ink-muted">Nothing captured yet.</p>
    )
  }
  return (
    <dl className="space-y-2">
      {filled.map((field) => (
        <div key={field.fieldKey}>
          <dt className="text-[11px] font-medium tracking-wide text-of-ink-muted uppercase">
            {field.label}
          </dt>
          <dd className="mt-0.5 break-words text-sm text-of-ink">
            {displayValue(values[field.fieldKey])}
          </dd>
        </div>
      ))}
    </dl>
  )
}

function sectionProgress(
  fields: TemplateField[],
  values: Record<string, unknown>,
): string {
  const required = fields.filter(
    (field) =>
      !field.systemManaged &&
      (field.requiredMode === 'MANDATORY' ||
        field.requiredMode === 'CONDITIONAL'),
  )
  if (required.length === 0) {
    const filled = fields.filter((field) => !isEmpty(values[field.fieldKey]))
    return `${filled.length} captured`
  }
  const done = required.filter((field) => !isEmpty(values[field.fieldKey])).length
  return `${done}/${required.length}`
}

export function RequirementSummary({
  fields,
  projectValues,
  flows,
  completenessPercent,
  missingCount,
  saving,
  saveLabel,
  onEditFullForm,
  onReviewSubmit,
  canSubmit,
}: RequirementSummaryProps) {
  const [expandedFlowId, setExpandedFlowId] = useState<string | null>(
    flows[0]?.id ?? null,
  )
  const [showOptionalTech, setShowOptionalTech] = useState(false)

  const projectFields = useMemo(
    () =>
      fields
        .filter((f) => f.scope === 'PROJECT' && !f.systemManaged)
        .sort((a, b) => a.displayOrder - b.displayOrder),
    [fields],
  )

  const stakeholderFields = projectFields.filter((f) =>
    ['stakeholder', 'requestor', 'sponsor', 'owner'].some((token) =>
      `${f.fieldKey} ${f.groupKey} ${f.label}`.toLowerCase().includes(token),
    ),
  )
  const infoFields = projectFields.filter(
    (f) => !stakeholderFields.includes(f),
  )

  const projectTitle = String(projectValues.projectName ?? '').trim() || 'New request'

  return (
    <div className="flex h-full min-h-0 min-w-0 flex-col overflow-hidden rounded-2xl border border-of-border bg-of-surface shadow-of-panel">
      <div className="shrink-0 space-y-3 border-b border-of-border px-4 py-3">
        <div className="flex min-w-0 flex-wrap items-start justify-between gap-2">
          <div className="min-w-0 flex-1">
            <p className="text-xs font-semibold tracking-wide text-of-ink-muted uppercase">
              Requirement summary
            </p>
            <h2 className="truncate text-base font-semibold text-of-ink">
              {projectTitle}
            </h2>
          </div>
          <Badge tone={completenessPercent === 100 ? 'success' : 'primary'}>
            {completenessPercent}% complete
          </Badge>
        </div>
        <div className="h-2 overflow-hidden rounded-full bg-of-canvas">
          <div
            className="h-full rounded-full bg-of-primary transition-[width] duration-300"
            style={{ width: `${Math.min(100, Math.max(0, completenessPercent))}%` }}
          />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <PrimaryButton
            type="button"
            disabled={!canSubmit}
            onClick={onReviewSubmit}
            className="!px-3 !py-2 text-xs"
          >
            Review & Submit
          </PrimaryButton>
          <SecondaryButton
            type="button"
            onClick={onEditFullForm}
            className="!px-3 !py-2 text-xs"
          >
            Edit Full Form
          </SecondaryButton>
          <span className="text-xs text-of-ink-muted">
            {saving ? 'Saving...' : saveLabel ?? 'Saved'}
          </span>
        </div>
        {!canSubmit ? (
          <p className="text-xs text-of-ink-muted">
            {missingCount > 0
              ? `${missingCount} required item${missingCount === 1 ? '' : 's'} still needed before submission.`
              : 'Complete the remaining required details before review and submit.'}
          </p>
        ) : (
          <p className="text-xs text-emerald-700">
            Ready for final review and submission.
          </p>
        )}
      </div>

      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-3">
        <Section
          title="Project Information"
          progressLabel={sectionProgress(infoFields, projectValues)}
        >
          <FieldList fields={infoFields} values={projectValues} />
        </Section>

        <Section
          title="Stakeholders"
          progressLabel={sectionProgress(stakeholderFields, projectValues)}
        >
          <FieldList fields={stakeholderFields} values={projectValues} />
        </Section>

        <Section
          title="Integration Flows"
          progressLabel={`${flows.length} flow(s)`}
        >
          {flows.length === 0 ? (
            <p className="text-sm text-of-ink-muted">
              No integration flows captured yet.
            </p>
          ) : (
            <ul className="space-y-2">
              {flows.map((flow) => {
                const open = expandedFlowId === flow.id
                const flowFields = fields
                  .filter((field) => {
                    if (field.scope !== 'FLOW' || field.systemManaged) return false
                    if (field.platform && field.platform !== flow.platform) {
                      return false
                    }
                    if (
                      field.requestType &&
                      field.requestType !== flow.requestType
                    ) {
                      return false
                    }
                    return true
                  })
                  .sort((a, b) => a.displayOrder - b.displayOrder)
                const mandatory = flowFields.filter(
                  (f) => f.requiredMode === 'MANDATORY',
                )
                const optional = flowFields.filter(
                  (f) => f.requiredMode !== 'MANDATORY',
                )
                const acceptance = flowFields.filter((f) =>
                  f.fieldKey.toLowerCase().includes('acceptance'),
                )
                return (
                  <li
                    key={flow.id}
                    className="rounded-lg border border-of-border bg-of-canvas/60"
                  >
                    <button
                      type="button"
                      className="flex w-full items-center gap-2 px-3 py-2 text-left"
                      onClick={() =>
                        setExpandedFlowId(open ? null : flow.id)
                      }
                    >
                      {open ? (
                        <ChevronDown className="h-4 w-4 text-of-ink-muted" />
                      ) : (
                        <ChevronRight className="h-4 w-4 text-of-ink-muted" />
                      )}
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium text-of-ink">
                          {flow.flowKey} · {flow.name}
                        </p>
                        <p className="text-xs text-of-ink-muted">
                          {flow.platform} · {flow.requestType}
                        </p>
                      </div>
                      <span className="text-xs text-of-ink-muted">
                        {sectionProgress(mandatory, flow.values)}
                      </span>
                    </button>
                    {open ? (
                      <div className="space-y-3 border-t border-of-border px-3 py-3">
                        <div>
                          <p className="mb-1 text-[11px] font-semibold tracking-wide text-of-ink-muted uppercase">
                            Technical requirements
                          </p>
                          <FieldList
                            fields={mandatory.filter(
                              (f) => !acceptance.includes(f),
                            )}
                            values={flow.values}
                          />
                        </div>
                        <div>
                          <p className="mb-1 text-[11px] font-semibold tracking-wide text-of-ink-muted uppercase">
                            Acceptance criteria
                          </p>
                          <FieldList fields={acceptance} values={flow.values} />
                        </div>
                        {optional.length > 0 ? (
                          <div>
                            <button
                              type="button"
                              className="text-xs font-medium text-of-primary"
                              onClick={() =>
                                setShowOptionalTech((value) => !value)
                              }
                            >
                              {showOptionalTech
                                ? 'Hide optional fields'
                                : 'Show optional fields'}
                            </button>
                            {showOptionalTech ? (
                              <div className="mt-2">
                                <FieldList
                                  fields={optional}
                                  values={flow.values}
                                />
                              </div>
                            ) : null}
                          </div>
                        ) : null}
                      </div>
                    ) : null}
                  </li>
                )
              })}
            </ul>
          )}
        </Section>
      </div>
    </div>
  )
}
