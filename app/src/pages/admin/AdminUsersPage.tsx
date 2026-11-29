import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { PageHeader } from '../../components/layout/PageHeader'
import { Panel, PanelHeader } from '../../components/ui/Panel'
import {
  FieldLabel,
  PrimaryButton,
  TextInput,
  TextSelect,
} from '../../components/ui/Field'
import { Badge } from '../../components/ui/Badge'
import { useAuth } from '../../context/AuthContext'
import { apiRequest, ApiError } from '../../lib/api'

interface AdminUser {
  id: string
  email: string
  name: string
  role: string
  isActive: boolean
  canAccessObservability: boolean
}

export function AdminUsersPage() {
  const { permissions } = useAuth()
  const [users, setUsers] = useState<AdminUser[]>([])
  const [message, setMessage] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [newUser, setNewUser] = useState({
    email: '',
    name: '',
    role: 'REQUESTER',
    password: '',
  })

  const refresh = useCallback(async () => {
    const data = await apiRequest<{ users: AdminUser[] }>('/api/v1/admin/users')
    setUsers(data.users)
  }, [])

  useEffect(() => {
    if (!permissions?.canManageUsers) return
    void refresh().catch((err) =>
      setError(err instanceof ApiError ? err.message : 'Failed to load users'),
    )
  }, [permissions, refresh])

  if (!permissions?.canManageUsers) {
    return (
      <Panel>
        <p className="text-sm text-of-ink-muted">
          User management is available to administrators only.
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

  return (
    <div className="space-y-5">
      <PageHeader description="Create and activate local OperateFlow users for demo and development environments." />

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

      <Panel>
        <PanelHeader title="Create user" />
        <form onSubmit={createUser} className="grid gap-3 md:grid-cols-2">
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
          <div className="md:col-span-2">
            <PrimaryButton type="submit">Create user</PrimaryButton>
          </div>
        </form>
      </Panel>

      <Panel>
        <PanelHeader
          title="Users"
          description={`${users.length} local account${users.length === 1 ? '' : 's'}`}
        />
        {users.length === 0 ? (
          <p className="text-sm text-of-ink-muted">No users found.</p>
        ) : (
          <ul className="m-0 space-y-3 p-0 list-none">
            {users.map((user) => (
              <li
                key={user.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-of-border px-4 py-3"
              >
                <div className="min-w-0">
                  <p className="m-0 font-medium text-of-ink">{user.name}</p>
                  <p className="m-0 truncate text-sm text-of-ink-muted">
                    {user.email} · {user.role}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <Badge tone={user.isActive ? 'success' : 'danger'}>
                    {user.isActive ? 'Active' : 'Inactive'}
                  </Badge>
                  <PrimaryButton
                    type="button"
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
        )}
      </Panel>
    </div>
  )
}
