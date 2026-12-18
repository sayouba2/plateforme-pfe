import { useEffect, useId, useRef, useState } from 'react'
import { useAuth } from '../../context/useAuth.ts'
import { Icon } from '../ui/Icon.tsx'
import { IconButton } from '../ui/IconButton.tsx'
import { RegulatoryAssistantBox } from './RegulatoryAssistantBox.tsx'

export function AssistantLauncher({ onNavigate }: {
  readonly onNavigate: (path: string, options?: { readonly replace?: boolean }) => void
}) {
  const id = useId()
  const { markSessionExpired } = useAuth()
  const [open, setOpen] = useState(false)
  const containerRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (!open) return
    function onPointerDown(event: PointerEvent) {
      const root = containerRef.current
      if (root && event.target instanceof Node && !root.contains(event.target)) {
        setOpen(false)
      }
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setOpen(false)
        triggerRef.current?.focus()
      }
    }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [open])

  return (
    <div ref={containerRef} className="assistant-launcher">
      {open ? (
        <div
          id={id}
          className="assistant-popover"
          role="dialog"
          aria-label="Assistant réglementaire"
        >
          <IconButton
            icon="close"
            label="Fermer l’assistant"
            className="assistant-popover-close"
            onClick={() => {
              setOpen(false)
              triggerRef.current?.focus()
            }}
          />
          <RegulatoryAssistantBox
            heading="Assistant réglementaire"
            onSessionExpired={() => {
              markSessionExpired()
              onNavigate('/connexion', { replace: true })
            }}
            onMfaRequired={() => onNavigate('/mfa')}
          />
        </div>
      ) : null}
      <button
        ref={triggerRef}
        type="button"
        className="assistant-launcher-button"
        aria-label={open ? 'Fermer l’assistant réglementaire' : 'Ouvrir l’assistant réglementaire'}
        title={open ? 'Fermer l’assistant réglementaire' : 'Ouvrir l’assistant réglementaire'}
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        aria-haspopup="dialog"
        onClick={() => setOpen((previous) => !previous)}
      >
        <span className="assistant-launcher-icon" aria-hidden="true">
          <Icon name={open ? 'close' : 'message'} size={22} />
        </span>
      </button>
    </div>
  )
}
