import { Icon, type IconName } from '../ui/Icon.tsx'

interface WorkspaceMetric {
  readonly label: string
  readonly value: number
  readonly icon: IconName
  readonly detail?: string | undefined
  readonly total?: number | undefined
}

interface WorkspaceOverviewProps {
  readonly label: string
  readonly metrics: readonly WorkspaceMetric[]
}

export function WorkspaceOverview({ label, metrics }: WorkspaceOverviewProps) {
  return (
    <dl className="role-workspace-overview" aria-label={label}>
      {metrics.map((metric) => (
        <div key={metric.label} className="role-workspace-metric">
          <dt>
            <span className="workspace-icon"><Icon name={metric.icon} size={17} /></span>
            {metric.label}
          </dt>
          <dd>{metric.value.toLocaleString('fr-FR')}</dd>
          {metric.detail ? <dd className="role-workspace-metric-detail">{metric.detail}</dd> : null}
          {metric.total ? (
            <dd className="role-workspace-metric-progress">
              <progress value={metric.value} max={metric.total} aria-label={`${metric.label} sur ${metric.total}`} />
            </dd>
          ) : null}
        </div>
      ))}
    </dl>
  )
}
