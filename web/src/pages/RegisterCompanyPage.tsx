import { useEffect, useState, type FormEvent } from 'react'
import { AuthLayout } from '../components/layout/AuthLayout.tsx'
import { AlertBanner } from '../components/ui/AlertBanner.tsx'
import { FormField } from '../components/ui/FormField.tsx'
import { PasswordField } from '../components/ui/PasswordField.tsx'
import { SubmitButton } from '../components/ui/SubmitButton.tsx'
import { authService, type AuthService } from '../services/authService.ts'
import {
  ApiClientError,
  COMPANY_LEGAL_FORM_OPTIONS,
  type CompanyLegalForm,
} from '../types/auth.ts'
import {
  COMPANY_ADDRESS_MAX_LENGTH,
  COMPANY_CITY_MAX_LENGTH,
  COMPANY_ICE_LENGTH,
  COMPANY_IF_MAX_LENGTH,
  COMPANY_RC_MAX_LENGTH,
  hasFormErrors,
  isValidIceChecksum,
  isValidIceFormat,
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  REGISTRATION_TEXT_MAX_LENGTH,
  validateCompanyRegistration,
  type CompanyRegistrationFormErrors,
  type CompanyRegistrationFormValues,
} from '../validation/authValidation.ts'

interface RegisterCompanyPageProps {
  readonly onNavigate: (path: string) => void
  readonly service?: AuthService
}

const INITIAL_VALUES: CompanyRegistrationFormValues = {
  lastName: '',
  firstName: '',
  email: '',
  companyName: '',
  companySector: '',
  companyCity: '',
  companyLegalForm: '',
  companyIce: '',
  companyIf: '',
  companyRc: '',
  companyAddress: '',
  password: '',
  confirmPassword: '',
  acceptTerms: false,
}

export function RegisterCompanyPage({
  onNavigate,
  service = authService,
}: RegisterCompanyPageProps) {
  const [values, setValues] = useState<CompanyRegistrationFormValues>(INITIAL_VALUES)
  const [errors, setErrors] = useState<CompanyRegistrationFormErrors>({})
  const [submitError, setSubmitError] = useState<string | null>(null)
  const [successMessage, setSuccessMessage] = useState<string | null>(null)
  const [isLoading, setIsLoading] = useState(false)

  useEffect(() => {
    document.title = 'Inscription entreprise · Plateforme PFE'
    return () => {
      document.title = 'Plateforme PFE · Stages et projets de fin d’études'
    }
  }, [])

  function updateField<K extends keyof CompanyRegistrationFormValues>(
    field: K,
    value: CompanyRegistrationFormValues[K],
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

  function mapServerFieldErrors(error: ApiClientError): CompanyRegistrationFormErrors {
    const mapped: CompanyRegistrationFormErrors = {}
    if (error.fieldErrors.last_name?.[0]) {
      mapped.lastName = error.fieldErrors.last_name[0]
    }
    if (error.fieldErrors.first_name?.[0]) {
      mapped.firstName = error.fieldErrors.first_name[0]
    }
    if (error.fieldErrors.email?.[0]) {
      mapped.email = error.fieldErrors.email[0]
    }
    if (error.fieldErrors.company_name?.[0]) {
      mapped.companyName = error.fieldErrors.company_name[0]
    }
    if (error.fieldErrors.company_sector?.[0]) {
      mapped.companySector = error.fieldErrors.company_sector[0]
    }
    if (error.fieldErrors.company_city?.[0]) {
      mapped.companyCity = error.fieldErrors.company_city[0]
    }
    if (error.fieldErrors.company_legal_form?.[0]) {
      mapped.companyLegalForm = error.fieldErrors.company_legal_form[0]
    }
    if (error.fieldErrors.company_ice?.[0]) {
      mapped.companyIce = error.fieldErrors.company_ice[0]
    }
    if (error.fieldErrors.company_if?.[0]) {
      mapped.companyIf = error.fieldErrors.company_if[0]
    }
    if (error.fieldErrors.company_rc?.[0]) {
      mapped.companyRc = error.fieldErrors.company_rc[0]
    }
    if (error.fieldErrors.company_address?.[0]) {
      mapped.companyAddress = error.fieldErrors.company_address[0]
    }
    if (error.fieldErrors.password?.[0]) {
      mapped.password = error.fieldErrors.password[0]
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

    const validationErrors = validateCompanyRegistration(values)
    if (hasFormErrors(validationErrors)) {
      setErrors(validationErrors)
      return
    }

    setErrors({})
    setIsLoading(true)

    try {
      const response = await service.registerCompany({
        first_name: values.firstName,
        last_name: values.lastName,
        email: values.email,
        password: values.password,
        company_name: values.companyName,
        company_sector: values.companySector,
        company_city: values.companyCity,
        company_legal_form: values.companyLegalForm as CompanyLegalForm,
        company_ice: values.companyIce,
        company_if: values.companyIf,
        company_rc: values.companyRc,
        company_address: values.companyAddress,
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
        setSubmitError('L’inscription entreprise a échoué. Réessayez dans un instant.')
      }
    } finally {
      setIsLoading(false)
    }
  }

  if (successMessage) {
    return (
      <AuthLayout
        titre="Vérifiez votre boîte de réception"
        sousTitre="Après confirmation de votre adresse e-mail, un administrateur devra valider votre entreprise avant votre première connexion."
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

  const trimmedIce = values.companyIce.trim()
  const iceHas15Digits = isValidIceFormat(trimmedIce)
  const iceChecksumOk = iceHas15Digits ? isValidIceChecksum(trimmedIce) : null
  const iceHint =
    iceChecksumOk === true
      ? 'Clé de contrôle ICE (modulo 97) valide.'
      : iceChecksumOk === false
        ? 'Attention : la clé modulo 97 de cet ICE ne correspond pas — vérifiez votre numéro.'
        : '15 chiffres (Identifiant Commun de l’Entreprise).'
  const iceHintTone: 'default' | 'success' | 'warning' =
    iceChecksumOk === true ? 'success' : iceChecksumOk === false ? 'warning' : 'default'

  return (
    <AuthLayout
      titre="Inscription entreprise"
      presentation="entreprise"
      sousTitre="Déposez la demande de compte responsable entreprise. Une confirmation d’e-mail puis une validation administrative sont requises."
    >
      {submitError ? <AlertBanner variant="error" message={submitError} /> : null}

      <form className="formulaire" onSubmit={handleSubmit} noValidate>
        <fieldset className="formulaire-groupe">
          <legend className="formulaire-legende">Informations du responsable</legend>

          <div className="champs-doubles">
            <FormField
              id="company-register-last-name"
              name="lastName"
              label="Nom"
              value={values.lastName}
              onChange={(val) => updateField('lastName', val)}
              autoComplete="family-name"
              placeholder="Bennani"
              error={errors.lastName}
              required
              disabled={isLoading}
              maxLength={REGISTRATION_TEXT_MAX_LENGTH}
            />
            <FormField
              id="company-register-first-name"
              name="firstName"
              label="Prénom"
              value={values.firstName}
              onChange={(val) => updateField('firstName', val)}
              autoComplete="given-name"
              placeholder="Karim"
              error={errors.firstName}
              required
              disabled={isLoading}
              maxLength={REGISTRATION_TEXT_MAX_LENGTH}
            />
          </div>

          <FormField
            id="company-register-email"
            name="email"
            type="email"
            label="Adresse e-mail professionnelle"
            value={values.email}
            onChange={(val) => updateField('email', val)}
            autoComplete="email"
            placeholder="rh@entreprise.ma"
            error={errors.email}
            required
            disabled={isLoading}
            maxLength={REGISTRATION_TEXT_MAX_LENGTH}
          />
        </fieldset>

        <fieldset className="formulaire-groupe">
          <legend className="formulaire-legende">Informations de l’entreprise</legend>

          <FormField
            id="company-register-name"
            name="companyName"
            label="Nom de l’entreprise"
            value={values.companyName}
            onChange={(val) => updateField('companyName', val)}
            autoComplete="organization"
            placeholder="Atlas Tech"
            error={errors.companyName}
            required
            disabled={isLoading}
            maxLength={REGISTRATION_TEXT_MAX_LENGTH}
          />

          <div className="champs-doubles">
            <FormField
              id="company-register-sector"
              name="companySector"
              label="Secteur d’activité"
              value={values.companySector}
              onChange={(val) => updateField('companySector', val)}
              placeholder="Informatique, Industrie…"
              error={errors.companySector}
              disabled={isLoading}
              maxLength={REGISTRATION_TEXT_MAX_LENGTH}
            />
            <FormField
              id="company-register-city"
              name="companyCity"
              label="Ville"
              value={values.companyCity}
              onChange={(val) => updateField('companyCity', val)}
              autoComplete="address-level2"
              placeholder="Marrakech"
              error={errors.companyCity}
              disabled={isLoading}
              maxLength={COMPANY_CITY_MAX_LENGTH}
            />
          </div>
        </fieldset>

        <fieldset className="formulaire-groupe">
          <legend className="formulaire-legende">Informations juridiques</legend>

          <div className="champ">
            <label className="champ-label" htmlFor="company-register-legal-form">
              Forme juridique
              <span className="champ-requis" aria-hidden="true">
                {' '}
                *
              </span>
            </label>
            <select
              id="company-register-legal-form"
              name="companyLegalForm"
              value={values.companyLegalForm}
              onChange={(event) =>
                updateField('companyLegalForm', event.target.value as '' | CompanyLegalForm)
              }
              required
              disabled={isLoading}
              aria-invalid={errors.companyLegalForm ? true : undefined}
              aria-describedby={
                errors.companyLegalForm ? 'company-register-legal-form-error' : undefined
              }
              className={`champ-input${errors.companyLegalForm ? ' champ-input--erreur' : ''}`}
            >
              <option value="">Sélectionnez une forme juridique</option>
              {COMPANY_LEGAL_FORM_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
            {errors.companyLegalForm ? (
              <p id="company-register-legal-form-error" className="champ-erreur">
                {errors.companyLegalForm}
              </p>
            ) : null}
          </div>

          <FormField
            id="company-register-ice"
            name="companyIce"
            label="ICE"
            inputMode="numeric"
            value={values.companyIce}
            onChange={(val) => updateField('companyIce', val)}
            placeholder="001234567000062"
            hint={iceHint}
            hintTone={iceHintTone}
            error={errors.companyIce}
            required
            disabled={isLoading}
            maxLength={COMPANY_ICE_LENGTH}
          />

          <div className="champs-doubles">
            <FormField
              id="company-register-if"
              name="companyIf"
              label="Identifiant fiscal (IF / IFU)"
              inputMode="numeric"
              value={values.companyIf}
              onChange={(val) => updateField('companyIf', val)}
              placeholder="12345678"
              hint="7 à 10 chiffres"
              error={errors.companyIf}
              required
              disabled={isLoading}
              maxLength={COMPANY_IF_MAX_LENGTH}
            />
            <FormField
              id="company-register-rc"
              name="companyRc"
              label="Registre de commerce (RC / RCE)"
              value={values.companyRc}
              onChange={(val) => updateField('companyRc', val)}
              placeholder="RC 45678 - Marrakech"
              hint="Numéro et tribunal / ville"
              error={errors.companyRc}
              required
              disabled={isLoading}
              maxLength={COMPANY_RC_MAX_LENGTH}
            />
          </div>

          <FormField
            id="company-register-address"
            name="companyAddress"
            label="Adresse du siège social"
            value={values.companyAddress}
            onChange={(val) => updateField('companyAddress', val)}
            autoComplete="street-address"
            placeholder="12 Bd Mohammed VI, Marrakech"
            error={errors.companyAddress}
            required
            disabled={isLoading}
            maxLength={COMPANY_ADDRESS_MAX_LENGTH}
          />
        </fieldset>

        <PasswordField
          id="company-register-password"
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
          id="company-register-confirm-password"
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
          <label className="case-a-cocher" htmlFor="company-register-terms">
            <input
              id="company-register-terms"
              name="acceptTerms"
              type="checkbox"
              checked={values.acceptTerms}
              onChange={(event) => updateField('acceptTerms', event.target.checked)}
              disabled={isLoading}
              aria-invalid={errors.acceptTerms ? true : undefined}
              aria-describedby={errors.acceptTerms ? 'company-register-terms-error' : undefined}
            />
            <span>J’accepte les conditions d’utilisation de la plateforme.</span>
          </label>
          {errors.acceptTerms ? (
            <p id="company-register-terms-error" className="champ-erreur">
              {errors.acceptTerms}
            </p>
          ) : null}
        </div>

        <SubmitButton
          label="Déposer mon inscription entreprise"
          loadingLabel="Inscription en cours…"
          isLoading={isLoading}
        />
      </form>

      <p className="auth-pied-carte">
        Vous êtes étudiant ?{' '}
        <a
          className="lien-texte"
          href="/inscription"
          onClick={(event) => {
            event.preventDefault()
            onNavigate('/inscription')
          }}
        >
          Inscription étudiante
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
