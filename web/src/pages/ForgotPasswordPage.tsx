import { useEffect, useState, type FormEvent } from 'react'
import { AuthLayout } from '../components/layout/AuthLayout.tsx'
import { AlertBanner } from '../components/ui/AlertBanner.tsx'
import { FormField } from '../components/ui/FormField.tsx'
import { SubmitButton } from '../components/ui/SubmitButton.tsx'
import { MARQUE, TITRE_SITE } from '../config/brand.ts'
import { accountService, type AccountService } from '../services/accountService.ts'
import { ApiClientError } from '../types/auth.ts'
import {
  isValidEmailSyntax,
  LOGIN_EMAIL_MAX_LENGTH,
  normalizeEmail,
} from '../validation/authValidation.ts'

interface ForgotPasswordPageProps {
  readonly onNavigate: (path: string) => void
  readonly service?: AccountService
}

export function ForgotPasswordPage({
  onNavigate,
  service = accountService,
}: ForgotPasswordPageProps) {
  const [email, setEmail] = useState('')
  const [fieldError, setFieldError] = useState<string | undefined>(undefined)
  const [submitError, setSubmitError] = useState<string | null>(null)
  const [successMessage, setSuccessMessage] = useState<string | null>(null)
  const [isLoading, setIsLoading] = useState(false)

  useEffect(() => {
    document.title = `Récupération de compte · ${MARQUE}`
    return () => {
      document.title = TITRE_SITE
    }
  }, [])

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (isLoading) return
    setSubmitError(null)
    setSuccessMessage(null)

    const normalized = normalizeEmail(email)
    if (!normalized || !isValidEmailSyntax(normalized)) {
      setFieldError('Veuillez saisir une adresse e-mail valide.')
      return
    }
    setFieldError(undefined)
    setIsLoading(true)

    try {
      const response = await service.requestPasswordReset(normalized)
      setSuccessMessage(response.detail)
      setEmail('')
    } catch (error) {
      if (error instanceof ApiClientError) {
        setSubmitError(error.message)
      } else {
        setSubmitError('Impossible d’envoyer la demande pour le moment.')
      }
    } finally {
      setIsLoading(false)
    }
  }

  return (
    <AuthLayout
      titre="Mot de passe oublié"
      sousTitre="Saisissez votre adresse e-mail pour recevoir un lien temporaire à usage unique (valable 30 minutes)."
    >
      {successMessage ? <AlertBanner variant="success" message={successMessage} /> : null}
      {submitError ? <AlertBanner variant="error" message={submitError} /> : null}

      <form className="formulaire" onSubmit={handleSubmit} noValidate>
        <FormField
          id="forgot-email"
          name="email"
          type="email"
          label="Adresse e-mail"
          value={email}
          onChange={(val) => {
            setEmail(val)
            if (fieldError) setFieldError(undefined)
          }}
          autoComplete="email"
          placeholder="prenom.nom@uca.ac.ma"
          error={fieldError}
          required
          disabled={isLoading}
          maxLength={LOGIN_EMAIL_MAX_LENGTH}
        />

        <SubmitButton
          label="Envoyer le lien de réinitialisation"
          loadingLabel="Envoi en cours…"
          isLoading={isLoading}
        />
      </form>

      <p className="auth-pied-carte">
        <a
          className="lien-texte"
          href="/connexion"
          onClick={(event) => {
            event.preventDefault()
            onNavigate('/connexion')
          }}
        >
          Retour à la connexion
        </a>
      </p>
    </AuthLayout>
  )
}
