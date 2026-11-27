import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import { PageHeader } from '../components/layout/PageHeader'
import { Panel, PanelHeader } from '../components/ui/Panel'
import {
  FieldLabel,
  PrimaryButton,
  TextInput,
  TextSelect,
  TextTextarea,
} from '../components/ui/Field'
import { Badge } from '../components/ui/Badge'
import { useAuth } from '../context/AuthContext'
import { apiRequest, ApiError } from '../lib/api'

interface AdminUser {
  id: string
  email: string
  name: string
  role: string
  isActive: boolean
  canAccessObservability: boolean
}

interface TemplateField {
  id: string
  fieldKey: string
  label: string
  scope: string
  platform: string | null
  requestType: string | null
  groupKey: string
  requiredMode: string
  aiGuidance: string
  exampleText: string
  structurallyEssential: boolean
  systemManaged: boolean
  displayOrder: number
}

interface FieldGroup {
  id: string
  title: string
  description: string
  fields: TemplateField[]
}

const GROUP_ORDER: Array<{
  id: string
  title: string
  description: string
  match: (field: TemplateField) => boolean
}> = [
  {
    id: 'project',
    title: 'Project',
    description: 'Project-level intake fields.',
    match: (field) =>
      field.scope === 'PROJECT' && field.groupKey === 'general',
  },
  {
    id: 'stakeholders',
    title: 'Stakeholders',
    description: 'Stakeholder and ownership contacts.',
    match: (field) =>
      field.scope === 'PROJECT' && field.groupKey === 'stakeholders',
  },
  {
    id: 'platform',
    title: 'Platform',
    description: 'Shared platform and inventory fields for each flow.',
    match: (field) =>
      field.scope === 'FLOW' && field.groupKey === 'inventory',
  },
  {
    id: 'request-type',
    title: 'Request type',
    description:
      'Platform- and request-type-specific fields (OIC/OMFT · New/Enhancement).',
    match: (field) =>
      field.scope === 'FLOW' && field.groupKey !== 'inventory',
  },
]

function requestTypeLabel(field: TemplateField): string {
  const platform = field.platform ?? 'Shared'
  const requestType =
    field.requestType === 'NEW'
      ? 'New'
      : field.requestType === 'ENHANCEMENT'
        ? 'Enhancement'
        : 'Common'
  return `${platform} · ${requestType}`
}

export function AdministrationPage() {
  const { permissions } = useAuth()
  const [users, setUsers] = useState<AdminUser[]>([])
  const [fields, setFields] = useState<TemplateField[]>([])
  const [draftVersion, setDraftVersion] = useState<number | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const [newUser, setNewUser] = useState({
    email: '',
    name: '',
    role: 'REQUESTER',
    password: '',
  })

  const refresh = useCallback(async () => {
    if (permissions?.canManageUsers) {
      const data = await apiRequest<{ users: AdminUser[] }>(
        '/api/v1/admin/users',
      )
      setUsers(data.users)
    }
    if (permissions?.canConfigureTemplates) {
      const data = await apiRequest<{
        template: { version: number; fields: TemplateField[] }
      }>('/api/v1/admin/templates/draft')
      setDraftVersion(data.template.version)
      setFields(data.template.fields)
    }
  }, [permissions])

  useEffect(() => {
    void refresh().catch((err) =>
      setError(err instanceof ApiError ? err.message : 'Failed to load admin data'),
    )
  }, [refresh])

  const fieldGroups = useMemo((): FieldGroup[] => {
    const remaining = [...fields]
    const groups: FieldGroup[] = []

    for (const definition of GROUP_ORDER) {
      const matched = remaining.filter(definition.match)
      for (const field of matched) {
        const index = remaining.indexOf(field)
        if (index >= 0) remaining.splice(index, 1)
      }
      if (matched.length === 0) continue
      groups.push({
        id: definition.id,
        title: definition.title,
        description: definition.description,
        fields: matched.sort((a, b) => a.displayOrder - b.displayOrder),
      })
    }

    if (remaining.length > 0) {
      groups.push({
        id: 'other',
        title: 'Other',
        description: 'Additional template fields.',
        fields: remaining.sort((a, b) => a.displayOrder - b.displayOrder),
      })
    }

    return groups
  }, [fields])

  if (
    !permissions?.canManageUsers &&
    !permissions?.canConfigureTemplates
  ) {
    return (
      <Panel>
        <p className="text-sm text-of-ink-muted">
          Administration is available to administrators only.
        </p>
      </Panel>
    )
  }

  async function createUser(event: FormEvent) {
    event.preventDefault()
    setMessage(null)
    setError(null)
    try {
      await apiRequest('/api/v1/admin/users', {
        method: 'POST',
        body: JSON.stringify(newUser),
      })
      setNewUser({ email: '', name: '', role: 'REQUESTER', password: '' })
      setMessage('User created')
      await refresh()
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Create failed')
    }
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
    <div className="mx-auto w-full max-w-5xl space-y-6">
      <PageHeader
        title="Administration"
        description="Manage local users and intake template guidance."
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

      {permissions?.canManageUsers ? (
        <Panel>
          <PanelHeader title="Users" />
          <form
            onSubmit={createUser}
            className="mb-6 grid gap-3 md:grid-cols-2"
          >
            <div>
              <FieldLabel htmlFor="new-email" required>
                Email
              </FieldLabel>
              <TextInput
                id="new-email"
                value={newUser.email}
                onChange={(event) =>
                  setNewUser((current) => ({
                    ...current,
                    email: event.target.value,
                  }))
                }
                required
              />
            </div>
            <div>
              <FieldLabel htmlFor="new-name" required>
                Name
              </FieldLabel>
              <TextInput
                id="new-name"
                value={newUser.name}
                onChange={(event) =>
                  setNewUser((current) => ({
                    ...current,
                    name: event.target.value,
                  }))
                }
                required
              />
            </div>
            <div>
              <FieldLabel htmlFor="new-role" required>
                Role
              </FieldLabel>
              <TextSelect
                id="new-role"
                value={newUser.role}
                onChange={(event) =>
                  setNewUser((current) => ({
                    ...current,
                    role: event.target.value,
                  }))
                }
              >
                <option value="REQUESTER">Requester</option>
                <option value="SOLUTION_ARCHITECT">Solution Architect</option>
                <option value="PROJECT_MANAGER">Project Manager</option>
                <option value="DEVELOPMENT_LEAD">Development Lead</option>
                <option value="DEVELOPER">Developer</option>
                <option value="ADMINISTRATOR">Administrator</option>
              </TextSelect>
            </div>
            <div>
              <FieldLabel htmlFor="new-password" required>
                Temporary password
              </FieldLabel>
              <TextInput
                id="new-password"
                type="password"
                value={newUser.password}
                onChange={(event) =>
                  setNewUser((current) => ({
                    ...current,
                    password: event.target.value,
                  }))
                }
                required
                minLength={10}
              />
            </div>
            <PrimaryButton type="submit">Create user</PrimaryButton>
          </form>

          <ul className="space-y-3">
            {users.map((user) => (
              <li
                key={user.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-of-border px-4 py-3"
              >
                <div>
                  <p className="font-medium text-of-ink">{user.name}</p>
                  <p className="text-sm text-of-ink-muted">
                    {user.email} · {user.role}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <Badge tone={user.isActive ? 'success' : 'danger'}>
                    {user.isActive ? 'Active' : 'Inactive'}
                  </Badge>
                  <PrimaryButton
                    onClick={() => {
                      void apiRequest(`/api/v1/admin/users/${user.id}`, {
                        method: 'PATCH',
                        body: JSON.stringify({ isActive: !user.isActive }),
                      })
                        .then(() => refresh())
                        .catch((err) =>
                          setError(
                            err instanceof ApiError
                              ? err.message
                              : 'Update failed',
                          ),
                        )
                    }}
                  >
                    {user.isActive ? 'Deactivate' : 'Activate'}
                  </PrimaryButton>
                </div>
              </li>
            ))}
          </ul>
        </Panel>
      ) : null}

      {permissions?.canConfigureTemplates ? (
        <Panel>
          <PanelHeader
            title="Template configuration"
            description={
              draftVersion
                ? `Editing unpublished draft version ${draftVersion}. Published versions are immutable.`
                : 'Loading draft template…'
            }
            action={
              <PrimaryButton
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
                        err instanceof ApiError
                          ? err.message
                          : 'Publish failed',
                      ),
                    )
                }}
              >
                Publish draft
              </PrimaryButton>
            }
          />

          <div className="space-y-8">
            {fieldGroups.map((group) => (
              <section key={group.id} className="space-y-4">
                <div>
                  <h3 className="text-base font-semibold text-of-ink">
                    {group.title}
                  </h3>
                  <p className="text-sm text-of-ink-muted">
                    {group.description}
                  </p>
                </div>

                {group.fields.map((field) => (
                  <div
                    key={field.id}
                    className="rounded-xl border border-of-border p-4"
                  >
                    <div className="mb-3 flex flex-wrap items-center gap-2">
                      <p className="font-medium text-of-ink">{field.label}</p>
                      <Badge tone="neutral">{field.requiredMode}</Badge>
                      {field.structurallyEssential ? (
                        <Badge tone="warning">Essential</Badge>
                      ) : null}
                      {field.systemManaged ? (
                        <Badge tone="neutral">System</Badge>
                      ) : null}
                      {group.id === 'request-type' ? (
                        <Badge tone="neutral">
                          {requestTypeLabel(field)}
                        </Badge>
                      ) : null}
                    </div>

                    <div className="grid gap-3 md:grid-cols-2">
                      <div className="md:col-span-2">
                        <FieldLabel htmlFor={`guidance-${field.id}`}>
                          Guidance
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
                          disabled={field.structurallyEssential}
                          onChange={(event) => {
                            const value = event.target.value
                            setFields((current) =>
                              current.map((item) =>
                                item.id === field.id
                                  ? { ...item, requiredMode: value }
                                  : item,
                              ),
                            )
                            void saveField(field.id, {
                              requiredMode: value,
                            })
                          }}
                        >
                          <option value="MANDATORY">Mandatory</option>
                          <option value="OPTIONAL">Optional</option>
                          <option value="CONDITIONAL">Conditional</option>
                        </TextSelect>
                        {field.structurallyEssential ? (
                          <p className="mt-1 text-xs text-of-ink-muted">
                            Structurally essential fields must remain mandatory.
                          </p>
                        ) : null}
                      </div>
                    </div>
                  </div>
                ))}
              </section>
            ))}
          </div>
        </Panel>
      ) : null}
    </div>
  )
}
