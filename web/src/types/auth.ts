export type Role =
  | 'STUDENT'
  | 'COMPANY_MANAGER'
  | 'COMPANY_TUTOR'
  | 'ACADEMIC_SUPERVISOR'
  | 'ADMIN'

export type AccountStatus =
  | 'PENDING_ACTIVATION'
  | 'PENDING_VALIDATION'
  | 'ACTIVE'
  | 'DISABLED'

/**
 * Requête de connexion (PDF §3.1, §5.2 et seq-auth.png).
 * client_type = "web" indique au backend de placer le refresh token dans un cookie HttpOnly.
 * À confirmer avec Hamza si client_type est requis dans le corps final.
 */
export interface LoginPayload {
  readonly email: string
  readonly password: string
  readonly client_type?: 'web'
}

/**
 * Réponse attendue de POST /api/v1/auth/login et POST /api/v1/auth/refresh (seq-auth.png).
 * Structure exacte à confirmer avec Hamza et mosap20.
 */
export interface AuthTokenResponse {
  readonly access_token: string
  readonly expires_in: number
}

/**
 * Profil connecté renvoyé par GET /api/v1/me (PDF §6.2).
 */
export interface AuthenticatedUser {
  readonly id: string | number
  readonly email: string
  readonly first_name: string
  readonly last_name: string
  readonly role: Role
  readonly status: AccountStatus
  readonly created_at?: string
  readonly program?: string | null
  readonly phone?: string | null
}

export type ApiErrorCode =
  | 'INVALID_CREDENTIALS'
  | 'ACCOUNT_NOT_ACTIVE'
  | 'VALIDATION_ERROR'
  | 'RATE_LIMITED'
  | 'TOO_MANY_ATTEMPTS'
  | 'TOKEN_INVALID_OR_EXPIRED'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'NETWORK_ERROR'
  | 'UNKNOWN_ERROR'

export type FieldErrorMap = Readonly<Record<string, readonly string[]>>

export interface ApiClientErrorOptions {
  readonly status: number
  readonly code: ApiErrorCode
  readonly message: string
  readonly fieldErrors?: FieldErrorMap
  readonly retryAfterSeconds?: number
}

export class ApiClientError extends Error {
  readonly status: number
  readonly code: ApiErrorCode
  readonly fieldErrors: FieldErrorMap
  readonly retryAfterSeconds: number | undefined

  constructor(options: ApiClientErrorOptions) {
    super(options.message)
    this.name = 'ApiClientError'
    this.status = options.status
    this.code = options.code
    this.fieldErrors = options.fieldErrors ?? {}
    this.retryAfterSeconds = options.retryAfterSeconds
  }
}
