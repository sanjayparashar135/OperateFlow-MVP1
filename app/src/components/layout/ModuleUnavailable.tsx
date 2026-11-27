import { Construction } from 'lucide-react'
import { getNavItemByPath } from '../../data/navigation'
import { EmptyState } from '../ui/EmptyState'
import { Panel } from '../ui/Panel'
import { PageHeader } from './PageHeader'

interface ModuleUnavailableProps {
  path: string
}

export function ModuleUnavailable({ path }: ModuleUnavailableProps) {
  const nav = getNavItemByPath(path)

  return (
    <div className="mx-auto w-full max-w-5xl">
      <PageHeader title={nav.title} description={nav.description} />
      <Panel padding="lg" className="!p-0">
        <EmptyState
          icon={Construction}
          title="Not yet implemented"
          description={`${nav.label} will be available in a later build. Navigation is in place so the application shell is ready for upcoming modules.`}
        />
      </Panel>
    </div>
  )
}
