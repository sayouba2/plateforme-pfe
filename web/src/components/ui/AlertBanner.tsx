interface AlertBannerProps {
  readonly variant: 'error' | 'success' | 'info'
  readonly message: string
}

export function AlertBanner({ variant, message }: AlertBannerProps) {
  const role = variant === 'error' ? 'alert' : 'status'

  return (
    <div className={`alerte alerte--${variant}`} role={role} aria-live="polite">
      <p>{message}</p>
    </div>
  )
}
