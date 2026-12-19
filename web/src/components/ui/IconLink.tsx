import type { ComponentPropsWithoutRef } from 'react'
import { Icon, type IconName } from './Icon.tsx'

export function IconLink({ icon, label, className, ...props }: Omit<ComponentPropsWithoutRef<'a'>, 'children'> & {
  readonly icon: IconName
  readonly label: string
}) {
  return (
    <a {...props} className={className ? `ui-icon-button ${className}` : 'ui-icon-button'} aria-label={label} title={label}>
      <Icon name={icon} />
    </a>
  )
}
