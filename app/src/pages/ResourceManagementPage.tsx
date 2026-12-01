import { useEffect, useMemo, useState } from 'react'
import { Navigate } from 'react-router-dom'
import { Users } from 'lucide-react'
import { PageHeader } from '../components/layout/PageHeader'
import { EmptyState } from '../components/ui/EmptyState'
import { Badge } from '../components/ui/Badge'
import { ConfirmDialog } from '../components/ui/ConfirmDialog'
import { Panel, PanelHeader } from '../components/ui/Panel'
import {
  FieldLabel,
  PrimaryButton,
  SecondaryButton,
  TextInput,
  TextSelect,
  TextTextarea,
} from '../components/ui/Field'
import { useAuth } from '../context/AuthContext'
import { ApiError } from '../lib/api'
import {
  fetchResource,
  fetchResources,
  updateResource,
  type DeliveryResourceSummary,
  type SkillProficiency,
} from '../lib/delivery-api'
import { formatDisplayDate, formatHoursLabel } from '../lib/format'
import { formatTechnology } from '../lib/intake-display'

interface SkillDraft {
  technology: 'OIC' | 'OMFT'
  proficiency: SkillProficiency
}

interface UnavailabilityDraft {
  startDate: string
  endDate: string
  reason: string
}

function skillLabel(skill: { technology: string; proficiency: string }): string {
  return `${formatTechnology(skill.technology)} · ${
    skill.proficiency === 'ADVANCED' ? 'Advanced' : 'Intermediate'
  }`
}

export function ResourceManagementPage() {
  const { permissions } = useAuth()
  const [resources, setResources] = useState<DeliveryResourceSummary[]>([])
  const [q, setQ] = useState('')
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [detail, setDetail] = useState<DeliveryResourceSummary | null>(null)
  const [capacity, setCapacity] = useState('6')
  const [active, setActive] = useState(true)
  const [skills, setSkills] = useState<SkillDraft[]>([])
  const [unavailability, setUnavailability] = useState<UnavailabilityDraft[]>(
    [],
  )
  const [error, setError] = useState<string | null>(null)
  const [status, setStatus] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [saveConfirmOpen, setSaveConfirmOpen] = useState(false)

  async function loadList(query = q) {
    const data = await fetchResources(query)
    setResources(data.resources)
  }

  useEffect(() => {
    if (!permissions?.canPlanDelivery) return
    let cancelled = false
    setLoading(true)
    void loadList()
      .then(() => {
        if (!cancelled) setError(null)
      })
      .catch((err) => {
        if (!cancelled) {
          setError(
            err instanceof ApiError
              ? err.message
              : 'Unable to load resources',
          )
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [permissions?.canPlanDelivery, q])

  async function openResource(id: string) {
    setSelectedId(id)
    setStatus(null)
    setError(null)
    try {
      const data = await fetchResource(id)
      const resource = data.resource
      setDetail(resource)
      setCapacity(String(resource.dailyCapacityHours))
      setActive(resource.isActive)
      setSkills(
        resource.skills
          .filter(
            (skill): skill is SkillDraft =>
              skill.technology === 'OIC' || skill.technology === 'OMFT',
          )
          .map((skill) => ({
            technology: skill.technology,
            proficiency: skill.proficiency,
          })),
      )
      setUnavailability(
        (resource.unavailability ?? [])
          .filter((item) => !item.isDemoBaseline)
          .map((item) => ({
            startDate: item.startDate.slice(0, 10),
            endDate: item.endDate.slice(0, 10),
            reason: item.reason,
          })),
      )
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : 'Unable to load resource',
      )
    }
  }

  const selectedSummary = useMemo(
    () => resources.find((item) => item.id === selectedId) ?? null,
    [resources, selectedId],
  )

  async function saveResource() {
    if (!selectedId || busy) return
    const capacityValue = Number(capacity)
    if (!Number.isFinite(capacityValue) || capacityValue <= 0) {
      setError('Daily capacity must be a positive number.')
      return
    }
    setBusy(true)
    setError(null)
    try {
      await updateResource(selectedId, {
        dailyCapacityHours: capacityValue,
        isActive: active,
        skills,
        unavailability,
      })
      setStatus('Resource updated.')
      setSaveConfirmOpen(false)
      await loadList()
      await openResource(selectedId)
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to save resource')
    } finally {
      setBusy(false)
    }
  }

  if (!permissions?.canPlanDelivery) {
    return <Navigate to="/dashboard" replace />
  }

  return (
    <div className="of-page space-y-5">
      <PageHeader description="Delivery resource directory, skills, and capacity." />

      {error ? (
        <p className="text-sm text-of-danger" role="alert">
          {error}
        </p>
      ) : null}
      {status ? (
        <p className="text-sm text-emerald-700" role="status">
          {status}
        </p>
      ) : null}

      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(20rem,26rem)]">
        <Panel>
          <PanelHeader
            title="Resources"
            count={resources.length}
            action={
              <div className="w-56">
                <TextInput
                  value={q}
                  onChange={(event) => setQ(event.target.value)}
                  placeholder="Search resources"
                  aria-label="Search resources"
                />
              </div>
            }
          />
          {loading ? (
            <p className="m-0 text-sm text-of-ink-muted">Loading resources…</p>
          ) : resources.length === 0 ? (
            <EmptyState
              icon={Users}
              title="No resources found"
              description="Delivery resources will appear once seeded for the demo environment."
              compact
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="of-table">
                <thead>
                  <tr>
                    <th>Name</th>
                    <th>Skills</th>
                    <th>Capacity</th>
                    <th>Next available</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {resources.map((resource) => (
                    <tr
                      key={resource.id}
                      className={
                        selectedId === resource.id
                          ? 'bg-of-primary-soft/30'
                          : undefined
                      }
                    >
                      <td>
                        <button
                          type="button"
                          className="font-medium text-of-primary hover:underline"
                          onClick={() => void openResource(resource.id)}
                        >
                          {resource.displayName}
                        </button>
                        {resource.user?.email ? (
                          <p className="of-meta m-0 mt-0.5">{resource.user.email}</p>
                        ) : null}
                      </td>
                      <td>
                        <div className="flex flex-wrap gap-1">
                          {resource.skills.map((skill) => (
                            <Badge key={`${resource.id}-${skill.technology}`} tone="neutral">
                              {skillLabel(skill)}
                            </Badge>
                          ))}
                        </div>
                      </td>
                      <td>
                        {formatHoursLabel(resource.dailyCapacityHours)}/day
                      </td>
                      <td>
                        {resource.nextAvailableDate
                          ? formatDisplayDate(resource.nextAvailableDate)
                          : '—'}
                      </td>
                      <td>
                        <Badge tone={resource.isActive ? 'success' : 'neutral'}>
                          {resource.isActive ? 'Active' : 'Inactive'}
                        </Badge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>

        <Panel>
          <PanelHeader
            title={detail?.displayName ?? 'Resource details'}
            description={
              selectedSummary
                ? 'Update skills, capacity, and unavailability.'
                : 'Select a resource to maintain profile details.'
            }
          />
          {!detail ? (
            <p className="m-0 text-sm text-of-ink-muted">
              Choose a resource from the directory.
            </p>
          ) : (
            <div className="space-y-4">
              <div>
                <FieldLabel htmlFor="capacity" showOptionalHint={false}>
                  Daily capacity (hours)
                </FieldLabel>
                <TextInput
                  id="capacity"
                  type="number"
                  min={1}
                  step={0.5}
                  value={capacity}
                  onChange={(event) => setCapacity(event.target.value)}
                />
              </div>

              <label className="flex items-center gap-2 text-sm text-of-ink">
                <input
                  type="checkbox"
                  checked={active}
                  onChange={(event) => setActive(event.target.checked)}
                />
                Active for delivery planning
              </label>

              <div>
                <div className="mb-2 flex items-center justify-between gap-2">
                  <p className="m-0 text-sm font-medium text-of-ink">Skills</p>
                  <SecondaryButton
                    type="button"
                    className="!px-2.5 !py-1.5 text-xs"
                    onClick={() =>
                      setSkills((current) => [
                        ...current,
                        { technology: 'OIC', proficiency: 'INTERMEDIATE' },
                      ])
                    }
                  >
                    Add skill
                  </SecondaryButton>
                </div>
                <div className="space-y-2">
                  {skills.map((skill, index) => (
                    <div
                      key={`${skill.technology}-${index}`}
                      className="grid grid-cols-[1fr_1fr_auto] gap-2"
                    >
                      <TextSelect
                        value={skill.technology}
                        onChange={(event) => {
                          const technology = event.target.value as 'OIC' | 'OMFT'
                          setSkills((current) =>
                            current.map((item, i) =>
                              i === index ? { ...item, technology } : item,
                            ),
                          )
                        }}
                        aria-label={`Skill technology ${index + 1}`}
                      >
                        <option value="OIC">OIC</option>
                        <option value="OMFT">OMFT</option>
                      </TextSelect>
                      <TextSelect
                        value={skill.proficiency}
                        onChange={(event) => {
                          const proficiency = event.target
                            .value as SkillProficiency
                          setSkills((current) =>
                            current.map((item, i) =>
                              i === index ? { ...item, proficiency } : item,
                            ),
                          )
                        }}
                        aria-label={`Skill proficiency ${index + 1}`}
                      >
                        <option value="INTERMEDIATE">Intermediate</option>
                        <option value="ADVANCED">Advanced</option>
                      </TextSelect>
                      <SecondaryButton
                        type="button"
                        className="!px-2.5 !py-1.5 text-xs"
                        onClick={() =>
                          setSkills((current) =>
                            current.filter((_, i) => i !== index),
                          )
                        }
                      >
                        Remove
                      </SecondaryButton>
                    </div>
                  ))}
                </div>
              </div>

              <div>
                <div className="mb-2 flex items-center justify-between gap-2">
                  <p className="m-0 text-sm font-medium text-of-ink">
                    Unavailability
                  </p>
                  <SecondaryButton
                    type="button"
                    className="!px-2.5 !py-1.5 text-xs"
                    onClick={() =>
                      setUnavailability((current) => [
                        ...current,
                        { startDate: '', endDate: '', reason: '' },
                      ])
                    }
                  >
                    Add period
                  </SecondaryButton>
                </div>
                <div className="space-y-3">
                  {unavailability.length === 0 ? (
                    <p className="m-0 text-sm text-of-ink-muted">
                      No editable unavailability periods.
                    </p>
                  ) : (
                    unavailability.map((item, index) => (
                      <div
                        key={`unavail-${index}`}
                        className="space-y-2 rounded-lg border border-of-border p-3"
                      >
                        <div className="grid grid-cols-2 gap-2">
                          <div>
                            <FieldLabel
                              htmlFor={`unavail-start-${index}`}
                              showOptionalHint={false}
                            >
                              Start
                            </FieldLabel>
                            <TextInput
                              id={`unavail-start-${index}`}
                              type="date"
                              value={item.startDate}
                              onChange={(event) =>
                                setUnavailability((current) =>
                                  current.map((row, i) =>
                                    i === index
                                      ? {
                                          ...row,
                                          startDate: event.target.value,
                                        }
                                      : row,
                                  ),
                                )
                              }
                            />
                          </div>
                          <div>
                            <FieldLabel
                              htmlFor={`unavail-end-${index}`}
                              showOptionalHint={false}
                            >
                              End
                            </FieldLabel>
                            <TextInput
                              id={`unavail-end-${index}`}
                              type="date"
                              value={item.endDate}
                              onChange={(event) =>
                                setUnavailability((current) =>
                                  current.map((row, i) =>
                                    i === index
                                      ? { ...row, endDate: event.target.value }
                                      : row,
                                  ),
                                )
                              }
                            />
                          </div>
                        </div>
                        <div>
                          <FieldLabel
                            htmlFor={`unavail-reason-${index}`}
                            showOptionalHint={false}
                          >
                            Reason
                          </FieldLabel>
                          <TextTextarea
                            id={`unavail-reason-${index}`}
                            rows={2}
                            value={item.reason}
                            onChange={(event) =>
                              setUnavailability((current) =>
                                current.map((row, i) =>
                                  i === index
                                    ? { ...row, reason: event.target.value }
                                    : row,
                                ),
                              )
                            }
                          />
                        </div>
                        <SecondaryButton
                          type="button"
                          className="!px-2.5 !py-1.5 text-xs"
                          onClick={() =>
                            setUnavailability((current) =>
                              current.filter((_, i) => i !== index),
                            )
                          }
                        >
                          Remove period
                        </SecondaryButton>
                      </div>
                    ))
                  )}
                </div>
              </div>

              <PrimaryButton
                type="button"
                disabled={busy}
                onClick={() => setSaveConfirmOpen(true)}
              >
                Save changes
              </PrimaryButton>
            </div>
          )}
        </Panel>
      </div>

      <ConfirmDialog
        open={saveConfirmOpen}
        title="Save resource changes"
        message={`Update ${detail?.displayName ?? 'this resource'} skills, capacity, and unavailability?`}
        confirmLabel="Save"
        busy={busy}
        onCancel={() => {
          if (!busy) setSaveConfirmOpen(false)
        }}
        onConfirm={() => void saveResource()}
      />
    </div>
  )
}
