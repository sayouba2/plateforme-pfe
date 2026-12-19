import { useId, useState, type ReactNode } from 'react'
import { Icon } from './Icon.tsx'

export function FilterDisclosure({
  children,
  label = 'Filtres',
  activeCount = 0,
}: {
  readonly children: ReactNode
  readonly label?: string
  readonly activeCount?: number
}) {
  const [open, setOpen] = useState(false)
  const id = useId()
  const accessibleLabel = activeCount > 0 ? `${label} (${activeCount} actif${activeCount > 1 ? 's' : ''})` : label

  return (
    <div className="filter-disclosure" data-open={open || undefined}>
      <button
        type="button"
        className={`ui-icon-button filter-disclosure-toggle${open || activeCount > 0 ? ' filter-disclosure-toggle--active' : ''}`}
        aria-label={accessibleLabel}
        title={accessibleLabel}
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((previous) => !previous)}
      >
        <Icon name="filter" size={18} />
        {activeCount > 0 ? <span className="filter-disclosure-count" aria-hidden="true">{activeCount}</span> : null}
      </button>
      <div id={id} className="filter-disclosure-panel" hidden={!open}>
        {children}
      </div>
    </div>
  )
}
