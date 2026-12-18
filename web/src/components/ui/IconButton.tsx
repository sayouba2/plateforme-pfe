import type { ComponentPropsWithoutRef } from 'react'
import { Icon, type IconName } from './Icon.tsx'

interface IconButtonProps extends Omit<ComponentPropsWithoutRef<'button'>, 'children'> {
  readonly icon: IconName
  readonly label: string
  readonly variant?: 'default' | 'danger'
}

export function IconButton({ icon, label, variant = 'default', className, type = 'button', ...props }: IconButtonProps) {
  return (
    <button
      {...props}
      type={type}
      className={['ui-icon-button', variant === 'danger' && 'ui-icon-button--danger', className].filter(Boolean).join(' ')}
      aria-label={label}
      title={label}
    >
      <Icon name={icon} />
    </button>
  )
}
