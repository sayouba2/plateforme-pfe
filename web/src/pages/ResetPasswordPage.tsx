import { useEffect, useState, type FormEvent } from 'react'
import { AuthLayout } from '../components/layout/AuthLayout.tsx'
import { AlertBanner } from '../components/ui/AlertBanner.tsx'
import { PasswordField } from '../components/ui/PasswordField.tsx'
import { SubmitButton } from '../components/ui/SubmitButton.tsx'
import { MARQUE, TITRE_SITE } from '../config/brand.ts'
import { accountService, type AccountService } from '../services/accountService.ts'
import { ApiClientError } from '../types/auth.ts'
import {
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  validatePasswordLength,
} from '../validation/authValidation.ts'

interface ResetPasswordPageProps {
  readonly onNavigate: (path: string) => void
  readonly service?: AccountService
}

function readTokenFromFragment(): string | null {
  if (typeof window === 'undefined') return null
  const rawHash = window.location.hash.startsWith('#')
    ? window.location.hash.slice(1)
    : window.location.hash
  if (!rawHash) return null
  const params = new URLSearchParams(rawHash)
  const token = params.get('token')?.trim() ?? ''
  return token || null
}

export function ResetPasswordPage({
  onNavigate,
  service = accountService,
}: ResetPasswordPageProps) {
  const [token] = useState<string | null>(() => readTokenFromFragment())
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [passwordError, setPasswordError] = useState<string | undefined>(undefined)
  const [confirmError, setConfirmError] = useState<string | undefined>(undefined)
  const [submitError, setSubmitError] = useState<string | null>(null)
  const [completed, setCompleted] = useState(false)
  const [isLoading, setIsLoading] = useState(false)

  useEffect(() => {
    document.title = `Nouveau mot de passe · ${MARQUE}`
    // Retire immédiatement le jeton de la barre d'adresse (ASVS V6.4 / AS-ADM04).
    if (typeof window !== 'undefined' && window.location.hash) {
      window.history.replaceState(null, '', window.location.pathname)
    }
    return () => {
      document.title = TITRE_SITE
    }
  }, [])

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (isLoading || !token) return

    setSubmitError(null)
    const pwdErr = validatePasswordLength(newPassword)
    const confErr =
      !confirmPassword
        ? 'La confirmation est obligatoire.'
        : confirmPassword !== newPassword
          ? 'Les deux mots de passe ne correspondent pas.'
          : undefined

    setPasswordError(pwdErr)
    setConfirmError(confErr)
    if (pwdErr || confErr) return

    setIsLoading(true)
    try {
      await service.confirmPasswordReset({ token, new_password: newPassword })
      setCompleted(true)
      setNewPassword('')
      setConfirmPassword('')
    } catch (error) {
      if (error instanceof ApiClientError) {
        if (error.fieldErrors.new_password?.[0]) {
          setPasswordError(error.fieldErrors.new_password[0])
        }
        setSubmitError(error.message)
      } else {
        setSubmitError('La réinitialisation a échoué. Réessayez dans un instant.')
      }
    } finally {
      setIsLoading(false)
    }
  }

  if (completed) {
    return (
      <AuthLayout
        titre="Mot de passe mis à jour"
        sousTitre="Toutes vos anciennes sessions ont été révoquées. Connectez-vous avec votre nouveau mot de passe."
      >
        <AlertBanner
          variant="success"
          message="Votre mot de passe a bien été réinitialisé. Si la double authentification (MFA) était active sur votre compte, elle reste exigée."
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

  if (!token) {
    return (
      <AuthLayout titre="Lien de réinitialisation invalide">
        <AlertBanner
          variant="error"
          message="Ce lien est incomplet, expiré ou a déjà été utilisé. Demandez un nouveau lien."
        />
        <div className="auth-actions-centre">
          <a
            className="bouton-auth-principal"
            href="/mot-de-passe-oublie"
            onClick={(event) => {
              event.preventDefault()
              onNavigate('/mot-de-passe-oublie')
            }}
          >
            Demander un nouveau lien
          </a>
        </div>
      </AuthLayout>
    )
  }

  return (
    <AuthLayout
      titre="Choisir un nouveau mot de passe"
      sousTitre="Votre nouveau mot de passe révoquera immédiatement toutes vos sessions antérieures."
    >
      {submitError ? <AlertBanner variant="error" message={submitError} /> : null}

      <form className="formulaire" onSubmit={handleSubmit} noValidate>
        <PasswordField
          id="reset-new-password"
          name="newPassword"
          label="Nouveau mot de passe"
          value={newPassword}
          onChange={(val) => {
            setNewPassword(val)
            if (passwordError) setPasswordError(undefined)
          }}
          autoComplete="new-password"
          hint={`${PASSWORD_MIN_LENGTH} à ${PASSWORD_MAX_LENGTH} caractères`}
          error={passwordError}
          required
          disabled={isLoading}
          maxLength={PASSWORD_MAX_LENGTH}
        />

        <PasswordField
          id="reset-confirm-password"
          name="confirmPassword"
          label="Confirmer le mot de passe"
          value={confirmPassword}
          onChange={(val) => {
            setConfirmPassword(val)
            if (confirmError) setConfirmError(undefined)
          }}
          autoComplete="new-password"
          error={confirmError}
          required
          disabled={isLoading}
          maxLength={PASSWORD_MAX_LENGTH}
        />

        <SubmitButton
          label="Valider le nouveau mot de passe"
          loadingLabel="Mise à jour en cours…"
          isLoading={isLoading}
        />
      </form>
    </AuthLayout>
  )
}
