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

export function validateLoginForm(values: LoginFormValues): LoginFormErrors {
  const errors: LoginFormErrors = {}
  const normalizedEmail = normalizeEmail(values.email)

  if (!normalizedEmail) {
    errors.email = 'L’adresse e-mail est obligatoire.'
  } else if (!isValidEmailSyntax(normalizedEmail)) {
    errors.email = 'Veuillez saisir une adresse e-mail valide.'
  }

  if (!values.password) {
    errors.password = 'Le mot de passe est obligatoire.'
  }

  return errors
}

export function hasFormErrors(errors: LoginFormErrors): boolean {
  return Object.values(errors).some((message) => Boolean(message))
}
