import { useEffect, useState, type FormEvent } from 'react'
import { AuthLayout } from '../components/layout/AuthLayout.tsx'
import { AlertBanner } from '../components/ui/AlertBanner.tsx'
import { FormField } from '../components/ui/FormField.tsx'
import { PasswordField } from '../components/ui/PasswordField.tsx'
import { SubmitButton } from '../components/ui/SubmitButton.tsx'
import { useAuth } from '../context/useAuth.ts'
import { ApiClientError } from '../types/auth.ts'
import {
  hasFormErrors,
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
    if (status === 'authenticated' && user?.role === 'STUDENT') {
      onNavigate('/espace-etudiant', { replace: true })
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
      await login(values.email, values.password)
      onNavigate('/espace-etudiant', { replace: true })
    } catch (error) {
      if (error instanceof ApiClientError) {
        setSubmitError(error.message)
      } else {
        setSubmitError('Une erreur inattendue est survenue. Veuillez réessayer.')
      }
    } finally {
      setIsLoading(false)
    }
  }

  return (
    <AuthLayout
      surtitre="Connexion étudiant · FST Marrakech"
      titre="Accédez à votre espace."
      description="Connectez-vous avec votre adresse e-mail et votre mot de passe pour vérifier votre session sécurisée."
      onNavigate={onNavigate}
      headerAction={{ label: 'Pas encore inscrit ? Créer un compte', path: '/register' }}
    >
      <div className="carte-entete">
        <h2>Connexion</h2>
        <p>Saisissez vos identifiants pour ouvrir votre session étudiant.</p>
      </div>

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
          maxLength={254}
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
          maxLength={128}
        />

        <SubmitButton
          label="Se connecter"
          loadingLabel="Connexion en cours…"
          isLoading={isLoading}
        />
      </form>

      <p className="auth-pied-carte">
        Vous n’avez pas encore de compte ?{' '}
        <a
          className="lien-texte"
          href="/register"
          onClick={(event) => {
            event.preventDefault()
            onNavigate('/register')
          }}
        >
          Créer un compte étudiant
        </a>
      </p>
    </AuthLayout>
  )
}
