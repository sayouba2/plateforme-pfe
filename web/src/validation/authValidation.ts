export const INSTITUTIONAL_EMAIL_DOMAIN = '@uca.ac.ma'
export const REGISTRATION_TEXT_MAX_LENGTH = 150
export const LOGIN_EMAIL_MAX_LENGTH = 254
export const PASSWORD_MIN_LENGTH = 12
export const PASSWORD_MAX_LENGTH = 128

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
  errors: StudentRegistrationFormErrors | LoginFormErrors,
): boolean {
  return Object.values(errors).some((message) => Boolean(message))
}
