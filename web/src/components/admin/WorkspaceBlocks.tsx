import type { ReactNode } from 'react'
import { Icon, type IconName } from '../ui/Icon.tsx'

interface WorkspaceHeadingProps {
  readonly id: string
  readonly icon: IconName
  readonly title: ReactNode
  readonly description?: string | undefined
  readonly actions?: ReactNode
}

export function WorkspaceHeading({ id, icon, title, description, actions }: WorkspaceHeadingProps) {
  return (
    <div className="workspace-heading">
      <div className="workspace-identity">
        <span className="workspace-icon"><Icon name={icon} size={20} /></span>
        <div>
          <h2 id={id} className="admin-section-titre">{title}</h2>
          {description ? <p className="admin-section-desc">{description}</p> : null}
        </div>
      </div>
      {actions ? <div className="workspace-heading-actions">{actions}</div> : null}
    </div>
  )
}

interface WorkspaceIdentityProps {
  readonly name: string
  readonly detail?: ReactNode
  readonly icon?: IconName
}

export function WorkspaceIdentity({ name, detail, icon }: WorkspaceIdentityProps) {
  const initials = name.trim().split(/\s+/).slice(0, 2).map((word) => word.charAt(0)).join('').toUpperCase()

  return (
    <span className="workspace-identity">
      <span className="workspace-avatar" aria-hidden="true">
        {icon ? <Icon name={icon} size={16} /> : initials}
      </span>
      <span className="workspace-identity-text">
        <strong>{name}</strong>
        {detail ? <span className="admin-cell-secondaire">{detail}</span> : null}
      </span>
    </span>
  )
}

export function WorkspaceResults({
  count,
  label,
  children,
}: {
  readonly count: number
  readonly label: string
  readonly children?: ReactNode
}) {
  return (
    <div className="workspace-results">
      <span><strong>{count.toLocaleString('fr-FR')}</strong> {label}</span>
      {children ? <div className="workspace-results-details">{children}</div> : null}
    </div>
  )
}

export function WorkspaceEmpty({
  icon,
  title,
  detail,
  action,
}: {
  readonly icon: IconName
  readonly title: string
  readonly detail?: string
  readonly action?: ReactNode
}) {
  return (
    <div className="workspace-empty" role="status">
      <span className="workspace-icon"><Icon name={icon} size={22} /></span>
      <strong>{title}</strong>
      {detail ? <p>{detail}</p> : null}
      {action ?? null}
    </div>
  )
}

export function WorkspaceDialogHeading({
  id,
  icon,
  danger,
  children,
}: {
  readonly id: string
  readonly icon: IconName
  readonly danger?: boolean | undefined
  readonly children: ReactNode
}) {
  return (
    <div className="workspace-dialog-heading" data-danger={danger || undefined}>
      <span className="workspace-icon"><Icon name={icon} size={22} /></span>
      <h2 id={id} className="admin-dialog-titre">{children}</h2>
    </div>
  )
}
