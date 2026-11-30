import { AI_AGENT_OPTIONS } from '../../lib/admin-display'
import { FieldLabel, TextSelect } from '../ui/Field'

export function AgentSelect({
  id = 'admin-agent',
  value,
  onChange,
  includeLegacy = true,
  label = 'Agent',
}: {
  id?: string
  value: string
  onChange: (agentId: string) => void
  includeLegacy?: boolean
  label?: string
}) {
  const options = includeLegacy
    ? AI_AGENT_OPTIONS
    : AI_AGENT_OPTIONS.filter((item) => !item.legacy)

  return (
    <div className="max-w-sm">
      <FieldLabel htmlFor={id} showOptionalHint={false}>
        {label}
      </FieldLabel>
      <TextSelect
        id={id}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      >
        {options.map((agent) => (
          <option key={agent.id} value={agent.id}>
            {agent.legacy ? `${agent.label} (legacy)` : agent.label}
          </option>
        ))}
      </TextSelect>
    </div>
  )
}
