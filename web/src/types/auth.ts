export type Role =
  | 'etudiant'
  | 'responsable_entreprise'
  | 'tuteur_entreprise'
  | 'encadrant_academique'
  | 'administrateur'

export const ROLE_LABELS: Readonly<Record<Role, string>> = {
  etudiant: 'Étudiant',
  responsable_entreprise: 'Responsable entreprise',
  tuteur_entreprise: 'Tuteur entreprise',
  encadrant_academique: 'Encadrant académique',
  administrateur: 'Administrateur',
}

export interface StudentProfile {
  readonly filiere: string
  readonly niveau: string
  readonly telephone: string
  readonly ville: string
  readonly competences: string
  readonly bio: string
  readonly disponibilite: string
  readonly url_portfolio: string
  readonly completude: number
  readonly mise_a_jour_le: string | null
}

export interface StudentProfileUpdatePayload {
  readonly filiere?: string
  readonly niveau?: string
  readonly telephone?: string
  readonly ville?: string
  readonly competences?: string
  readonly bio?: string
  readonly disponibilite?: string
  readonly url_portfolio?: string
}

export interface CompanyTutor {
  readonly id: number
  readonly email: string
  readonly first_name: string
  readonly last_name: string
  readonly poste: string
  readonly is_active: boolean
  readonly cree_le: string
}

export interface CompanyTutorCreatePayload {
  readonly email: string
  readonly first_name: string
  readonly last_name: string
  readonly poste?: string
  readonly password: string
}

export type CompanyLegalForm =
  | 'SARL'
  | 'SARL_AU'
  | 'SA'
  | 'SAS'
  | 'SNC'
  | 'SCS'
  | 'AUTO_ENTREPRENEUR'
  | 'ASSOCIATION'
  | 'ETABLISSEMENT_PUBLIC'
  | 'AUTRE'

export const COMPANY_LEGAL_FORM_OPTIONS: ReadonlyArray<{
  readonly value: CompanyLegalForm
  readonly label: string
}> = [
  { value: 'SARL', label: 'SARL' },
  { value: 'SARL_AU', label: 'SARL AU' },
  { value: 'SA', label: 'SA' },
  { value: 'SAS', label: 'SAS' },
  { value: 'SNC', label: 'SNC' },
  { value: 'SCS', label: 'SCS' },
  { value: 'AUTO_ENTREPRENEUR', label: 'Auto-entrepreneur' },
  { value: 'ASSOCIATION', label: 'Association / Coopérative' },
  { value: 'ETABLISSEMENT_PUBLIC', label: 'Établissement public' },
  { value: 'AUTRE', label: 'Autre' },
]

export const COMPANY_LEGAL_FORM_LABELS: Readonly<Record<string, string>> = Object.fromEntries(
  COMPANY_LEGAL_FORM_OPTIONS.map((option) => [option.value, option.label]),
)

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
 * Corps envoyé à POST /api/v1/auth/register/company (#129, AS-ENT00).
 * additionalProperties: false -> role, is_active, is_staff, est_validee interdits.
 */
export interface CompanyRegistrationPayload {
  readonly email: string
  readonly first_name: string
  readonly last_name: string
  readonly password: string
  readonly company_name: string
  readonly company_sector: string
  readonly company_city: string
  readonly company_legal_form: CompanyLegalForm
  readonly company_ice: string
  readonly company_if: string
  readonly company_rc: string
  readonly company_address: string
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
  | 'MFA_REQUIRED'
  | 'MFA_CODE_INVALID'
  | 'MFA_ALREADY_ACTIVE'
  | 'MFA_NOT_CONFIGURED'
  | 'INVALID_CURRENT_PASSWORD'
  | 'RESET_LINK_INVALID'
  | 'CANNOT_DEACTIVATE_SELF'
  | 'LAST_ADMIN_PROTECTED'
  | 'TECHNICAL_ACCOUNT_PROTECTED'
  | 'ACCOUNT_ALREADY_INACTIVE'
  | 'THROTTLED'
  | 'NOT_FOUND'
  | 'INVALID_STATE'
  | 'APPLICATION_ALREADY_EXISTS'
  | 'MAX_ACTIVE_APPLICATIONS'
  | 'INVALID_CV_FILE'
  | 'INVALID_REPORT_FILE'
  | 'OPENAI_NOT_CONFIGURED'
  | 'ASSISTANT_UNAVAILABLE'
  | 'ASSISTANT_TIMEOUT'
  | 'ASSISTANT_BUSY'
  | 'PROFILE_INCOMPLETE'
  | 'INVALID_TUTOR_TARGET'
  | 'TUTOR_EMAIL_ALREADY_USED'
  | 'NETWORK_ERROR'
  | 'UNKNOWN_ERROR'

export interface UserProfile extends AuthenticatedUser {
  readonly mfa_actif: boolean
  readonly mfa_verifie: boolean
  readonly mfa_requis: boolean
}

export interface ProfileUpdatePayload {
  readonly first_name: string
  readonly last_name: string
}

export interface PasswordChangePayload {
  readonly current_password: string
  readonly new_password: string
}

export interface PasswordResetConfirmPayload {
  readonly token: string
  readonly new_password: string
}

export interface MfaStatus {
  readonly mfa_actif: boolean
  readonly mfa_verifie: boolean
  readonly mfa_requis: boolean
  readonly codes_secours_restants: number
}

export interface MfaSetupResult {
  readonly secret: string
  readonly otpauth_uri: string
}

export interface MfaConfirmResult {
  readonly mfa_actif: boolean
  readonly mfa_verifie: boolean
  readonly recovery_codes: readonly string[]
}

export interface MfaVerifyResult {
  readonly mfa_actif: boolean
  readonly mfa_verifie: boolean
  readonly methode: string
}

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
