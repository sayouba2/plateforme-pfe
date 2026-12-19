import { useEffect, useState, type FormEvent } from 'react'
import { AuthLayout } from '../components/layout/AuthLayout.tsx'
import { AlertBanner } from '../components/ui/AlertBanner.tsx'
import { SubmitButton } from '../components/ui/SubmitButton.tsx'
import { authService, type AuthService } from '../services/authService.ts'
import { ApiClientError } from '../types/auth.ts'

interface ConfirmEmailPageProps {
  readonly onNavigate: (path: string) => void
  readonly service?: AuthService
}

export function ConfirmEmailPage({
  onNavigate,
  service = authService,
}: ConfirmEmailPageProps) {
  const [token, setToken] = useState<string | null>(() =>
    new URLSearchParams(window.location.hash.slice(1)).get('token'),
  )
  const [isLoading, setIsLoading] = useState(false)
  const [confirmed, setConfirmed] = useState(false)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)

  useEffect(() => {
    if (window.location.hash) {
      window.history.replaceState(window.history.state, '', window.location.pathname)
    }
  }, [])

  async function handleConfirm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!token || isLoading) {
      return
    }

    setErrorMessage(null)
    setIsLoading(true)
    try {
      await service.confirmStudentEmail(token)
      setToken(null)
      setConfirmed(true)
    } catch (error) {
      if (error instanceof ApiClientError) {
        if (error.code === 'CONFIRMATION_LINK_INVALID' || error.status === 422) {
          setToken(null)
          setErrorMessage('Ce lien est invalide, expiré ou a déjà été utilisé.')
        } else {
          setErrorMessage(error.message)
        }
      } else {
        setErrorMessage('La confirmation a échoué. Réessayez dans un instant.')
      }
    } finally {
      setIsLoading(false)
    }
  }

  if (confirmed) {
    return (
      <AuthLayout
        titre="Compte activé"
        sousTitre="Votre adresse e-mail institutionnelle est confirmée. Vous pouvez maintenant vous connecter."
      >
        <div className="auth-actions-centre">
          <a
            className="bouton-auth-principal"
            href="/connexion"
            onClick={(event) => {
              event.preventDefault()
              onNavigate('/connexion')
            }}
          >
            Se connecter
          </a>
        </div>
      </AuthLayout>
    )
  }

  return (
    <AuthLayout titre="Confirmation">
      {errorMessage ? <AlertBanner variant="error" message={errorMessage} /> : null}

      {token ? (
        <form className="formulaire" onSubmit={handleConfirm}>
          <p className="auth-carte-soustitre">
            Validez votre adresse e-mail institutionnelle pour activer votre compte étudiant.
          </p>
          <SubmitButton
            label="Confirmer mon adresse"
            loadingLabel="Confirmation en cours…"
            isLoading={isLoading}
          />
        </form>
      ) : (
        <>
          {!errorMessage ? (
            <AlertBanner variant="info" message="Le lien de confirmation est incomplet." />
          ) : null}
          <p className="auth-pied-carte">
            Pour demander un nouveau lien, utilisez l’application mobile.
          </p>
          <div className="auth-actions-centre">
            <a
              className="bouton-auth-principal"
              href="/connexion"
              onClick={(event) => {
                event.preventDefault()
                onNavigate('/connexion')
              }}
            >
              Retour à la connexion
            </a>
          </div>
        </>
      )}
    </AuthLayout>
  )
}
