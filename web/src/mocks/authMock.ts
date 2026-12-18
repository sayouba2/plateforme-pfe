import {
  ApiClientError,
  type AuthenticatedUser,
  type CompanyRegistrationPayload,
  type LoginPayload,
  type StudentRegistrationPayload,
  type StudentRegistrationResponse,
} from '../types/auth.ts'
import {
  isInstitutionalStudentEmail,
  isValidCompanyLegalForm,
  isValidEmailSyntax,
  isValidIceFormat,
  isValidIfFormat,
  isValidRcFormat,
  normalizeEmail,
  validatePasswordLength,
} from '../validation/authValidation.ts'

export interface AuthMockOptions {
  readonly latencyMs?: number
  readonly persistDemoSession?: boolean
}

const DEMO_SESSION_KEY = 'pfe_mock_session_email'
const FORBIDDEN_CLIENT_KEYS = new Set([
  'role',
  'status',
  'owner',
  'company_id',
  'grade',
  'is_active',
  'is_staff',
  'is_superuser',
  'est_validee',
  'validee_le',
])

const MOCK_USERS: Readonly<Record<string, AuthenticatedUser & { readonly active: boolean }>> = {
  'etudiant.test@uca.ac.ma': {
    id: 42,
    email: 'etudiant.test@uca.ac.ma',
    first_name: 'Salma',
    last_name: 'El Amrani',
    role: 'etudiant',
    active: true,
  },
  'etudiant.desactive@uca.ac.ma': {
    id: 43,
    email: 'etudiant.desactive@uca.ac.ma',
    first_name: 'Youssef',
    last_name: 'Bennani',
    role: 'etudiant',
    active: false,
  },
  'responsable.test@example.ma': {
    id: 44,
    email: 'responsable.test@example.ma',
    first_name: 'Nadia',
    last_name: 'Tazi',
    role: 'responsable_entreprise',
    active: true,
  },
}

function readPersistedDemoEmail(persistDemoSession: boolean): string | null {
  if (!persistDemoSession || typeof window === 'undefined' || !window.sessionStorage) {
    return null
  }
  try {
    return window.sessionStorage.getItem(DEMO_SESSION_KEY)
  } catch {
    return null
  }
}

function writePersistedDemoEmail(persistDemoSession: boolean, email: string | null): void {
  if (!persistDemoSession || typeof window === 'undefined' || !window.sessionStorage) {
    return
  }
  try {
    if (email) {
      window.sessionStorage.setItem(DEMO_SESSION_KEY, email)
    } else {
      window.sessionStorage.removeItem(DEMO_SESSION_KEY)
    }
  } catch {
    // Ignore storage unavailability in restricted contexts.
  }
}

function wait(ms: number): Promise<void> {
  if (ms <= 0) {
    return Promise.resolve()
  }
  return new Promise((resolve) => {
    setTimeout(resolve, ms)
  })
}

export interface AuthMockDriver {
  registerStudent(payload: StudentRegistrationPayload): Promise<StudentRegistrationResponse>
  confirmStudentEmail(token: string): Promise<void>
  registerCompany(payload: CompanyRegistrationPayload): Promise<StudentRegistrationResponse>
  confirmCompanyEmail(token: string): Promise<void>
  login(payload: LoginPayload): Promise<AuthenticatedUser>
  getMe(): Promise<AuthenticatedUser>
  logout(): Promise<void>
  resetForTest(): void
}

/**
 * Couche mock isolée reproduisant fidèlement le contrat Session Django + CSRF
 * (openapi-etudiant-web.yaml) pour les tests sans backend démarré.
 */
export function createAuthMockDriver(options: AuthMockOptions = {}): AuthMockDriver {
  const latencyMs = options.latencyMs ?? 200
  const persistDemoSession = options.persistDemoSession ?? true
  let activeEmail: string | null = null

  function currentEmail(): string | null {
    return activeEmail ?? readPersistedDemoEmail(persistDemoSession)
  }

  function toPublicUser(account: AuthenticatedUser & { readonly active: boolean }): AuthenticatedUser {
    return {
      id: account.id,
      email: account.email,
      first_name: account.first_name,
      last_name: account.last_name,
      role: account.role,
    }
  }

  return {
    async registerStudent(
      payload: StudentRegistrationPayload,
    ): Promise<StudentRegistrationResponse> {
      await wait(latencyMs)

      for (const key of Object.keys(payload)) {
        if (FORBIDDEN_CLIENT_KEYS.has(key)) {
          throw new ApiClientError({
            status: 422,
            code: 'VALIDATION_ERROR',
            message: 'Champ non autorisé.',
            fieldErrors: { [key]: ['Champ non autorisé.'] },
          })
        }
      }

      const fieldErrors: Record<string, string[]> = {}
      const email = normalizeEmail(payload.email)
      if (!payload.first_name.trim()) {
        fieldErrors.first_name = ['Ce champ est obligatoire.']
      }
      if (!payload.last_name.trim()) {
        fieldErrors.last_name = ['Ce champ est obligatoire.']
      }
      if (!isInstitutionalStudentEmail(email)) {
        fieldErrors.email = ['Utilisez votre adresse institutionnelle.']
      }
      const passwordError = validatePasswordLength(payload.password)
      if (passwordError) {
        fieldErrors.password = [passwordError]
      }

      if (Object.keys(fieldErrors).length > 0) {
        throw new ApiClientError({
          status: 422,
          code: 'VALIDATION_ERROR',
          message: 'Certains champs sont invalides.',
          fieldErrors,
        })
      }

      return {
        detail: 'Si l’adresse est admissible, un e-mail vient d’être envoyé.',
      }
    },

    async confirmStudentEmail(token: string): Promise<void> {
      await wait(latencyMs)

      if (!token.trim()) {
        throw new ApiClientError({
          status: 422,
          code: 'VALIDATION_ERROR',
          message: 'Certains champs sont invalides.',
          fieldErrors: { token: ['Ce champ est obligatoire.'] },
        })
      }

      if (token === 'jeton-invalide') {
        throw new ApiClientError({
          status: 422,
          code: 'CONFIRMATION_LINK_INVALID',
          message: 'Ce lien est invalide, expiré ou déjà utilisé.',
        })
      }
    },

    async registerCompany(
      payload: CompanyRegistrationPayload,
    ): Promise<StudentRegistrationResponse> {
      await wait(latencyMs)

      for (const key of Object.keys(payload)) {
        if (FORBIDDEN_CLIENT_KEYS.has(key)) {
          throw new ApiClientError({
            status: 422,
            code: 'VALIDATION_ERROR',
            message: 'Champ non autorisé.',
            fieldErrors: { [key]: ['Champ non autorisé.'] },
          })
        }
      }

      const fieldErrors: Record<string, string[]> = {}
      const email = normalizeEmail(payload.email)
      if (!payload.first_name.trim()) {
        fieldErrors.first_name = ['Ce champ est obligatoire.']
      }
      if (!payload.last_name.trim()) {
        fieldErrors.last_name = ['Ce champ est obligatoire.']
      }
      if (!isValidEmailSyntax(email)) {
        fieldErrors.email = ['Veuillez saisir une adresse e-mail valide.']
      }
      if (payload.company_name.trim().length < 2) {
        fieldErrors.company_name = ['Le nom de l’entreprise doit contenir au moins 2 caractères.']
      }
      if (!isValidCompanyLegalForm(payload.company_legal_form)) {
        fieldErrors.company_legal_form = ['La forme juridique est invalide.']
      }
      if (!isValidIceFormat(payload.company_ice)) {
        fieldErrors.company_ice = ['L’ICE doit contenir exactement 15 chiffres.']
      }
      if (!isValidIfFormat(payload.company_if)) {
        fieldErrors.company_if = ['L’identifiant fiscal doit contenir entre 7 et 10 chiffres.']
      }
      if (!isValidRcFormat(payload.company_rc)) {
        fieldErrors.company_rc = ['Le registre de commerce est invalide.']
      }
      if (payload.company_address.trim().length < 5) {
        fieldErrors.company_address = ['L’adresse du siège doit contenir au moins 5 caractères.']
      }
      const passwordError = validatePasswordLength(payload.password)
      if (passwordError) {
        fieldErrors.password = [passwordError]
      }

      if (Object.keys(fieldErrors).length > 0) {
        throw new ApiClientError({
          status: 422,
          code: 'VALIDATION_ERROR',
          message: 'Certains champs sont invalides.',
          fieldErrors,
        })
      }

      return {
        detail: "Si l'adresse est admissible, un e-mail vient d'être envoyé.",
      }
    },

    async confirmCompanyEmail(token: string): Promise<void> {
      await wait(latencyMs)

      if (!token.trim()) {
        throw new ApiClientError({
          status: 422,
          code: 'VALIDATION_ERROR',
          message: 'Certains champs sont invalides.',
          fieldErrors: { token: ['Ce champ est obligatoire.'] },
        })
      }

      if (token === 'jeton-invalide') {
        throw new ApiClientError({
          status: 422,
          code: 'CONFIRMATION_LINK_INVALID',
          message: 'Ce lien est invalide, expiré ou déjà utilisé.',
        })
      }
    },

    async login(payload: LoginPayload): Promise<AuthenticatedUser> {
      await wait(latencyMs)

      const email = normalizeEmail(payload.email)
      if (!isValidEmailSyntax(email) || !payload.password) {
        throw new ApiClientError({
          status: 422,
          code: 'VALIDATION_ERROR',
          message: 'Certains champs sont invalides.',
        })
      }

      if (email === 'limite.test@uca.ac.ma') {
        throw new ApiClientError({
          status: 429,
          code: 'THROTTLED',
          message: 'Trop de demandes. Veuillez réessayer dans 60 secondes.',
          retryAfterSeconds: 60,
        })
      }

      const account = MOCK_USERS[email]
      if (!account || payload.password.length < 12) {
        throw new ApiClientError({
          status: 401,
          code: 'INVALID_CREDENTIALS',
          message: 'Adresse e-mail ou mot de passe incorrect.',
        })
      }

      if (!account.active) {
        throw new ApiClientError({
          status: 403,
          code: 'ACCOUNT_NOT_ACTIVE',
          message: 'Votre compte est inactif ou en attente de confirmation par e-mail.',
        })
      }

      activeEmail = account.email
      writePersistedDemoEmail(persistDemoSession, account.email)
      return toPublicUser(account)
    },

    async getMe(): Promise<AuthenticatedUser> {
      await wait(latencyMs)

      const email = currentEmail()
      const account = email ? MOCK_USERS[email] : undefined
      if (!account || !account.active) {
        activeEmail = null
        writePersistedDemoEmail(persistDemoSession, null)
        throw new ApiClientError({
          status: 401,
          code: 'NOT_AUTHENTICATED',
          message: 'Authentification requise. Veuillez vous reconnecter.',
        })
      }

      return toPublicUser(account)
    },

    async logout(): Promise<void> {
      await wait(latencyMs)
      if (!currentEmail()) {
        throw new ApiClientError({
          status: 401,
          code: 'NOT_AUTHENTICATED',
          message: 'Authentification requise. Veuillez vous reconnecter.',
        })
      }
      activeEmail = null
      writePersistedDemoEmail(persistDemoSession, null)
    },

    resetForTest(): void {
      activeEmail = null
      writePersistedDemoEmail(persistDemoSession, null)
    },
  }
}
