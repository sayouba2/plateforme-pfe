import { useEffect, useId, useState, type FormEvent } from 'react'
import { homePathFor } from '../auth/routeGuard.ts'
import { Icon } from '../components/ui/Icon.tsx'
import { ThemeControl } from '../components/ui/ThemeControl.tsx'
import { MARQUE, TITRE_SITE } from '../config/brand.ts'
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
import './login.css'

interface LoginPageProps {
  readonly onNavigate: (path: string, options?: { readonly replace?: boolean }) => void
}

const INITIAL_VALUES: LoginFormValues = {
  email: '',
  password: '',
}

export function LoginPage({ onNavigate }: LoginPageProps) {
  const idc = useId()
  const { status, user, sessionExpiredNotice, login, clearSessionExpiredNotice } = useAuth()
  const [values, setValues] = useState<LoginFormValues>(INITIAL_VALUES)
  const [showPassword, setShowPassword] = useState(false)
  const [errors, setErrors] = useState<LoginFormErrors>({})
  const [submitError, setSubmitError] = useState<string | null>(null)
  const [isLoading, setIsLoading] = useState(false)

  useEffect(() => {
    document.title = `Connexion · ${MARQUE}`
    return () => {
      document.title = TITRE_SITE
    }
  }, [])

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
    <main className="login-page">
      <div className="login-surface">
        <header className="login-brand">
          <a
            className="login-wordmark"
            href="/"
            aria-label={MARQUE}
            onClick={(event) => {
              event.preventDefault()
              onNavigate('/connexion')
            }}
          >
            <span className="login-wordmark-light">Jô</span>
            <strong className="login-wordmark-bold">bizz</strong>
          </a>
          <ThemeControl />
        </header>

        <div className="login-scene">
          <section className="login-auth" aria-labelledby={`${idc}-titre`}>
            <header className="login-heading">
              <h1 id={`${idc}-titre`}>Connexion</h1>
              <p>Accédez à votre espace de travail.</p>
            </header>

            <form aria-labelledby={`${idc}-titre`} onSubmit={handleSubmit} noValidate>
              <div role="alert" aria-atomic="true">
                {submitError ? <p className="login-error">{submitError}</p> : null}
              </div>

              {sessionExpiredNotice && !submitError ? (
                <p className="login-info" role="status">
                  Votre session a expiré. Veuillez vous reconnecter pour continuer.
                </p>
              ) : null}

              <fieldset className="login-fields" disabled={isLoading}>
                <legend className="sr-only">Identifiants de connexion</legend>

                <div className="login-field">
                  <label htmlFor="login-email">Adresse e-mail</label>
                  <div className={`login-input${errors.email ? ' login-input--erreur' : ''}`}>
                    <input
                      id="login-email"
                      name="email"
                      type="email"
                      placeholder="vous@exemple.com"
                      value={values.email}
                      onChange={(event) => updateField('email', event.target.value)}
                      autoComplete="username"
                      autoCapitalize="none"
                      spellCheck={false}
                      enterKeyHint="next"
                      maxLength={LOGIN_EMAIL_MAX_LENGTH}
                      aria-invalid={errors.email ? true : undefined}
                      aria-describedby={errors.email ? 'login-email-error' : undefined}
                      required
                    />
                  </div>
                  {errors.email ? (
                    <p id="login-email-error" className="login-field-error">
                      {errors.email}
                    </p>
                  ) : null}
                </div>

                <div className="login-field">
                  <label htmlFor="login-password">Mot de passe</label>
                  <div className={`login-input login-input-password${errors.password ? ' login-input--erreur' : ''}`}>
                    <input
                      id="login-password"
                      name="password"
                      type={showPassword ? 'text' : 'password'}
                      placeholder="Votre mot de passe"
                      value={values.password}
                      onChange={(event) => updateField('password', event.target.value)}
                      autoComplete="current-password"
                      enterKeyHint="done"
                      maxLength={PASSWORD_MAX_LENGTH}
                      aria-invalid={errors.password ? true : undefined}
                      aria-describedby={errors.password ? 'login-password-error' : undefined}
                      required
                    />
                    <button
                      type="button"
                      className="login-password-toggle"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-pressed={showPassword}
                      aria-label={showPassword ? 'Masquer le mot de passe' : 'Afficher le mot de passe'}
                      aria-controls="login-password"
                      disabled={isLoading}
                    >
                      <Icon name={showPassword ? 'eyeOff' : 'eye'} size={19} />
                    </button>
                  </div>
                  {errors.password ? (
                    <p id="login-password-error" className="login-field-error">
                      {errors.password}
                    </p>
                  ) : null}
                </div>

                <button
                  type="submit"
                  className="login-submit"
                  disabled={isLoading}
                  aria-busy={isLoading || undefined}
                >
                  {isLoading ? 'Connexion en cours…' : 'Se connecter'}
                </button>
              </fieldset>
            </form>

            <p className="login-assistance">
              Un problème d’accès ? Contactez votre administrateur.
            </p>
            <p className="login-links">
              <a
                href="/mot-de-passe-oublie"
                onClick={(event) => {
                  event.preventDefault()
                  onNavigate('/mot-de-passe-oublie')
                }}
              >
                Mot de passe oublié ?
              </a>
              <span aria-hidden="true">·</span>
              <a
                href="/inscription-entreprise"
                onClick={(event) => {
                  event.preventDefault()
                  onNavigate('/inscription-entreprise')
                }}
              >
                Inscrire une entreprise
              </a>
            </p>
          </section>
        </div>
      </div>
    </main>
  )
}
