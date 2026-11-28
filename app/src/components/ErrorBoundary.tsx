import { Component, type ErrorInfo, type ReactNode } from 'react'
import { SecondaryButton } from './ui/Field'

interface Props {
  children: ReactNode
  title?: string
}

interface State {
  error: Error | null
}

/**
 * Surfaces unexpected render failures instead of a blank screen.
 * Does not suppress the underlying error — shows message + recovery action.
 */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null }

  static getDerivedStateFromError(error: Error): State {
    return { error }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Intake render failure', error, info.componentStack)
  }

  render() {
    if (!this.state.error) return this.props.children

    return (
      <div className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-5 text-sm text-rose-900">
        <p className="font-semibold">
          {this.props.title ?? 'Something went wrong while updating this view.'}
        </p>
        <p className="mt-2 break-words text-rose-800">
          {this.state.error.message}
        </p>
        <div className="mt-4">
          <SecondaryButton
            type="button"
            onClick={() => this.setState({ error: null })}
          >
            Try again
          </SecondaryButton>
        </div>
      </div>
    )
  }
}
