import { useEffect, useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { OperateFlowMark } from '../components/brand/OperateFlowMark'
import { IntegrationNetwork } from '../components/brand/IntegrationNetwork'
import { PrimaryButton, TextSelect } from '../components/ui/Field'
import { useAuth } from '../context/AuthContext'
import { ApiError, type DemoPersona } from '../lib/api'
import { getHomePath } from '../lib/home-path'

export function LandingPage() {
  const {
    authMode,
    user,
    permissions,
    loading,
    selectPersona,
    loadDemoPersonas,
    logout,
  } = useAuth()
  const navigate = useNavigate()
  const [personas, setPersonas] = useState<DemoPersona[]>([])
  const [personaKey, setPersonaKey] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [personasLoading, setPersonasLoading] = useState(false)

  useEffect(() => {
    if (authMode !== 'demo') return
    setPersonasLoading(true)
    void loadDemoPersonas()
      .then((list) => {
        setPersonas(list)
        const current = list.find((item) => item.email === user?.email)
        setPersonaKey(current?.key ?? list[0]?.key ?? '')
      })
      .catch((err) =>
        setError(
          err instanceof ApiError
            ? err.message
            : 'Unable to load workspace personas',
        ),
      )
      .finally(() => setPersonasLoading(false))
  }, [authMode, loadDemoPersonas, user?.email])

  async function enterWorkspace(event: FormEvent) {
    event.preventDefault()
    setSubmitting(true)
    setError(null)
    try {
      if (authMode === 'demo') {
        if (!personaKey) {
          setError('Select a persona to continue.')
          return
        }
        const nextPermissions = await selectPersona(personaKey)
        navigate(getHomePath(nextPermissions), { replace: true })
        return
      }
      if (user) {
        navigate(getHomePath(permissions), { replace: true })
        return
      }
      navigate('/login', { replace: true })
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : 'Unable to enter workspace. Please try again.',
      )
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="relative min-h-full overflow-hidden bg-of-canvas">
      <IntegrationNetwork />

      {/* Soft veil so copy stays highly readable over the animation */}
      <div
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            'linear-gradient(105deg, rgb(243 246 250 / 0.92) 0%, rgb(243 246 250 / 0.78) 38%, rgb(243 246 250 / 0.28) 68%, rgb(243 246 250 / 0.45) 100%)',
        }}
      />

      <div className="relative z-10 mx-auto flex min-h-full w-full max-w-6xl flex-col px-6 py-8 sm:px-8 lg:px-10">
        <header className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <OperateFlowMark className="h-10 w-10" />
            <span className="text-lg font-semibold tracking-tight text-of-ink">
              OperateFlow
            </span>
          </div>
          {authMode === 'demo' ? (
            <span className="rounded-full border border-of-border bg-of-surface/90 px-3 py-1 text-[11px] font-semibold tracking-[0.14em] text-of-ink-muted uppercase backdrop-blur-sm">
              Demo
            </span>
          ) : null}
        </header>

        <main className="flex flex-1 items-center py-12 lg:py-16">
          <section className="of-landing-copy max-w-xl space-y-6">
            <h1 className="text-4xl font-semibold tracking-tight text-of-ink sm:text-5xl lg:text-[3.35rem] lg:leading-[1.08]">
              OperateFlow
            </h1>
            <p className="text-xl font-medium text-of-ink-secondary sm:text-2xl">
              AI-Powered Delivery Coordination Platform
            </p>
            <p className="max-w-lg text-base leading-relaxed text-of-ink-muted">
              Transform enterprise delivery with intelligent intake, seamless
              collaboration, proactive coordination and end-to-end visibility.
            </p>

            <form
              onSubmit={(event) => void enterWorkspace(event)}
              className="mt-2 max-w-md space-y-4 rounded-2xl border border-of-border bg-of-surface/95 p-5 shadow-of-panel backdrop-blur-md"
            >
              {authMode === 'demo' ? (
                <label className="block">
                  <span className="mb-1.5 block text-xs font-semibold tracking-wide text-of-ink-muted uppercase">
                    Enter as
                  </span>
                  <TextSelect
                    value={personaKey}
                    disabled={personasLoading || submitting || loading}
                    onChange={(event) => setPersonaKey(event.target.value)}
                  >
                    {personasLoading ? (
                      <option value="">Loading personas…</option>
                    ) : (
                      personas.map((persona) => (
                        <option key={persona.key} value={persona.key}>
                          {persona.title}
                        </option>
                      ))
                    )}
                  </TextSelect>
                </label>
              ) : (
                <p className="text-sm text-of-ink-secondary">
                  {user
                    ? `Continue as ${user.name}.`
                    : 'Sign in with your local workspace credentials.'}
                </p>
              )}

              {error ? (
                <p className="text-sm text-rose-700" role="alert">
                  {error}
                </p>
              ) : null}

              <div className="flex flex-wrap items-center gap-3">
                <PrimaryButton
                  type="submit"
                  disabled={
                    submitting ||
                    loading ||
                    (authMode === 'demo' && (!personaKey || personasLoading))
                  }
                >
                  {submitting ? 'Entering…' : 'Enter Workspace'}
                </PrimaryButton>
                {user && authMode === 'demo' ? (
                  <button
                    type="button"
                    className="text-sm font-medium text-of-ink-muted hover:text-of-ink"
                    onClick={() => void logout()}
                  >
                    Clear session
                  </button>
                ) : null}
              </div>
            </form>
          </section>
        </main>
      </div>

      <style>{`
        .of-landing-copy {
          animation: of-fade-up 700ms ease-out both;
        }
        @keyframes of-fade-up {
          from { opacity: 0; transform: translateY(14px); }
          to { opacity: 1; transform: translateY(0); }
        }
        @media (prefers-reduced-motion: reduce) {
          .of-landing-copy {
            animation: none;
          }
        }
      `}</style>
    </div>
  )
}
