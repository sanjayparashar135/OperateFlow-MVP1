import { formatHoursLabel } from '../../lib/format'

export interface ReferenceRequestRow {
  issueKey: string
  title: string | null
  totalHours: number | null
}

interface ReferenceRequestsTableProps {
  references: ReferenceRequestRow[]
  /** Only pass when the viewer is authorized to open the referenced records. */
  onOpenRecord?: (issueKey: string) => void
}

export function ReferenceRequestsTable({
  references,
  onOpenRecord,
}: ReferenceRequestsTableProps) {
  return (
    <div className="overflow-hidden rounded-lg border border-of-border">
      <table className="w-full text-left text-sm">
        <thead className="bg-of-canvas text-xs tracking-wide text-of-ink-muted uppercase">
          <tr>
            <th scope="col" className="px-3 py-2 font-medium whitespace-nowrap">
              Jira
            </th>
            <th scope="col" className="w-full px-3 py-2 font-medium">
              Request
            </th>
            <th
              scope="col"
              className="px-3 py-2 text-right font-medium whitespace-nowrap"
            >
              Approved effort
            </th>
          </tr>
        </thead>
        <tbody>
          {references.map((ref) => (
            <tr key={ref.issueKey} className="border-t border-of-border">
              <td className="px-3 py-2.5 align-top font-mono text-xs whitespace-nowrap">
                {onOpenRecord ? (
                  <button
                    type="button"
                    className="font-medium text-of-primary hover:underline"
                    onClick={() => onOpenRecord(ref.issueKey)}
                  >
                    {ref.issueKey}
                  </button>
                ) : (
                  <span className="text-of-ink-secondary">{ref.issueKey}</span>
                )}
              </td>
              <td className="px-3 py-2.5 align-top break-words text-of-ink">
                {ref.title ?? '—'}
              </td>
              <td className="px-3 py-2.5 text-right align-top font-medium tabular-nums text-of-ink">
                {formatHoursLabel(ref.totalHours)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
