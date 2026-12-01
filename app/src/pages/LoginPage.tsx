import { useEffect, useState, type FormEvent } from 'react'
import { Navigate, useNavigate } from 'react-router-dom'
import { OperateFlowMark } from '../components/brand/OperateFlowMark'
import {
  FieldLabel,
  PrimaryButton,
  TextInput,
} from '../components/ui/Field'
import { useAuth } from '../context/AuthContext'
import { ApiError, type DemoPersona } from '../lib/api'
import { getHomePath } from '../lib/home-path'

export function LoginPage() {
  const {
    user,
    permissions,
    loading,
    authMode,
    login,
    selectPersona,
    loadDemoPersonas,
  } = useAuth()
  const navigate = useNavigate()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [personas, setPersonas] = useState<DemoPersona[]>([])
  const [personasLoading, setPersonasLoading] = useState(false)

  useEffect(() => {
    if (authMode !== 'demo') return
    setPersonasLoading(true)
    void loadDemoPersonas()
      .then(setPersonas)
      .catch((err) =>
        setError(
          err instanceof ApiError
            ? err.message
            : 'Unable to load demo personas',
        ),
      )
      .finally(() => setPersonasLoading(false))
  }, [authMode, loadDemoPersonas])

  if (!loading && authMode === 'demo') {
    return <Navigate to="/" replace />
  }

  if (!loading && user) {
    return <Navigate to={getHomePath(permissions, user?.role)} replace />
  }

  async function onSubmit(event: FormEvent) {
    event.preventDefault()
    setSubmitting(true)
    setError(null)
    try {
      const next = await login(email.trim(), password)
      navigate(getHomePath(next.permissions, next.user.role), { replace: true })
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : 'Unable to sign in. Please try again.',
      )
    } finally {
      setSubmitting(false)
    }
  }

  async function onSelectPersona(personaKey: string) {
    setSubmitting(true)
    setError(null)
    try {
      const next = await selectPersona(personaKey)
      navigate(getHomePath(next.permissions, next.user.role), { replace: true })
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : 'Unable to select persona. Please try again.',
      )
    } finally {
      setSubmitting(false)
    }
  }

  if (authMode === 'demo') {
    return (
      <div className="relative flex min-h-full items-center justify-center overflow-hidden bg-of-canvas px-4 py-10">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_top,_rgba(15,76,129,0.08),_transparent_55%)]"
        />
        <div className="relative w-full max-w-3xl">
          <div className="mb-8 flex flex-col items-center text-center">
            <OperateFlowMark className="h-12 w-12" />
            <h1 className="mt-4 text-2xl font-semibold tracking-tight text-of-ink">
              OperateFlow
            </h1>
            <p className="mt-2 max-w-xl text-sm text-of-ink-muted">
              Choose a demo persona to explore intake, administration, and
              delivery coordination capabilities.
            </p>
            <span className="mt-3 inline-flex items-center rounded-md border border-of-border bg-of-surface px-2.5 py-1 text-[11px] font-semibold tracking-[0.08em] text-of-ink-muted uppercase">
              Demo Mode
            </span>
          </div>

          {error ? (
            <p className="mb-4 text-center text-sm text-rose-700" role="alert">
              {error}
            </p>
          ) : null}

          {personasLoading ? (
            <p className="text-center text-sm text-of-ink-muted">
              Loading personas…
            </p>
          ) : (
            <ul className="grid gap-3 sm:grid-cols-2">
              {personas.map((persona) => (
                <li key={persona.key}>
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => void onSelectPersona(persona.key)}
                    className="flex h-full w-full flex-col rounded-2xl border border-of-border bg-of-surface p-5 text-left shadow-of-panel transition-colors hover:border-of-primary/40 hover:bg-of-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-of-primary/30 disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    <span className="text-base font-semibold text-of-ink">
                      {persona.title}
                    </span>
                    <span className="mt-1 text-sm text-of-ink-muted">
                      {persona.name}
                    </span>
                    <span className="mt-3 text-sm leading-relaxed text-of-ink-muted">
                      {persona.description}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    )
  }

  return (
    <div className="flex min-h-full items-center justify-center bg-of-canvas px-4 py-10">
      <div className="w-full max-w-md">
        <div className="mb-8 flex flex-col items-center text-center">
          <OperateFlowMark className="h-12 w-12" />
          <h1 className="mt-4 text-2xl font-semibold tracking-tight text-of-ink">
            OperateFlow
          </h1>
          <p className="mt-2 text-sm text-of-ink-muted">
            Sign in to OperateFlow
          </p>
        </div>

        <form
          onSubmit={onSubmit}
          className="rounded-2xl border border-of-border bg-of-surface p-6 shadow-of-panel"
        >
          <div className="space-y-4">
            <div>
              <FieldLabel htmlFor="email" required>
                Email
              </FieldLabel>
              <TextInput
                id="email"
                name="email"
                type="email"
                autoComplete="username"
                required
                value={email}
                onChange={(event) => setEmail(event.target.value)}
              />
            </div>
            <div>
              <FieldLabel htmlFor="password" required>
                Password
              </FieldLabel>
              <TextInput
                id="password"
                name="password"
                type="password"
                autoComplete="current-password"
                required
                value={password}
                onChange={(event) => setPassword(event.target.value)}
              />
            </div>
          </div>

          {error ? (
            <p className="mt-4 text-sm text-rose-700" role="alert">
              {error}
            </p>
          ) : null}

          <PrimaryButton
            type="submit"
            className="mt-6 w-full"
            disabled={submitting || loading}
          >
            {submitting ? 'Signing in…' : 'Sign in'}
          </PrimaryButton>

          {authMode === 'local' ? (
            <p className="mt-4 text-center text-xs text-of-ink-muted">
              Local authentication. Demo Mode is disabled.
            </p>
          ) : null}
        </form>

        {authMode === null && !loading ? (
          <p className="mt-4 text-center text-xs text-of-ink-muted">
            Unable to determine auth mode. Confirm the API is running.
          </p>
        ) : null}
      </div>
    </div>
  )
}
