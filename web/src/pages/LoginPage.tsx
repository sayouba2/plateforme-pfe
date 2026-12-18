import { useEffect, useState, type FormEvent } from 'react'
import { homePathFor } from '../auth/routeGuard.ts'
import { AuthLayout } from '../components/layout/AuthLayout.tsx'
import { AlertBanner } from '../components/ui/AlertBanner.tsx'
import { FormField } from '../components/ui/FormField.tsx'
import { PasswordField } from '../components/ui/PasswordField.tsx'
import { SubmitButton } from '../components/ui/SubmitButton.tsx'
import { useAuth } from '../context/useAuth.ts'
import { ApiClientError } from '../types/auth.ts'
import {
  hasFormErrors,
  LOGIN_EMAIL_MAX_LENGTH,
  PASSWORD_MAX_LENGTH,
  validateLoginForm,
  type LoginFormErrors,
  type LoginFormValues,
} from '../validation/authValidation.ts'

interface LoginPageProps {
  readonly onNavigate: (path: string, options?: { readonly replace?: boolean }) => void
}

const INITIAL_VALUES: LoginFormValues = {
  email: '',
  password: '',
}

export function LoginPage({ onNavigate }: LoginPageProps) {
  const { status, user, sessionExpiredNotice, login, clearSessionExpiredNotice } = useAuth()
  const [values, setValues] = useState<LoginFormValues>(INITIAL_VALUES)
  const [errors, setErrors] = useState<LoginFormErrors>({})
  const [submitError, setSubmitError] = useState<string | null>(null)
  const [isLoading, setIsLoading] = useState(false)

  useEffect(() => {
    if (status === 'authenticated' && user) {
      onNavigate(homePathFor(user.role), { replace: true })
    }
  }, [status, user, onNavigate])

  function updateField<K extends keyof LoginFormValues>(field: K, value: LoginFormValues[K]) {
    setValues((prev) => ({ ...prev, [field]: value }))
    setErrors((prev) => {
      if (!prev[field]) {
        return prev
      }
      const next = { ...prev }
      delete next[field]
      return next
    })
    if (submitError) {
      setSubmitError(null)
    }
    if (sessionExpiredNotice) {
      clearSessionExpiredNotice()
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (isLoading) {
      return
    }

    setSubmitError(null)
    clearSessionExpiredNotice()

    const validationErrors = validateLoginForm(values)
    if (hasFormErrors(validationErrors)) {
      setErrors(validationErrors)
      return
    }

    setErrors({})
    setIsLoading(true)

    try {
      const authenticated = await login(values.email, values.password)
      onNavigate(homePathFor(authenticated.role), { replace: true })
    } catch (error) {
      if (error instanceof ApiClientError) {
        setSubmitError(error.message)
      } else {
        setSubmitError('La connexion a échoué. Vérifiez les informations saisies.')
      }
    } finally {
      setIsLoading(false)
    }
  }

  return (
    <AuthLayout titre="Connexion" sousTitre="Utilisez l’adresse e-mail associée à votre compte." presentation="connexion">
      {sessionExpiredNotice && !submitError ? (
        <AlertBanner
          variant="info"
          message="Votre session a expiré. Veuillez vous reconnecter pour continuer."
        />
      ) : null}

      {submitError ? <AlertBanner variant="error" message={submitError} /> : null}

      <form className="formulaire" onSubmit={handleSubmit} noValidate>
        <FormField
          id="login-email"
          name="email"
          type="email"
          label="Adresse e-mail"
          value={values.email}
          onChange={(val) => updateField('email', val)}
          autoComplete="username"
          placeholder="etudiant.test@uca.ac.ma"
          error={errors.email}
          required
          disabled={isLoading}
          maxLength={LOGIN_EMAIL_MAX_LENGTH}
        />

        <PasswordField
          id="login-password"
          name="password"
          label="Mot de passe"
          value={values.password}
          onChange={(val) => updateField('password', val)}
          autoComplete="current-password"
          error={errors.password}
          required
          disabled={isLoading}
          maxLength={PASSWORD_MAX_LENGTH}
        />

        <SubmitButton
          label="Se connecter"
          loadingLabel="Connexion en cours…"
          isLoading={isLoading}
        />
      </form>

      <p className="auth-pied-carte">
        <a
          className="lien-texte"
          href="/mot-de-passe-oublie"
          onClick={(event) => {
            event.preventDefault()
            onNavigate('/mot-de-passe-oublie')
          }}
        >
          Mot de passe oublié ?
        </a>
      </p>

      <p className="auth-pied-carte">
        Pas encore de compte ?{' '}
        <a
          className="lien-texte"
          href="/inscription"
          onClick={(event) => {
            event.preventDefault()
            onNavigate('/inscription')
          }}
        >
          Étudiant
        </a>
        {' · '}
        <a
          className="lien-texte"
          href="/inscription-entreprise"
          onClick={(event) => {
            event.preventDefault()
            onNavigate('/inscription-entreprise')
          }}
        >
          Entreprise
        </a>
      </p>
    </AuthLayout>
  )
}
