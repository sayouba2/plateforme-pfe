import { useEffect, useId, useRef, useState } from 'react'
import { useAuth } from '../../context/useAuth.ts'
import { Icon } from '../ui/Icon.tsx'
import { RegulatoryAssistantBox } from './RegulatoryAssistantBox.tsx'
import './assistant-chat.css'

export function AssistantLauncher({ onNavigate }: {
  readonly onNavigate: (path: string, options?: { readonly replace?: boolean }) => void
}) {
  const id = useId()
  const headingId = `${id}-heading`
  const { markSessionExpired } = useAuth()
  const [open, setOpen] = useState(false)
  const dialogRef = useRef<HTMLDialogElement>(null)

  useEffect(() => {
    const dialog = dialogRef.current
    const viewport = window.visualViewport
    if (!open || !dialog || !viewport) return

    function updateViewport() {
      if (!dialog || !viewport) return
      dialog.style.setProperty('--assistant-viewport-height', `${viewport.height}px`)
      dialog.style.setProperty('--assistant-viewport-top', `${viewport.offsetTop}px`)
    }

    updateViewport()
    viewport.addEventListener('resize', updateViewport)
    viewport.addEventListener('scroll', updateViewport)
    return () => {
      viewport.removeEventListener('resize', updateViewport)
      viewport.removeEventListener('scroll', updateViewport)
    }
  }, [open])

  function openAssistant() {
    const dialog = dialogRef.current
    if (!dialog || dialog.open) return
    dialog.showModal()
    setOpen(true)
  }

  return (
    <div className="regulatory-assistant-launcher">
      <button
        type="button"
        className="assistant-launcher-button"
        aria-label="Ouvrir l’assistant Jôbizz"
        title="Ouvrir l’assistant Jôbizz"
        aria-expanded={open}
        aria-controls={id}
        aria-haspopup="dialog"
        onClick={openAssistant}
      >
        <Icon name="message" size={24} />
      </button>
      <dialog
        ref={dialogRef}
        id={id}
        className="regulatory-assistant-dialog"
        aria-labelledby={headingId}
        closedby="any"
        onClose={() => setOpen(dialogRef.current?.open ?? false)}
      >
        <RegulatoryAssistantBox
          open={open}
          headingId={headingId}
          onClose={() => dialogRef.current?.close()}
          onSessionExpired={() => {
            markSessionExpired()
            onNavigate('/connexion', { replace: true })
          }}
          onMfaRequired={() => onNavigate('/mfa')}
        />
      </dialog>
    </div>
  )
}
