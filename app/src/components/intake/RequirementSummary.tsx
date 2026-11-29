import { Badge } from '../ui/Badge'
import { PrimaryButton, SecondaryButton } from '../ui/Field'
import {
  computeIntakeReadiness,
  formatIntakeValue,
  formatRequestType,
  formatTechnology,
  type IntakeReadinessSummary,
} from '../../lib/intake-display'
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
  intakeReadiness?: IntakeReadinessSummary | null
  onInlineProjectSave?: (values: Record<string, unknown>) => Promise<void>
}

function SummaryRow({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-[11px] font-medium tracking-wide text-of-ink-muted uppercase">
        {label}
      </dt>
      <dd className="mt-0.5 break-words text-sm text-of-ink">{value}</dd>
    </div>
  )
}

export function RequirementSummary({
  projectValues,
  flows,
  saving,
  saveLabel,
  onEditFullForm,
  onReviewSubmit,
  canSubmit,
  intakeReadiness,
}: RequirementSummaryProps) {
  const primaryFlow = flows[0]
  const readiness =
    intakeReadiness ??
    computeIntakeReadiness({
      projectValues,
      flows: flows.map((flow) => ({
        platform: flow.platform,
        requestType: flow.requestType,
        values: flow.values,
      })),
    })
  const projectTitle =
    formatIntakeValue(projectValues.projectName) === 'TBD'
      ? 'New request'
      : formatIntakeValue(projectValues.projectName)

  return (
    <div className="flex h-full min-h-0 min-w-0 flex-col overflow-hidden rounded-2xl border border-of-border bg-of-surface shadow-of-panel">
      <div className="shrink-0 space-y-3 border-b border-of-border px-4 py-3">
        <div className="flex min-w-0 items-start justify-between gap-2">
          <div className="min-w-0 flex-1 overflow-hidden">
            <p className="text-xs font-semibold tracking-wide text-of-ink-muted uppercase">
              Requirement summary
            </p>
            <h2 className="break-words text-base font-semibold text-of-ink [overflow-wrap:anywhere]">
              {projectTitle}
            </h2>
          </div>
          <div className="shrink-0">
            <Badge tone={canSubmit ? 'success' : 'primary'}>
              {canSubmit ? 'Ready to review' : 'Gathering'}
            </Badge>
          </div>
        </div>
        <p className="text-xs text-of-ink-muted">
          {readiness.addressedCount} of {readiness.totalCount} details addressed
        </p>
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
            Edit Details
          </SecondaryButton>
          <span className="text-xs text-of-ink-muted">
            {saving ? 'Saving...' : saveLabel ?? 'Saved'}
          </span>
        </div>
        {canSubmit ? (
          <p className="text-xs text-emerald-700">
            All five details are addressed. Review and submit when ready.
          </p>
        ) : (
          <p className="text-xs text-of-ink-muted">
            The assistant will gather each detail. TBD is fine when information
            is unavailable.
          </p>
        )}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
        <dl className="space-y-3">
          <SummaryRow label="Request title" value={formatIntakeValue(projectValues.projectName)} />
          <SummaryRow
            label="Technology"
            value={formatTechnology(primaryFlow?.platform)}
          />
          <SummaryRow
            label="Request type"
            value={formatRequestType(primaryFlow?.requestType)}
          />
          <SummaryRow
            label="Project code"
            value={formatIntakeValue(projectValues.projectCode)}
          />
          <SummaryRow
            label="Expected go-live date"
            value={formatIntakeValue(projectValues.expectedGoLiveDate)}
          />
          <SummaryRow
            label="Expected business logic"
            value={formatIntakeValue(projectValues.expectedBusinessLogic)}
          />
        </dl>
        {flows.length > 1 ? (
          <p className="mt-4 text-xs text-of-ink-muted">
            {flows.length} integration requirements associated with this request.
          </p>
        ) : null}
      </div>
    </div>
  )
}
