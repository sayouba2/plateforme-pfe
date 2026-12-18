import { useState, type FormEvent } from 'react'
import { AuthLayout } from '../components/layout/AuthLayout.tsx'
import { AlertBanner } from '../components/ui/AlertBanner.tsx'
import { FormField } from '../components/ui/FormField.tsx'
import { PasswordField } from '../components/ui/PasswordField.tsx'
import { SubmitButton } from '../components/ui/SubmitButton.tsx'
import { authService, type AuthService } from '../services/authService.ts'
import { ApiClientError } from '../types/auth.ts'
import {
  hasFormErrors,
  INSTITUTIONAL_EMAIL_DOMAIN,
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  REGISTRATION_TEXT_MAX_LENGTH,
  validateStudentRegistration,
  type StudentRegistrationFormErrors,
  type StudentRegistrationFormValues,
} from '../validation/authValidation.ts'

interface RegisterStudentPageProps {
  readonly onNavigate: (path: string) => void
  readonly service?: AuthService
}

const INITIAL_VALUES: StudentRegistrationFormValues = {
  lastName: '',
  firstName: '',
  email: '',
  password: '',
  confirmPassword: '',
  acceptTerms: false,
}

export function RegisterStudentPage({
  onNavigate,
  service = authService,
}: RegisterStudentPageProps) {
  const [values, setValues] = useState<StudentRegistrationFormValues>(INITIAL_VALUES)
  const [errors, setErrors] = useState<StudentRegistrationFormErrors>({})
  const [submitError, setSubmitError] = useState<string | null>(null)
  const [successMessage, setSuccessMessage] = useState<string | null>(null)
  const [isLoading, setIsLoading] = useState(false)

  function updateField<K extends keyof StudentRegistrationFormValues>(
    field: K,
    value: StudentRegistrationFormValues[K],
  ) {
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
  }

  function mapServerFieldErrors(error: ApiClientError): StudentRegistrationFormErrors {
    const mapped: StudentRegistrationFormErrors = {}
    const firstLastNameErr = error.fieldErrors.last_name?.[0]
    if (firstLastNameErr) {
      mapped.lastName = firstLastNameErr
    }
    const firstFirstNameErr = error.fieldErrors.first_name?.[0]
    if (firstFirstNameErr) {
      mapped.firstName = firstFirstNameErr
    }
    const firstEmailErr = error.fieldErrors.email?.[0]
    if (firstEmailErr) {
      mapped.email = firstEmailErr
    }
    const firstPasswordErr = error.fieldErrors.password?.[0]
    if (firstPasswordErr) {
      mapped.password = firstPasswordErr
    }
    return mapped
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (isLoading) {
      return
    }

    setSubmitError(null)
    setSuccessMessage(null)

    const validationErrors = validateStudentRegistration(values)
    if (hasFormErrors(validationErrors)) {
      setErrors(validationErrors)
      return
    }

    setErrors({})
    setIsLoading(true)

    try {
      const response = await service.registerStudent({
        first_name: values.firstName,
        last_name: values.lastName,
        email: values.email,
        password: values.password,
      })
      setSuccessMessage(response.detail)
      setValues(INITIAL_VALUES)
    } catch (error) {
      if (error instanceof ApiClientError) {
        const serverFieldErrors = mapServerFieldErrors(error)
        if (hasFormErrors(serverFieldErrors)) {
          setErrors(serverFieldErrors)
        }
        setSubmitError(error.message)
      } else {
        setSubmitError('L’inscription a échoué. Réessayez dans un instant.')
      }
    } finally {
      setIsLoading(false)
    }
  }

  if (successMessage) {
    return (
      <AuthLayout
        titre="Vérifiez votre boîte de réception"
        sousTitre="Si une confirmation est nécessaire pour cette adresse, vous recevrez un e-mail avec les instructions."
      >
        <AlertBanner variant="success" message={successMessage} />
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
    <AuthLayout titre="Inscription étudiant" sousTitre="Créez votre compte avec votre adresse institutionnelle." presentation="etudiant">
      {submitError ? <AlertBanner variant="error" message={submitError} /> : null}

      <form className="formulaire" onSubmit={handleSubmit} noValidate>
        <div className="champs-doubles">
          <FormField
            id="register-last-name"
            name="lastName"
            label="Nom"
            value={values.lastName}
            onChange={(val) => updateField('lastName', val)}
            autoComplete="family-name"
            placeholder="El Amrani"
            error={errors.lastName}
            required
            disabled={isLoading}
            maxLength={REGISTRATION_TEXT_MAX_LENGTH}
          />
          <FormField
            id="register-first-name"
            name="firstName"
            label="Prénom"
            value={values.firstName}
            onChange={(val) => updateField('firstName', val)}
            autoComplete="given-name"
            placeholder="Salma"
            error={errors.firstName}
            required
            disabled={isLoading}
            maxLength={REGISTRATION_TEXT_MAX_LENGTH}
          />
        </div>

        <FormField
          id="register-email"
          name="email"
          type="email"
          label="Adresse e-mail institutionnelle"
          value={values.email}
          onChange={(val) => updateField('email', val)}
          autoComplete="email"
          placeholder={`prenom.nom${INSTITUTIONAL_EMAIL_DOMAIN}`}
          error={errors.email}
          required
          disabled={isLoading}
          maxLength={REGISTRATION_TEXT_MAX_LENGTH}
        />

        <PasswordField
          id="register-password"
          name="password"
          label="Mot de passe"
          value={values.password}
          onChange={(val) => updateField('password', val)}
          autoComplete="new-password"
          hint={`${PASSWORD_MIN_LENGTH} à ${PASSWORD_MAX_LENGTH} caractères`}
          error={errors.password}
          required
          disabled={isLoading}
          maxLength={PASSWORD_MAX_LENGTH}
        />

        <PasswordField
          id="register-confirm-password"
          name="confirmPassword"
          label="Confirmer le mot de passe"
          value={values.confirmPassword}
          onChange={(val) => updateField('confirmPassword', val)}
          autoComplete="new-password"
          error={errors.confirmPassword}
          required
          disabled={isLoading}
          maxLength={PASSWORD_MAX_LENGTH}
        />

        <div className="champ">
          <label className="case-a-cocher" htmlFor="register-terms">
            <input
              id="register-terms"
              name="acceptTerms"
              type="checkbox"
              checked={values.acceptTerms}
              onChange={(event) => updateField('acceptTerms', event.target.checked)}
              disabled={isLoading}
              aria-invalid={errors.acceptTerms ? true : undefined}
              aria-describedby={errors.acceptTerms ? 'register-terms-error' : undefined}
            />
            <span>J’accepte les conditions d’utilisation de la plateforme.</span>
          </label>
          {errors.acceptTerms ? (
            <p id="register-terms-error" className="champ-erreur">
              {errors.acceptTerms}
            </p>
          ) : null}
        </div>

        <SubmitButton
          label="S’inscrire"
          loadingLabel="Inscription en cours…"
          isLoading={isLoading}
        />
      </form>

      <p className="auth-pied-carte">
        Vous représentez une entreprise ?{' '}
        <a
          className="lien-texte"
          href="/inscription-entreprise"
          onClick={(event) => {
            event.preventDefault()
            onNavigate('/inscription-entreprise')
          }}
        >
          Inscrire une entreprise
        </a>
        {' · '}
        <a
          className="lien-texte"
          href="/connexion"
          onClick={(event) => {
            event.preventDefault()
            onNavigate('/connexion')
          }}
        >
          Se connecter
        </a>
      </p>
    </AuthLayout>
  )
}
