import { COMPANY_LEGAL_FORM_OPTIONS, type CompanyLegalForm } from '../types/auth.ts'

export const INSTITUTIONAL_EMAIL_DOMAIN = '@uca.ac.ma'
export const REGISTRATION_TEXT_MAX_LENGTH = 150
export const COMPANY_NAME_MIN_LENGTH = 2
export const COMPANY_CITY_MAX_LENGTH = 100
export const COMPANY_ICE_LENGTH = 15
export const COMPANY_IF_MIN_LENGTH = 7
export const COMPANY_IF_MAX_LENGTH = 10
export const COMPANY_RC_MIN_LENGTH = 2
export const COMPANY_RC_MAX_LENGTH = 64
export const COMPANY_ADDRESS_MIN_LENGTH = 5
export const COMPANY_ADDRESS_MAX_LENGTH = 255
export const LOGIN_EMAIL_MAX_LENGTH = 254
export const PASSWORD_MIN_LENGTH = 12
export const PASSWORD_MAX_LENGTH = 128

const ALLOWED_LEGAL_FORMS = new Set<string>(COMPANY_LEGAL_FORM_OPTIONS.map((o) => o.value))
const ICE_REGEX = /^\d{15}$/
const IF_REGEX = /^\d{7,10}$/
const RC_REGEX = /^[A-Za-z0-9À-ÖØ-öø-ÿ \-/.,]{2,64}$/

export interface StudentRegistrationFormValues {
  readonly lastName: string
  readonly firstName: string
  readonly email: string
  readonly password: string
  readonly confirmPassword: string
  readonly acceptTerms: boolean
}

export interface StudentRegistrationFormErrors {
  lastName?: string
  firstName?: string
  email?: string
  password?: string
  confirmPassword?: string
  acceptTerms?: string
}

export interface CompanyRegistrationFormValues {
  readonly lastName: string
  readonly firstName: string
  readonly email: string
  readonly companyName: string
  readonly companySector: string
  readonly companyCity: string
  readonly companyLegalForm: '' | CompanyLegalForm
  readonly companyIce: string
  readonly companyIf: string
  readonly companyRc: string
  readonly companyAddress: string
  readonly password: string
  readonly confirmPassword: string
  readonly acceptTerms: boolean
}

export interface CompanyRegistrationFormErrors {
  lastName?: string
  firstName?: string
  email?: string
  companyName?: string
  companySector?: string
  companyCity?: string
  companyLegalForm?: string
  companyIce?: string
  companyIf?: string
  companyRc?: string
  companyAddress?: string
  password?: string
  confirmPassword?: string
  acceptTerms?: string
}

export interface LoginFormValues {
  readonly email: string
  readonly password: string
}

export interface LoginFormErrors {
  email?: string
  password?: string
}

export function normalizeEmail(rawEmail: string): string {
  return rawEmail.trim().toLowerCase()
}

export function isValidEmailSyntax(email: string): boolean {
  const normalized = normalizeEmail(email)
  if (!normalized || normalized.includes(' ')) {
    return false
  }
  const atIndex = normalized.indexOf('@')
  if (atIndex <= 0 || atIndex !== normalized.lastIndexOf('@')) {
    return false
  }
  const domain = normalized.slice(atIndex + 1)
  return domain.includes('.') && !domain.startsWith('.') && !domain.endsWith('.')
}

/**
 * Domaine exact @uca.ac.ma (les sous-domaines sont refusés, conformément au contrat OpenAPI).
 */
export function isInstitutionalStudentEmail(email: string): boolean {
  const normalized = normalizeEmail(email)
  if (!isValidEmailSyntax(normalized)) {
    return false
  }
  const atIndex = normalized.indexOf('@')
  return atIndex > 0 && normalized.slice(atIndex) === INSTITUTIONAL_EMAIL_DOMAIN
}

export function isValidCompanyLegalForm(value: string): value is CompanyLegalForm {
  return ALLOWED_LEGAL_FORMS.has(value)
}

export function isValidIceFormat(value: string): boolean {
  return ICE_REGEX.test(value.trim())
}

/**
 * Vérifie la clé de contrôle modulo 97 d'un ICE marocain (15 chiffres).
 */
export function isValidIceChecksum(value: string): boolean {
  const cleaned = value.trim()
  if (!ICE_REGEX.test(cleaned)) {
    return false
  }
  return BigInt(cleaned) % 97n === 0n
}

export function isValidIfFormat(value: string): boolean {
  return IF_REGEX.test(value.trim())
}

export function isValidRcFormat(value: string): boolean {
  return RC_REGEX.test(value.trim())
}

export function validatePasswordLength(password: string): string | undefined {
  if (!password) {
    return 'Le mot de passe est obligatoire.'
  }
  if (password.length < PASSWORD_MIN_LENGTH) {
    return `Le mot de passe doit contenir au moins ${PASSWORD_MIN_LENGTH} caractères.`
  }
  if (password.length > PASSWORD_MAX_LENGTH) {
    return `Le mot de passe ne doit pas dépasser ${PASSWORD_MAX_LENGTH} caractères.`
  }
  return undefined
}

export function validateStudentRegistration(
  values: StudentRegistrationFormValues,
): StudentRegistrationFormErrors {
  const errors: StudentRegistrationFormErrors = {}

  const trimmedLastName = values.lastName.trim()
  if (!trimmedLastName) {
    errors.lastName = 'Le nom est obligatoire.'
  } else if (trimmedLastName.length > REGISTRATION_TEXT_MAX_LENGTH) {
    errors.lastName = `Le nom ne doit pas dépasser ${REGISTRATION_TEXT_MAX_LENGTH} caractères.`
  }

  const trimmedFirstName = values.firstName.trim()
  if (!trimmedFirstName) {
    errors.firstName = 'Le prénom est obligatoire.'
  } else if (trimmedFirstName.length > REGISTRATION_TEXT_MAX_LENGTH) {
    errors.firstName = `Le prénom ne doit pas dépasser ${REGISTRATION_TEXT_MAX_LENGTH} caractères.`
  }

  const normalizedEmail = normalizeEmail(values.email)
  if (!normalizedEmail) {
    errors.email = 'L’adresse e-mail institutionnelle est obligatoire.'
  } else if (!isValidEmailSyntax(normalizedEmail)) {
    errors.email = 'Veuillez saisir une adresse e-mail valide.'
  } else if (!isInstitutionalStudentEmail(normalizedEmail)) {
    errors.email = `Utilisez votre adresse institutionnelle (${INSTITUTIONAL_EMAIL_DOMAIN}).`
  } else if (normalizedEmail.length > REGISTRATION_TEXT_MAX_LENGTH) {
    errors.email = `L’adresse e-mail ne doit pas dépasser ${REGISTRATION_TEXT_MAX_LENGTH} caractères.`
  }

  const passwordError = validatePasswordLength(values.password)
  if (passwordError) {
    errors.password = passwordError
  }

  if (!values.confirmPassword) {
    errors.confirmPassword = 'La confirmation du mot de passe est obligatoire.'
  } else if (values.confirmPassword !== values.password) {
    errors.confirmPassword = 'Les deux mots de passe ne correspondent pas.'
  }

  if (!values.acceptTerms) {
    errors.acceptTerms = 'Vous devez accepter les conditions d’utilisation pour continuer.'
  }

  return errors
}

export function validateCompanyRegistration(
  values: CompanyRegistrationFormValues,
): CompanyRegistrationFormErrors {
  const errors: CompanyRegistrationFormErrors = {}

  const trimmedLastName = values.lastName.trim()
  if (!trimmedLastName) {
    errors.lastName = 'Le nom est obligatoire.'
  } else if (trimmedLastName.length > REGISTRATION_TEXT_MAX_LENGTH) {
    errors.lastName = `Le nom ne doit pas dépasser ${REGISTRATION_TEXT_MAX_LENGTH} caractères.`
  }

  const trimmedFirstName = values.firstName.trim()
  if (!trimmedFirstName) {
    errors.firstName = 'Le prénom est obligatoire.'
  } else if (trimmedFirstName.length > REGISTRATION_TEXT_MAX_LENGTH) {
    errors.firstName = `Le prénom ne doit pas dépasser ${REGISTRATION_TEXT_MAX_LENGTH} caractères.`
  }

  const normalizedEmail = normalizeEmail(values.email)
  if (!normalizedEmail) {
    errors.email = 'L’adresse e-mail professionnelle est obligatoire.'
  } else if (!isValidEmailSyntax(normalizedEmail)) {
    errors.email = 'Veuillez saisir une adresse e-mail valide.'
  } else if (normalizedEmail.length > REGISTRATION_TEXT_MAX_LENGTH) {
    errors.email = `L’adresse e-mail ne doit pas dépasser ${REGISTRATION_TEXT_MAX_LENGTH} caractères.`
  }

  const trimmedCompany = values.companyName.trim()
  if (!trimmedCompany) {
    errors.companyName = 'Le nom de l’entreprise est obligatoire.'
  } else if (trimmedCompany.length < COMPANY_NAME_MIN_LENGTH) {
    errors.companyName = `Le nom de l’entreprise doit contenir au moins ${COMPANY_NAME_MIN_LENGTH} caractères.`
  } else if (trimmedCompany.length > REGISTRATION_TEXT_MAX_LENGTH) {
    errors.companyName = `Le nom de l’entreprise ne doit pas dépasser ${REGISTRATION_TEXT_MAX_LENGTH} caractères.`
  }

  if (values.companySector.trim().length > REGISTRATION_TEXT_MAX_LENGTH) {
    errors.companySector = `Le secteur ne doit pas dépasser ${REGISTRATION_TEXT_MAX_LENGTH} caractères.`
  }

  if (values.companyCity.trim().length > COMPANY_CITY_MAX_LENGTH) {
    errors.companyCity = `La ville ne doit pas dépasser ${COMPANY_CITY_MAX_LENGTH} caractères.`
  }

  if (!isValidCompanyLegalForm(values.companyLegalForm)) {
    errors.companyLegalForm = 'La forme juridique est obligatoire.'
  }

  const trimmedIce = values.companyIce.trim()
  if (!trimmedIce) {
    errors.companyIce = 'L’ICE est obligatoire.'
  } else if (!isValidIceFormat(trimmedIce)) {
    errors.companyIce = `L’ICE doit contenir exactement ${COMPANY_ICE_LENGTH} chiffres.`
  }

  const trimmedIf = values.companyIf.trim()
  if (!trimmedIf) {
    errors.companyIf = 'L’identifiant fiscal (IF / IFU) est obligatoire.'
  } else if (!isValidIfFormat(trimmedIf)) {
    errors.companyIf = `L’identifiant fiscal doit contenir entre ${COMPANY_IF_MIN_LENGTH} et ${COMPANY_IF_MAX_LENGTH} chiffres.`
  }

  const trimmedRc = values.companyRc.trim()
  if (!trimmedRc) {
    errors.companyRc = 'Le numéro de registre de commerce (RC / RCE) est obligatoire.'
  } else if (trimmedRc.length < COMPANY_RC_MIN_LENGTH || trimmedRc.length > COMPANY_RC_MAX_LENGTH) {
    errors.companyRc = `Le registre de commerce doit contenir entre ${COMPANY_RC_MIN_LENGTH} et ${COMPANY_RC_MAX_LENGTH} caractères.`
  } else if (!isValidRcFormat(trimmedRc)) {
    errors.companyRc = 'Le registre de commerce contient des caractères non autorisés.'
  }

  const trimmedAddress = values.companyAddress.trim()
  if (!trimmedAddress) {
    errors.companyAddress = 'L’adresse du siège social est obligatoire.'
  } else if (trimmedAddress.length < COMPANY_ADDRESS_MIN_LENGTH) {
    errors.companyAddress = `L’adresse du siège doit contenir au moins ${COMPANY_ADDRESS_MIN_LENGTH} caractères.`
  } else if (trimmedAddress.length > COMPANY_ADDRESS_MAX_LENGTH) {
    errors.companyAddress = `L’adresse du siège ne doit pas dépasser ${COMPANY_ADDRESS_MAX_LENGTH} caractères.`
  }

  const passwordError = validatePasswordLength(values.password)
  if (passwordError) {
    errors.password = passwordError
  }

  if (!values.confirmPassword) {
    errors.confirmPassword = 'La confirmation du mot de passe est obligatoire.'
  } else if (values.confirmPassword !== values.password) {
    errors.confirmPassword = 'Les deux mots de passe ne correspondent pas.'
  }

  if (!values.acceptTerms) {
    errors.acceptTerms = 'Vous devez accepter les conditions d’utilisation pour continuer.'
  }

  return errors
}

export function validateLoginForm(values: LoginFormValues): LoginFormErrors {
  const errors: LoginFormErrors = {}
  const normalizedEmail = normalizeEmail(values.email)

  if (!normalizedEmail) {
    errors.email = 'L’adresse e-mail est obligatoire.'
  } else if (!isValidEmailSyntax(normalizedEmail)) {
    errors.email = 'Veuillez saisir une adresse e-mail valide.'
  } else if (normalizedEmail.length > LOGIN_EMAIL_MAX_LENGTH) {
    errors.email = `L’adresse e-mail ne doit pas dépasser ${LOGIN_EMAIL_MAX_LENGTH} caractères.`
  }

  if (!values.password) {
    errors.password = 'Le mot de passe est obligatoire.'
  } else if (values.password.length > PASSWORD_MAX_LENGTH) {
    errors.password = `Le mot de passe ne doit pas dépasser ${PASSWORD_MAX_LENGTH} caractères.`
  }

  return errors
}

export function hasFormErrors(
  errors: StudentRegistrationFormErrors | CompanyRegistrationFormErrors | LoginFormErrors,
): boolean {
  return Object.values(errors).some((message) => Boolean(message))
}
