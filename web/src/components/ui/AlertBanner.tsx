import { Icon } from './Icon.tsx'

interface AlertBannerProps {
  readonly variant: 'error' | 'success' | 'info'
  readonly message: string
}

export function AlertBanner({ variant, message }: AlertBannerProps) {
  const role = variant === 'error' ? 'alert' : 'status'

  return (
    <div className={`alerte alerte--${variant}`} role={role} aria-live="polite">
      <Icon name={variant === 'error' ? 'alert' : variant === 'success' ? 'check' : 'info'} />
      <p>{message}</p>
    </div>
  )
}
