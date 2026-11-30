import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { OperateFlowMark } from '../components/brand/OperateFlowMark'
import { IntegrationNetwork } from '../components/brand/IntegrationNetwork'
import { PrimaryButton, SecondaryButton } from '../components/ui/Field'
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
  const [selectedKey, setSelectedKey] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [personasLoading, setPersonasLoading] = useState(false)

  useEffect(() => {
    if (authMode !== 'demo') return
    setPersonasLoading(true)
    void loadDemoPersonas()
      .then((list) => {
        setPersonas(list)
        setSelectedKey((current) => {
          if (current && list.some((persona) => persona.key === current)) {
            return current
          }
          const matched = user
            ? list.find((persona) => persona.email === user.email)
            : null
          return matched?.key ?? list[0]?.key ?? null
        })
      })
      .catch((err) =>
        setError(
          err instanceof ApiError
            ? err.message
            : 'Unable to load workspace personas',
        ),
      )
      .finally(() => setPersonasLoading(false))
  }, [authMode, loadDemoPersonas, user])

  async function enterWorkspace() {
    if (!selectedKey) return
    setSubmitting(true)
    setError(null)
    try {
      const nextPermissions = await selectPersona(selectedKey)
      navigate(getHomePath(nextPermissions), { replace: true })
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

  async function continueSignedIn() {
    setError(null)
    if (user) {
      navigate(getHomePath(permissions), { replace: true })
      return
    }
    navigate('/login', { replace: true })
  }

  return (
    <div className="relative min-h-full overflow-hidden bg-of-canvas">
      <IntegrationNetwork />

      <div
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            'linear-gradient(115deg, rgb(243 246 250 / 0.96) 0%, rgb(243 246 250 / 0.9) 42%, rgb(243 246 250 / 0.55) 72%, rgb(243 246 250 / 0.72) 100%)',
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
            <span className="rounded-md border border-of-border bg-of-surface/90 px-2.5 py-1 text-xs font-medium text-of-ink-muted backdrop-blur-sm">
              Demo environment
            </span>
          ) : null}
        </header>

        <main className="flex flex-1 flex-col justify-center gap-12 py-12 lg:flex-row lg:items-center lg:gap-16 lg:py-16">
          <section className="of-landing-copy max-w-lg shrink-0 space-y-4">
            <div className="flex items-center gap-4">
              <OperateFlowMark className="h-14 w-14 sm:h-16 sm:w-16" />
              <h1 className="m-0 text-4xl font-semibold tracking-tight text-of-ink sm:text-5xl">
                OperateFlow
              </h1>
            </div>
            <p className="text-xl font-medium leading-snug text-of-ink-secondary sm:text-2xl">
              AI-Powered Delivery Coordination Platform
            </p>

            {authMode !== 'demo' ? (
              <div className="flex flex-wrap items-center gap-3 pt-2">
                <PrimaryButton
                  type="button"
                  disabled={loading}
                  onClick={() => void continueSignedIn()}
                >
                  {user ? 'Continue to workspace' : 'Sign in'}
                </PrimaryButton>
              </div>
            ) : null}
          </section>

          <section className="of-landing-cards w-full min-w-0 max-w-md lg:max-w-sm">
            {authMode === 'demo' ? (
              <div className="rounded-xl border border-of-border bg-of-surface/95 p-5 shadow-of-panel backdrop-blur-md">
                <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h2 className="m-0 text-[1.25rem] font-semibold tracking-tight text-of-ink">
                      Enter as a persona
                    </h2>
                    <p className="mt-1 text-sm text-of-ink-muted">
                      Explore implemented intake, assessment, estimation, and
                      AI governance capabilities.
                    </p>
                  </div>
                  {user ? (
                    <SecondaryButton
                      type="button"
                      onClick={() => void logout()}
                      className="!px-3 !py-1.5 text-xs"
                    >
                      Clear session
                    </SecondaryButton>
                  ) : null}
                </div>

                {error ? (
                  <p className="mb-3 text-sm text-of-danger" role="alert">
                    {error}
                  </p>
                ) : null}

                {personasLoading ? (
                  <p className="text-sm text-of-ink-muted">Loading personas…</p>
                ) : (
                  <>
                    <ul
                      className="m-0 list-none divide-y divide-of-border overflow-hidden rounded-lg border border-of-border p-0"
                      role="listbox"
                      aria-label="Workspace personas"
                    >
                      {personas.map((persona) => {
                        const isSelected = selectedKey === persona.key
                        return (
                          <li key={persona.key}>
                            <button
                              type="button"
                              role="option"
                              aria-selected={isSelected}
                              disabled={submitting || loading}
                              onClick={() => setSelectedKey(persona.key)}
                              className={`flex w-full items-center gap-3 px-3.5 py-2.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-of-primary/30 disabled:cursor-not-allowed disabled:opacity-60 ${
                                isSelected
                                  ? 'bg-of-primary-soft'
                                  : 'bg-of-surface hover:bg-of-canvas'
                              }`}
                            >
                              <span
                                className={`inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full border ${
                                  isSelected
                                    ? 'border-of-primary bg-of-primary'
                                    : 'border-of-border-strong bg-of-surface'
                                }`}
                                aria-hidden="true"
                              >
                                {isSelected ? (
                                  <span className="h-1.5 w-1.5 rounded-full bg-white" />
                                ) : null}
                              </span>
                              <span className="min-w-0 flex-1">
                                <span className="block text-sm font-medium text-of-ink">
                                  {persona.title}
                                </span>
                                <span className="mt-0.5 block text-xs text-of-ink-muted">
                                  {persona.name}
                                </span>
                              </span>
                            </button>
                          </li>
                        )
                      })}
                    </ul>

                    <div className="mt-4">
                      <PrimaryButton
                        type="button"
                        className="w-full justify-center"
                        disabled={
                          !selectedKey || submitting || loading || personas.length === 0
                        }
                        onClick={() => void enterWorkspace()}
                      >
                        {submitting ? 'Entering…' : 'Enter Workspace'}
                      </PrimaryButton>
                    </div>
                  </>
                )}
              </div>
            ) : error ? (
              <p className="text-sm text-of-danger" role="alert">
                {error}
              </p>
            ) : null}
          </section>
        </main>
      </div>

      <style>{`
        .of-landing-copy {
          animation: of-fade-up 700ms ease-out both;
        }
        .of-landing-cards {
          animation: of-fade-up 700ms ease-out 120ms both;
        }
        @keyframes of-fade-up {
          from { opacity: 0; transform: translateY(14px); }
          to { opacity: 1; transform: translateY(0); }
        }
        @media (prefers-reduced-motion: reduce) {
          .of-landing-copy,
          .of-landing-cards {
            animation: none;
          }
        }
      `}</style>
    </div>
  )
}
