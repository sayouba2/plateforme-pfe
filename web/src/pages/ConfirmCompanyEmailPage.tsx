import { useEffect, useState, type FormEvent } from 'react'
import { AuthLayout } from '../components/layout/AuthLayout.tsx'
import { AlertBanner } from '../components/ui/AlertBanner.tsx'
import { SubmitButton } from '../components/ui/SubmitButton.tsx'
import { MARQUE, TITRE_SITE } from '../config/brand.ts'
import { authService, type AuthService } from '../services/authService.ts'
import { ApiClientError } from '../types/auth.ts'

interface ConfirmCompanyEmailPageProps {
  readonly onNavigate: (path: string) => void
  readonly service?: AuthService
}

export function ConfirmCompanyEmailPage({
  onNavigate,
  service = authService,
}: ConfirmCompanyEmailPageProps) {
  const [token, setToken] = useState<string | null>(() =>
    new URLSearchParams(window.location.hash.slice(1)).get('token'),
  )
  const [isLoading, setIsLoading] = useState(false)
  const [confirmed, setConfirmed] = useState(false)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)

  useEffect(() => {
    document.title = `Confirmation entreprise · ${MARQUE}`
    if (window.location.hash) {
      window.history.replaceState(window.history.state, '', window.location.pathname)
    }
    return () => {
      document.title = TITRE_SITE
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
      await service.confirmCompanyEmail(token)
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
        titre="Adresse e-mail confirmée"
        sousTitre="Votre compte responsable entreprise est maintenant en attente de validation par un administrateur avant votre première connexion."
      >
        <AlertBanner
          variant="info"
          message="Conformément à la procédure de vérification, vous pourrez vous connecter dès qu’un administrateur aura validé votre entreprise."
        />
        <div className="auth-actions-centre">
          <a
            className="bouton-auth-principal"
            href="/connexion"
            onClick={(event) => {
              event.preventDefault()
              onNavigate('/connexion')
            }}
          >
            Aller à la connexion
          </a>
        </div>
      </AuthLayout>
    )
  }

  return (
    <AuthLayout titre="Confirmation entreprise">
      {errorMessage ? <AlertBanner variant="error" message={errorMessage} /> : null}

      {token ? (
        <form className="formulaire" onSubmit={handleConfirm}>
          <p className="auth-carte-soustitre">
            Confirmez votre adresse e-mail professionnelle pour transmettre votre demande de compte
            entreprise à validation administrative.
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
          <div className="auth-actions-centre">
            <a
              className="bouton-auth-principal"
              href="/inscription-entreprise"
              onClick={(event) => {
                event.preventDefault()
                onNavigate('/inscription-entreprise')
              }}
            >
              Demander un nouveau lien
            </a>
          </div>
        </>
      )}
    </AuthLayout>
  )
}
