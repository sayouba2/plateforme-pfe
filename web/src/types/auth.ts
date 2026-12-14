export type Role =
  | 'etudiant'
  | 'responsable_entreprise'
  | 'tuteur_entreprise'
  | 'encadrant_academique'
  | 'administrateur'

/**
 * Corps envoyé à POST /api/v1/auth/register/student (openapi-etudiant-web.yaml).
 * additionalProperties: false -> role et status sont strictement interdits côté client.
 */
export interface StudentRegistrationPayload {
  readonly email: string
  readonly first_name: string
  readonly last_name: string
  readonly password: string
}

/**
 * Réponse 201 de POST /api/v1/auth/register/student (schéma Message).
 */
export interface StudentRegistrationResponse {
  readonly detail: string
}

/**
 * Corps envoyé à POST /api/v1/auth/register/student/confirm.
 */
export interface EmailConfirmationPayload {
  readonly token: string
}

/**
 * Corps envoyé à POST /api/v1/auth/login (Session Django + CSRF).
 */
export interface LoginPayload {
  readonly email: string
  readonly password: string
}

/**
 * Réponse 200 de POST /api/v1/auth/login et GET /api/v1/me (schéma Me).
 */
export interface AuthenticatedUser {
  readonly id: number
  readonly email: string
  readonly first_name: string
  readonly last_name: string
  readonly role: Role
}

export type ApiErrorCode =
  | 'MALFORMED_REQUEST'
  | 'VALIDATION_ERROR'
  | 'CONFIRMATION_LINK_INVALID'
  | 'INVALID_CREDENTIALS'
  | 'ACCOUNT_NOT_ACTIVE'
  | 'NOT_AUTHENTICATED'
  | 'ROLE_FORBIDDEN'
  | 'CSRF_FAILED'
  | 'UNSUPPORTED_MEDIA_TYPE'
  | 'NOT_ACCEPTABLE'
  | 'COMPANY_VALIDATION_NOT_ELIGIBLE'
  | 'EMAIL_NOT_VERIFIED'
  | 'ALREADY_VALIDATED'
  | 'THROTTLED'
  | 'NOT_FOUND'
  | 'INVALID_STATE'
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
