import { useNavigate } from 'react-router-dom'
import { FileQuestion } from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import { getHomePath } from '../lib/home-path'
import { EmptyState } from '../components/ui/EmptyState'
import { PrimaryButton } from '../components/ui/Field'

export function NotFoundPage() {
  const navigate = useNavigate()
  const { permissions } = useAuth()
  const home = getHomePath(permissions)

  return (
    <div className="of-page flex min-h-[50vh] items-center justify-center py-12">
      <EmptyState
        icon={FileQuestion}
        title="Page not found"
        description="This path is not part of the OperateFlow workspace. Return to your home dashboard to continue."
        action={
          <PrimaryButton type="button" onClick={() => navigate(home)}>
            Go to home
          </PrimaryButton>
        }
      />
    </div>
  )
}
