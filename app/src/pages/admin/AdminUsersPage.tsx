import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import { Users } from 'lucide-react'
import { PageHeader } from '../../components/layout/PageHeader'
import { SideDrawer } from '../../components/admin/SideDrawer'
import { EmptyState } from '../../components/ui/EmptyState'
import { Panel, PanelHeader } from '../../components/ui/Panel'
import {
  FieldLabel,
  PrimaryButton,
  SecondaryButton,
  TextInput,
  TextSelect,
} from '../../components/ui/Field'
import { Badge } from '../../components/ui/Badge'
import { ConfirmDialog } from '../../components/ui/ConfirmDialog'
import { OverflowMenu } from '../../components/ui/OverflowMenu'
import { useAuth } from '../../context/AuthContext'
import { apiRequest, ApiError } from '../../lib/api'
import { formatRoleLabel } from '../../lib/roles'

interface AdminUser {
  id: string
  email: string
  name: string
  role: string
  isActive: boolean
  canAccessObservability: boolean
}

type DrawerMode = 'create' | 'edit' | null

const ROLE_OPTIONS = [
  'REQUESTER',
  'SOLUTION_ARCHITECT',
  'PROJECT_MANAGER',
  'DEVELOPMENT_LEAD',
  'DEVELOPER',
  'OPERATIONS_LEAD',
  'ADMINISTRATOR',
] as const

export function AdminUsersPage() {
  const { permissions } = useAuth()
  const [users, setUsers] = useState<AdminUser[]>([])
  const [message, setMessage] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [roleFilter, setRoleFilter] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const [drawerMode, setDrawerMode] = useState<DrawerMode>(null)
  const [editingUser, setEditingUser] = useState<AdminUser | null>(null)
  const [deactivateTarget, setDeactivateTarget] = useState<AdminUser | null>(null)
  const [busy, setBusy] = useState(false)
  const [form, setForm] = useState({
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

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    return users.filter((user) => {
      if (roleFilter && user.role !== roleFilter) return false
      if (statusFilter === 'active' && !user.isActive) return false
      if (statusFilter === 'inactive' && user.isActive) return false
      if (!q) return true
      return (
        user.name.toLowerCase().includes(q) ||
        user.email.toLowerCase().includes(q) ||
        formatRoleLabel(user.role).toLowerCase().includes(q)
      )
    })
  }, [users, query, roleFilter, statusFilter])

  if (!permissions?.canManageUsers) {
    return (
      <Panel>
        <p className="text-sm text-of-ink-muted">
          User management is available to administrators only.
        </p>
      </Panel>
    )
  }

  function openCreate() {
    setEditingUser(null)
    setForm({ email: '', name: '', role: 'REQUESTER', password: '' })
    setDrawerMode('create')
    setError(null)
  }

  function openEdit(user: AdminUser) {
    setEditingUser(user)
    setForm({
      email: user.email,
      name: user.name,
      role: user.role,
      password: '',
    })
    setDrawerMode('edit')
    setError(null)
  }

  async function submitForm(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setMessage(null)
    setError(null)
    try {
      if (drawerMode === 'create') {
        await apiRequest('/api/v1/admin/users', {
          method: 'POST',
          body: JSON.stringify(form),
        })
        setMessage('User account created')
      } else if (editingUser) {
        await apiRequest(`/api/v1/admin/users/${editingUser.id}`, {
          method: 'PATCH',
          body: JSON.stringify({
            name: form.name,
            role: form.role,
            ...(form.password.trim()
              ? { password: form.password.trim() }
              : {}),
          }),
        })
        setMessage('User account updated')
      }
      setDrawerMode(null)
      await refresh()
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Save failed')
    } finally {
      setBusy(false)
    }
  }

  async function setActive(user: AdminUser, isActive: boolean) {
    setBusy(true)
    setError(null)
    try {
      await apiRequest(`/api/v1/admin/users/${user.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ isActive }),
      })
      setMessage(isActive ? 'User activated' : 'User deactivated')
      setDeactivateTarget(null)
      await refresh()
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Update failed')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="of-page space-y-5">
      <PageHeader
        description="Local OperateFlow account directory for demo and development environments. Accounts are created directly — there is no invitation workflow."
        actions={
          <PrimaryButton type="button" onClick={openCreate}>
            Create user
          </PrimaryButton>
        }
      />

      {message ? (
        <p className="text-sm text-emerald-700" role="status">
          {message}
        </p>
      ) : null}
      {error && !drawerMode ? (
        <p className="text-sm text-of-danger" role="alert">
          {error}
        </p>
      ) : null}

      <Panel>
        <PanelHeader
          title="User directory"
          description={`${filtered.length} of ${users.length} account${users.length === 1 ? '' : 's'}`}
        />
        <div className="mb-4 flex flex-wrap gap-3">
          <div className="min-w-[14rem] flex-1">
            <FieldLabel htmlFor="user-q" showOptionalHint={false}>
              Search
            </FieldLabel>
            <TextInput
              id="user-q"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Name, email, or persona"
            />
          </div>
          <div className="w-full max-w-[12rem]">
            <FieldLabel htmlFor="user-role" showOptionalHint={false}>
              Persona
            </FieldLabel>
            <TextSelect
              id="user-role"
              value={roleFilter}
              onChange={(event) => setRoleFilter(event.target.value)}
            >
              <option value="">All personas</option>
              {ROLE_OPTIONS.map((role) => (
                <option key={role} value={role}>
                  {formatRoleLabel(role)}
                </option>
              ))}
            </TextSelect>
          </div>
          <div className="w-full max-w-[10rem]">
            <FieldLabel htmlFor="user-status" showOptionalHint={false}>
              Status
            </FieldLabel>
            <TextSelect
              id="user-status"
              value={statusFilter}
              onChange={(event) => setStatusFilter(event.target.value)}
            >
              <option value="">All</option>
              <option value="active">Active</option>
              <option value="inactive">Inactive</option>
            </TextSelect>
          </div>
        </div>

        {filtered.length === 0 ? (
          <EmptyState
            icon={Users}
            title={users.length === 0 ? 'No users yet' : 'No matching users'}
            description={
              users.length === 0
                ? 'Create a local account to begin.'
                : 'Try a different search or filter.'
            }
            action={
              users.length === 0 ? (
                <PrimaryButton type="button" onClick={openCreate}>
                  Create user
                </PrimaryButton>
              ) : undefined
            }
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="of-table min-w-full text-left text-sm">
              <thead>
                <tr className="border-b border-of-border text-xs text-of-ink-muted">
                  <th className="py-2 pr-3 font-medium">Name</th>
                  <th className="py-2 pr-3 font-medium">Email</th>
                  <th className="py-2 pr-3 font-medium">Persona</th>
                  <th className="py-2 pr-3 font-medium">Observability</th>
                  <th className="py-2 pr-3 font-medium">Status</th>
                  <th className="py-2 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((user) => (
                  <tr key={user.id} className="border-b border-of-border/70">
                    <td className="py-2.5 pr-3 font-medium text-of-ink">
                      {user.name}
                    </td>
                    <td className="py-2.5 pr-3 text-of-ink-secondary">
                      {user.email}
                    </td>
                    <td className="py-2.5 pr-3">
                      {formatRoleLabel(user.role)}
                    </td>
                    <td className="py-2.5 pr-3 text-of-ink-secondary">
                      {user.canAccessObservability ? 'Yes' : 'No'}
                    </td>
                    <td className="py-2.5 pr-3">
                      <Badge tone={user.isActive ? 'success' : 'danger'}>
                        {user.isActive ? 'Active' : 'Inactive'}
                      </Badge>
                    </td>
                    <td className="py-2.5 text-right">
                      <div className="inline-flex justify-end">
                        <OverflowMenu
                          label={`Actions for ${user.name}`}
                          items={[
                            {
                              id: 'edit',
                              label: 'Edit user',
                              onSelect: () => openEdit(user),
                            },
                            user.isActive
                              ? {
                                  id: 'deactivate',
                                  label: 'Deactivate',
                                  destructive: true,
                                  onSelect: () => setDeactivateTarget(user),
                                }
                              : {
                                  id: 'activate',
                                  label: 'Activate',
                                  onSelect: () => void setActive(user, true),
                                },
                          ]}
                        />
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      <SideDrawer
        open={drawerMode != null}
        title={drawerMode === 'create' ? 'Create user' : 'Edit user'}
        subtitle="Local account management — not an email invitation."
        onClose={() => {
          if (!busy) setDrawerMode(null)
        }}
        footer={
          <>
            <SecondaryButton
              type="button"
              disabled={busy}
              onClick={() => setDrawerMode(null)}
            >
              Cancel
            </SecondaryButton>
            <PrimaryButton
              type="submit"
              form="admin-user-form"
              disabled={busy}
            >
              {busy
                ? 'Saving…'
                : drawerMode === 'create'
                  ? 'Create user'
                  : 'Save changes'}
            </PrimaryButton>
          </>
        }
      >
        {error && drawerMode ? (
          <p className="mb-3 text-sm text-of-danger" role="alert">
            {error}
          </p>
        ) : null}
        <form id="admin-user-form" onSubmit={submitForm} className="grid gap-3">
          <div>
            <FieldLabel htmlFor="user-email" required>
              Email
            </FieldLabel>
            <TextInput
              id="user-email"
              value={form.email}
              disabled={drawerMode === 'edit'}
              onChange={(event) =>
                setForm((current) => ({ ...current, email: event.target.value }))
              }
              required={drawerMode === 'create'}
            />
          </div>
          <div>
            <FieldLabel htmlFor="user-name" required>
              Name
            </FieldLabel>
            <TextInput
              id="user-name"
              value={form.name}
              onChange={(event) =>
                setForm((current) => ({ ...current, name: event.target.value }))
              }
              required
            />
          </div>
          <div>
            <FieldLabel htmlFor="user-form-role" required>
              Persona / role
            </FieldLabel>
            <TextSelect
              id="user-form-role"
              value={form.role}
              onChange={(event) =>
                setForm((current) => ({ ...current, role: event.target.value }))
              }
            >
              {ROLE_OPTIONS.map((role) => (
                <option key={role} value={role}>
                  {formatRoleLabel(role)}
                </option>
              ))}
            </TextSelect>
          </div>
          <div>
            <FieldLabel
              htmlFor="user-password"
              required={drawerMode === 'create'}
            >
              {drawerMode === 'create'
                ? 'Temporary password'
                : 'New password (optional)'}
            </FieldLabel>
            <TextInput
              id="user-password"
              type="password"
              value={form.password}
              onChange={(event) =>
                setForm((current) => ({
                  ...current,
                  password: event.target.value,
                }))
              }
              required={drawerMode === 'create'}
              minLength={drawerMode === 'create' || form.password ? 10 : undefined}
            />
          </div>
        </form>
      </SideDrawer>

      <ConfirmDialog
        open={Boolean(deactivateTarget)}
        title="Deactivate user"
        message={
          deactivateTarget ? (
            <p>
              Deactivate <strong>{deactivateTarget.name}</strong> (
              {deactivateTarget.email})? The account remains in the directory but
              cannot sign in.
            </p>
          ) : null
        }
        confirmLabel="Deactivate"
        destructive
        busy={busy}
        onCancel={() => {
          if (!busy) setDeactivateTarget(null)
        }}
        onConfirm={() => {
          if (deactivateTarget) void setActive(deactivateTarget, false)
        }}
      />
    </div>
  )
}
