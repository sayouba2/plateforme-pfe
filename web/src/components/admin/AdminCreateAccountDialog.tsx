import { useEffect, useRef, useState, type FormEvent } from 'react'
import { AlertBanner } from '../ui/AlertBanner.tsx'
import { WorkspaceDialogHeading } from './WorkspaceBlocks.tsx'
import type { AdminService } from '../../services/adminService.ts'
import type { AdminUserAccount } from '../../types/admin.ts'
import {
  ApiClientError,
  COMPANY_LEGAL_FORM_OPTIONS,
  type CompanyLegalForm,
} from '../../types/auth.ts'
import {
  COMPANY_ADDRESS_MAX_LENGTH,
  COMPANY_ADDRESS_MIN_LENGTH,
  COMPANY_CITY_MAX_LENGTH,
  COMPANY_ICE_LENGTH,
  COMPANY_IF_MAX_LENGTH,
  COMPANY_IF_MIN_LENGTH,
  COMPANY_NAME_MIN_LENGTH,
  COMPANY_RC_MAX_LENGTH,
  COMPANY_RC_MIN_LENGTH,
  REGISTRATION_TEXT_MAX_LENGTH,
  isValidCompanyLegalForm,
  isValidEmailSyntax,
  isValidIceChecksum,
  isValidIceFormat,
  isValidIfFormat,
  isValidRcFormat,
} from '../../validation/authValidation.ts'

export type ProvisionableRole = 'encadrant_academique' | 'etudiant' | 'responsable_entreprise'

interface AdminCreateAccountDialogProps {
  readonly open: boolean
  readonly service: AdminService
  readonly onClose: () => void
  readonly onCreated: (account: AdminUserAccount, role: ProvisionableRole) => void
  readonly onSessionExpired: () => void
  readonly onMfaRequired: () => void
}

interface CreateFormValues {
  readonly first_name: string
  readonly last_name: string
  readonly email: string
  readonly company_name: string
  readonly company_sector: string
  readonly company_city: string
  readonly company_legal_form: '' | CompanyLegalForm
  readonly company_ice: string
  readonly company_if: string
  readonly company_rc: string
  readonly company_address: string
}

type CreateFormField = keyof CreateFormValues
type CreateFormErrors = Partial<Record<CreateFormField, string | undefined>>

const INITIAL_VALUES: CreateFormValues = {
  first_name: '',
  last_name: '',
  email: '',
  company_name: '',
  company_sector: '',
  company_city: '',
  company_legal_form: '',
  company_ice: '',
  company_if: '',
  company_rc: '',
  company_address: '',
}

const INSTITUTIONAL_EMAIL_PATTERN = /^[^@\s]+@uca\.ac\.ma$/i

const ROLE_CHOICES: ReadonlyArray<{
  readonly value: ProvisionableRole
  readonly label: string
  readonly submitLabel: string
}> = [
  {
    value: 'encadrant_academique',
    label: 'Encadrant académique',
    submitLabel: 'Créer l’encadrant',
  },
  {
    value: 'etudiant',
    label: 'Étudiant',
    submitLabel: 'Créer l’étudiant',
  },
  {
    value: 'responsable_entreprise',
    label: 'Entreprise',
    submitLabel: 'Créer l’entreprise',
  },
]

const FIELD_ORDER: readonly CreateFormField[] = [
  'first_name',
  'last_name',
  'email',
  'company_name',
  'company_sector',
  'company_city',
  'company_legal_form',
  'company_ice',
  'company_if',
  'company_rc',
  'company_address',
]

function validateCreateAccountForm(
  role: ProvisionableRole,
  values: CreateFormValues,
): CreateFormErrors {
  const errors: CreateFormErrors = {}
  const firstName = values.first_name.trim()
  const lastName = values.last_name.trim()
  const email = values.email.trim().toLowerCase()

  if (!firstName) {
    errors.first_name = 'Le prénom est obligatoire.'
  } else if (firstName.length > REGISTRATION_TEXT_MAX_LENGTH) {
    errors.first_name = `Le prénom ne doit pas dépasser ${REGISTRATION_TEXT_MAX_LENGTH} caractères.`
  }

  if (!lastName) {
    errors.last_name = 'Le nom est obligatoire.'
  } else if (lastName.length > REGISTRATION_TEXT_MAX_LENGTH) {
    errors.last_name = `Le nom ne doit pas dépasser ${REGISTRATION_TEXT_MAX_LENGTH} caractères.`
  }

  if (!email) {
    errors.email =
      role === 'responsable_entreprise'
        ? 'L’adresse e-mail professionnelle est obligatoire.'
        : 'L’adresse e-mail institutionnelle est obligatoire.'
  } else if (role === 'responsable_entreprise') {
    if (!isValidEmailSyntax(email)) {
      errors.email = 'Veuillez saisir une adresse e-mail professionnelle valide.'
    } else if (email.length > REGISTRATION_TEXT_MAX_LENGTH) {
      errors.email = `L’adresse e-mail ne doit pas dépasser ${REGISTRATION_TEXT_MAX_LENGTH} caractères.`
    }
  } else if (!INSTITUTIONAL_EMAIL_PATTERN.test(email)) {
    errors.email = 'Utilisez une adresse institutionnelle (@uca.ac.ma).'
  }

  if (role !== 'responsable_entreprise') {
    return errors
  }

  const companyName = values.company_name.trim()
  if (!companyName) {
    errors.company_name = 'Le nom de l’entreprise est obligatoire.'
  } else if (companyName.length < COMPANY_NAME_MIN_LENGTH) {
    errors.company_name = `Le nom de l’entreprise doit contenir au moins ${COMPANY_NAME_MIN_LENGTH} caractères.`
  }

  if (!isValidCompanyLegalForm(values.company_legal_form)) {
    errors.company_legal_form = 'La forme juridique est obligatoire.'
  }

  const ice = values.company_ice.trim()
  if (!ice) {
    errors.company_ice = 'L’ICE est obligatoire.'
  } else if (!isValidIceFormat(ice)) {
    errors.company_ice = `L’ICE doit contenir exactement ${COMPANY_ICE_LENGTH} chiffres.`
  } else if (!isValidIceChecksum(ice)) {
    errors.company_ice = 'La clé de contrôle de l’ICE (modulo 97) est invalide.'
  }

  const fiscalId = values.company_if.trim()
  if (!fiscalId) {
    errors.company_if = 'L’identifiant fiscal (IF / IFU) est obligatoire.'
  } else if (!isValidIfFormat(fiscalId)) {
    errors.company_if = `L’identifiant fiscal doit contenir entre ${COMPANY_IF_MIN_LENGTH} et ${COMPANY_IF_MAX_LENGTH} chiffres.`
  }

  const rc = values.company_rc.trim()
  if (!rc) {
    errors.company_rc = 'Le registre de commerce (RC / RCE) est obligatoire.'
  } else if (rc.length < COMPANY_RC_MIN_LENGTH || rc.length > COMPANY_RC_MAX_LENGTH) {
    errors.company_rc = `Le registre de commerce doit contenir entre ${COMPANY_RC_MIN_LENGTH} et ${COMPANY_RC_MAX_LENGTH} caractères.`
  } else if (!isValidRcFormat(rc)) {
    errors.company_rc = 'Le registre de commerce contient des caractères non autorisés.'
  }

  const address = values.company_address.trim()
  if (!address) {
    errors.company_address = 'L’adresse du siège social est obligatoire.'
  } else if (address.length < COMPANY_ADDRESS_MIN_LENGTH) {
    errors.company_address = `L’adresse du siège doit contenir au moins ${COMPANY_ADDRESS_MIN_LENGTH} caractères.`
  }

  return errors
}

function mapServerErrors(error: ApiClientError): CreateFormErrors {
  const mapped: CreateFormErrors = {}
  for (const field of FIELD_ORDER) {
    const first = error.fieldErrors[field]?.[0]
    if (first) {
      mapped[field] = first
    }
  }
  return mapped
}

export function AdminCreateAccountDialog({
  open,
  service,
  onClose,
  onCreated,
  onSessionExpired,
  onMfaRequired,
}: AdminCreateAccountDialogProps) {
  const [role, setRole] = useState<ProvisionableRole>('encadrant_academique')
  const [values, setValues] = useState<CreateFormValues>(INITIAL_VALUES)
  const [fieldErrors, setFieldErrors] = useState<CreateFormErrors>({})
  const [formError, setFormError] = useState<string | null>(null)
  const [isCreating, setIsCreating] = useState(false)

  const dialogRef = useRef<HTMLDialogElement | null>(null)
  const fieldRefs = useRef<Partial<Record<CreateFormField, HTMLInputElement | HTMLSelectElement | null>>>({})

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    if (open && !dialog.open) {
      setRole('encadrant_academique')
      setValues(INITIAL_VALUES)
      setFieldErrors({})
      setFormError(null)
      dialog.showModal()
    } else if (!open && dialog.open) {
      dialog.close()
    }
  }, [open])

  function updateField<K extends CreateFormField>(field: K, value: CreateFormValues[K]) {
    setValues((prev) => ({ ...prev, [field]: value }))
    if (fieldErrors[field]) {
      setFieldErrors((prev) => ({ ...prev, [field]: undefined }))
    }
    if (formError) {
      setFormError(null)
    }
  }

  function handleRoleChange(nextRole: ProvisionableRole) {
    setRole(nextRole)
    setFieldErrors({})
    setFormError(null)
  }

  function focusFirstInvalid(errors: CreateFormErrors) {
    for (const field of FIELD_ORDER) {
      if (errors[field]) {
        fieldRefs.current[field]?.focus()
        return
      }
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (isCreating) return
    setFormError(null)

    const validationErrors = validateCreateAccountForm(role, values)
    if (Object.values(validationErrors).some(Boolean)) {
      setFieldErrors(validationErrors)
      focusFirstInvalid(validationErrors)
      return
    }

    setFieldErrors({})
    setIsCreating(true)
    try {
      const common = {
        first_name: values.first_name.trim(),
        last_name: values.last_name.trim(),
        email: values.email.trim().toLowerCase(),
      }
      let created: AdminUserAccount
      if (role === 'encadrant_academique') {
        created = await service.createSupervisor(common)
      } else if (role === 'etudiant') {
        created = await service.createStudent(common)
      } else {
        created = await service.createCompany({
          ...common,
          company_name: values.company_name.trim(),
          company_sector: values.company_sector.trim(),
          company_city: values.company_city.trim(),
          company_legal_form: values.company_legal_form as CompanyLegalForm,
          company_ice: values.company_ice.trim(),
          company_if: values.company_if.trim(),
          company_rc: values.company_rc.trim(),
          company_address: values.company_address.trim(),
        })
      }
      onCreated(created, role)
    } catch (error) {
      if (error instanceof ApiClientError) {
        if (error.status === 401) {
          onClose()
          onSessionExpired()
          return
        }
        if (error.status === 403 && error.code === 'MFA_REQUIRED') {
          onClose()
          onMfaRequired()
          return
        }
        const mapped = mapServerErrors(error)
        if (Object.values(mapped).some(Boolean)) {
          setFieldErrors(mapped)
          focusFirstInvalid(mapped)
        }
        setFormError(error.message)
      } else {
        setFormError('Impossible de créer le compte utilisateur.')
      }
    } finally {
      setIsCreating(false)
    }
  }

  const isCompany = role === 'responsable_entreprise'
  const currentChoice = ROLE_CHOICES.find((choice) => choice.value === role) ?? ROLE_CHOICES[0]

  return (
    <dialog
      ref={dialogRef}
      className={isCompany ? 'admin-dialog admin-dialog--wide' : 'admin-dialog'}
      aria-labelledby="dialog-create-account-titre"
      onClose={() => {
        if (!isCreating) onClose()
      }}
    >
      <WorkspaceDialogHeading id="dialog-create-account-titre" icon="userPlus">
        Créer un compte
      </WorkspaceDialogHeading>
      <form
        className="admin-dialog-form"
        aria-labelledby="dialog-create-account-titre"
        onSubmit={(event) => void handleSubmit(event)}
        noValidate
      >
        {formError ? <AlertBanner variant="error" message={formError} /> : null}

        <fieldset className="admin-role-fieldset">
          <legend className="champ-label">Type de compte</legend>
          <div className="admin-role-options">
            {ROLE_CHOICES.map((choice) => (
              <label key={choice.value} className="admin-role-option">
                <input
                  type="radio"
                  name="account_type"
                  value={choice.value}
                  checked={role === choice.value}
                  disabled={isCreating}
                  onChange={() => handleRoleChange(choice.value)}
                />
                <span>{choice.label}</span>
              </label>
            ))}
          </div>
        </fieldset>

        <div className="admin-dialog-grid">
          <div className="champ">
            <label className="champ-label" htmlFor="create-acc-first-name">
              Prénom <span aria-hidden="true">*</span>
            </label>
            <input
              ref={(node) => {
                fieldRefs.current.first_name = node
              }}
              id="create-acc-first-name"
              name="first_name"
              type="text"
              className="champ-input"
              autoComplete="given-name"
              maxLength={REGISTRATION_TEXT_MAX_LENGTH}
              required
              autoFocus
              value={values.first_name}
              aria-invalid={Boolean(fieldErrors.first_name)}
              aria-describedby={fieldErrors.first_name ? 'create-acc-first-name-err' : undefined}
              onChange={(event) => updateField('first_name', event.target.value)}
            />
            {fieldErrors.first_name ? (
              <p id="create-acc-first-name-err" className="champ-erreur" role="alert">
                {fieldErrors.first_name}
              </p>
            ) : null}
          </div>

          <div className="champ">
            <label className="champ-label" htmlFor="create-acc-last-name">
              Nom <span aria-hidden="true">*</span>
            </label>
            <input
              ref={(node) => {
                fieldRefs.current.last_name = node
              }}
              id="create-acc-last-name"
              name="last_name"
              type="text"
              className="champ-input"
              autoComplete="family-name"
              maxLength={REGISTRATION_TEXT_MAX_LENGTH}
              required
              value={values.last_name}
              aria-invalid={Boolean(fieldErrors.last_name)}
              aria-describedby={fieldErrors.last_name ? 'create-acc-last-name-err' : undefined}
              onChange={(event) => updateField('last_name', event.target.value)}
            />
            {fieldErrors.last_name ? (
              <p id="create-acc-last-name-err" className="champ-erreur" role="alert">
                {fieldErrors.last_name}
              </p>
            ) : null}
          </div>
        </div>

        <div className="champ">
          <label className="champ-label" htmlFor="create-acc-email">
            {isCompany
              ? 'Adresse e-mail professionnelle du responsable'
              : 'Adresse e-mail institutionnelle'}{' '}
            <span aria-hidden="true">*</span>
          </label>
          <input
            ref={(node) => {
              fieldRefs.current.email = node
            }}
            id="create-acc-email"
            name="email"
            type="email"
            className="champ-input"
            placeholder={isCompany ? 'contact@entreprise.ma' : 'prenom.nom@uca.ac.ma'}
            autoComplete="email"
            autoCorrect="off"
            autoCapitalize="none"
            spellCheck={false}
            maxLength={REGISTRATION_TEXT_MAX_LENGTH}
            required
            value={values.email}
            aria-invalid={Boolean(fieldErrors.email)}
            aria-describedby={
              fieldErrors.email ? 'create-acc-email-err create-acc-email-help' : 'create-acc-email-help'
            }
            onChange={(event) => updateField('email', event.target.value)}
          />
          {fieldErrors.email ? (
            <p id="create-acc-email-err" className="champ-erreur" role="alert">
              {fieldErrors.email}
            </p>
          ) : null}
          <p id="create-acc-email-help" className="champ-aide">
            {isCompany
              ? 'L’entreprise sera immédiatement validée par votre compte administrateur. Aucun mot de passe n’est saisi ici : un lien personnel (24 h, usage unique) sera envoyé au responsable.'
              : 'Domaine @uca.ac.ma requis. Aucun mot de passe n’est saisi ici : un lien personnel (24 h, usage unique) sera envoyé par e-mail pour activer le compte.'}
          </p>
        </div>

        {isCompany ? (
          <>
            <div className="champ">
              <label className="champ-label" htmlFor="create-acc-company-name">
                Nom de l’entreprise <span aria-hidden="true">*</span>
              </label>
              <input
                ref={(node) => {
                  fieldRefs.current.company_name = node
                }}
                id="create-acc-company-name"
                name="company_name"
                type="text"
                className="champ-input"
                autoComplete="organization"
                maxLength={REGISTRATION_TEXT_MAX_LENGTH}
                required
                value={values.company_name}
                aria-invalid={Boolean(fieldErrors.company_name)}
                aria-describedby={
                  fieldErrors.company_name ? 'create-acc-company-name-err' : undefined
                }
                onChange={(event) => updateField('company_name', event.target.value)}
              />
              {fieldErrors.company_name ? (
                <p id="create-acc-company-name-err" className="champ-erreur" role="alert">
                  {fieldErrors.company_name}
                </p>
              ) : null}
            </div>

            <div className="admin-dialog-grid">
              <div className="champ">
                <label className="champ-label" htmlFor="create-acc-company-sector">
                  Secteur d’activité
                </label>
                <input
                  ref={(node) => {
                    fieldRefs.current.company_sector = node
                  }}
                  id="create-acc-company-sector"
                  name="company_sector"
                  type="text"
                  className="champ-input"
                  maxLength={REGISTRATION_TEXT_MAX_LENGTH}
                  value={values.company_sector}
                  onChange={(event) => updateField('company_sector', event.target.value)}
                />
              </div>

              <div className="champ">
                <label className="champ-label" htmlFor="create-acc-company-city">
                  Ville
                </label>
                <input
                  ref={(node) => {
                    fieldRefs.current.company_city = node
                  }}
                  id="create-acc-company-city"
                  name="company_city"
                  type="text"
                  className="champ-input"
                  maxLength={COMPANY_CITY_MAX_LENGTH}
                  value={values.company_city}
                  onChange={(event) => updateField('company_city', event.target.value)}
                />
              </div>
            </div>

            <div className="admin-dialog-grid">
              <div className="champ">
                <label className="champ-label" htmlFor="create-acc-legal-form">
                  Forme juridique <span aria-hidden="true">*</span>
                </label>
                <select
                  ref={(node) => {
                    fieldRefs.current.company_legal_form = node
                  }}
                  id="create-acc-legal-form"
                  name="company_legal_form"
                  className="champ-input"
                  required
                  value={values.company_legal_form}
                  aria-invalid={Boolean(fieldErrors.company_legal_form)}
                  aria-describedby={
                    fieldErrors.company_legal_form ? 'create-acc-legal-form-err' : undefined
                  }
                  onChange={(event) =>
                    updateField('company_legal_form', event.target.value as '' | CompanyLegalForm)
                  }
                >
                  <option value="">Sélectionner…</option>
                  {COMPANY_LEGAL_FORM_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
                {fieldErrors.company_legal_form ? (
                  <p id="create-acc-legal-form-err" className="champ-erreur" role="alert">
                    {fieldErrors.company_legal_form}
                  </p>
                ) : null}
              </div>

              <div className="champ">
                <label className="champ-label" htmlFor="create-acc-ice">
                  ICE (15 chiffres) <span aria-hidden="true">*</span>
                </label>
                <input
                  ref={(node) => {
                    fieldRefs.current.company_ice = node
                  }}
                  id="create-acc-ice"
                  name="company_ice"
                  type="text"
                  inputMode="numeric"
                  className="champ-input"
                  placeholder="001234567000062"
                  autoCorrect="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  maxLength={COMPANY_ICE_LENGTH}
                  required
                  value={values.company_ice}
                  aria-invalid={Boolean(fieldErrors.company_ice)}
                  aria-describedby={fieldErrors.company_ice ? 'create-acc-ice-err' : undefined}
                  onChange={(event) => updateField('company_ice', event.target.value)}
                />
                {fieldErrors.company_ice ? (
                  <p id="create-acc-ice-err" className="champ-erreur" role="alert">
                    {fieldErrors.company_ice}
                  </p>
                ) : null}
              </div>
            </div>

            <div className="admin-dialog-grid">
              <div className="champ">
                <label className="champ-label" htmlFor="create-acc-if">
                  Identifiant fiscal (IF / IFU) <span aria-hidden="true">*</span>
                </label>
                <input
                  ref={(node) => {
                    fieldRefs.current.company_if = node
                  }}
                  id="create-acc-if"
                  name="company_if"
                  type="text"
                  inputMode="numeric"
                  className="champ-input"
                  autoCorrect="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  maxLength={COMPANY_IF_MAX_LENGTH}
                  required
                  value={values.company_if}
                  aria-invalid={Boolean(fieldErrors.company_if)}
                  aria-describedby={fieldErrors.company_if ? 'create-acc-if-err' : undefined}
                  onChange={(event) => updateField('company_if', event.target.value)}
                />
                {fieldErrors.company_if ? (
                  <p id="create-acc-if-err" className="champ-erreur" role="alert">
                    {fieldErrors.company_if}
                  </p>
                ) : null}
              </div>

              <div className="champ">
                <label className="champ-label" htmlFor="create-acc-rc">
                  Registre de commerce (RC) <span aria-hidden="true">*</span>
                </label>
                <input
                  ref={(node) => {
                    fieldRefs.current.company_rc = node
                  }}
                  id="create-acc-rc"
                  name="company_rc"
                  type="text"
                  className="champ-input"
                  placeholder="RC Marrakech 12345"
                  autoCorrect="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  maxLength={COMPANY_RC_MAX_LENGTH}
                  required
                  value={values.company_rc}
                  aria-invalid={Boolean(fieldErrors.company_rc)}
                  aria-describedby={fieldErrors.company_rc ? 'create-acc-rc-err' : undefined}
                  onChange={(event) => updateField('company_rc', event.target.value)}
                />
                {fieldErrors.company_rc ? (
                  <p id="create-acc-rc-err" className="champ-erreur" role="alert">
                    {fieldErrors.company_rc}
                  </p>
                ) : null}
              </div>
            </div>

            <div className="champ">
              <label className="champ-label" htmlFor="create-acc-address">
                Adresse du siège social <span aria-hidden="true">*</span>
              </label>
              <input
                ref={(node) => {
                  fieldRefs.current.company_address = node
                }}
                id="create-acc-address"
                name="company_address"
                type="text"
                className="champ-input"
                autoComplete="street-address"
                maxLength={COMPANY_ADDRESS_MAX_LENGTH}
                required
                value={values.company_address}
                aria-invalid={Boolean(fieldErrors.company_address)}
                aria-describedby={
                  fieldErrors.company_address ? 'create-acc-address-err' : undefined
                }
                onChange={(event) => updateField('company_address', event.target.value)}
              />
              {fieldErrors.company_address ? (
                <p id="create-acc-address-err" className="champ-erreur" role="alert">
                  {fieldErrors.company_address}
                </p>
              ) : null}
            </div>
          </>
        ) : null}

        <div className="admin-dialog-actions">
          <button
            type="button"
            className="bouton-secondaire-espace"
            onClick={() => {
              if (!isCreating) onClose()
            }}
            disabled={isCreating}
          >
            Annuler
          </button>
          <button
            type="submit"
            className="bouton-valider-entreprise"
            disabled={isCreating}
          >
            {isCreating ? 'Création…' : (currentChoice?.submitLabel ?? 'Créer le compte')}
          </button>
        </div>
      </form>
    </dialog>
  )
}
