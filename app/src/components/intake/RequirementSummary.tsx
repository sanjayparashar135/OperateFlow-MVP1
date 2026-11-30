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
    <div className="grid grid-cols-[8.5rem_minmax(0,1fr)] gap-x-3 gap-y-0.5 border-b border-of-border/60 py-2 last:border-b-0 sm:grid-cols-[9.5rem_minmax(0,1fr)]">
      <dt className="of-meta m-0 pt-0.5 font-medium">{label}</dt>
      <dd className="m-0 break-words text-sm leading-relaxed text-of-ink">
        {value}
      </dd>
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
    <div className="flex h-full min-h-0 min-w-0 flex-col overflow-hidden rounded-xl border border-of-border bg-of-surface shadow-of-panel">
      <div className="shrink-0 space-y-2.5 border-b border-of-border px-4 py-3">
        <div className="flex min-w-0 items-start justify-between gap-2">
          <div className="min-w-0 flex-1 overflow-hidden">
            <p className="of-meta m-0 font-medium">Requirements</p>
            <h2 className="of-record-title m-0 mt-0.5 break-words [overflow-wrap:anywhere]">
              {projectTitle}
            </h2>
          </div>
          <Badge tone={canSubmit ? 'success' : 'neutral'}>
            {canSubmit ? 'Ready' : 'Gathering'}
          </Badge>
        </div>

        <p className="of-meta m-0">
          {readiness.addressedCount} of {readiness.totalCount} areas addressed
        </p>

        <div className="flex flex-wrap items-center gap-2">
          <PrimaryButton
            type="button"
            disabled={!canSubmit}
            onClick={onReviewSubmit}
            className="!px-3 !py-2 text-xs"
            title={
              canSubmit
                ? 'Open review and submit'
                : 'Available when all five areas are addressed'
            }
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
          <span className="of-meta">
            {saving ? 'Saving…' : saveLabel ?? 'Saved'}
          </span>
        </div>

        {!canSubmit ? (
          <p className="of-meta m-0">
            Unlocks when every area is addressed. TBD is acceptable.
          </p>
        ) : null}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-2">
        <dl className="m-0">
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
            label="Expected go-live"
            value={formatIntakeValue(projectValues.expectedGoLiveDate)}
          />
          <SummaryRow
            label="Expected business logic"
            value={formatIntakeValue(projectValues.expectedBusinessLogic)}
          />
        </dl>
        {flows.length > 1 ? (
          <p className="of-meta mt-2">
            {flows.length} integration requirements associated with this
            request.
          </p>
        ) : null}
      </div>
    </div>
  )
}
