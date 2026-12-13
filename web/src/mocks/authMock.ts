import {
  ApiClientError,
  type AuthTokenResponse,
  type AuthenticatedUser,
  type LoginPayload,
} from '../types/auth.ts'
import { isValidEmailSyntax, normalizeEmail } from '../validation/authValidation.ts'

export interface AuthMockOptions {
  readonly latencyMs?: number
  readonly persistDemoSession?: boolean
}

const DEMO_SESSION_KEY = 'pfe_mock_session_email'

const MOCK_USERS: Readonly<Record<string, AuthenticatedUser>> = {
  'etudiant.test@uca.ac.ma': {
    id: 1,
    email: 'etudiant.test@uca.ac.ma',
    first_name: 'Salma',
    last_name: 'El Amrani',
    role: 'STUDENT',
    status: 'ACTIVE',
    created_at: '2026-10-10T09:00:00Z',
  },
  'etudiant.desactive@uca.ac.ma': {
    id: 2,
    email: 'etudiant.desactive@uca.ac.ma',
    first_name: 'Youssef',
    last_name: 'Bennani',
    role: 'STUDENT',
    status: 'DISABLED',
    created_at: '2026-10-10T09:00:00Z',
  },
  'responsable.test@example.ma': {
    id: 3,
    email: 'responsable.test@example.ma',
    first_name: 'Nadia',
    last_name: 'Tazi',
    role: 'COMPANY_MANAGER',
    status: 'ACTIVE',
    created_at: '2026-10-10T09:00:00Z',
  },
}

interface MockServerState {
  activeEmail: string | null
  activeAccessToken: string | null
  tokenCounter: number
}

function createInitialState(): MockServerState {
  return {
    activeEmail: null,
    activeAccessToken: null,
    tokenCounter: 0,
  }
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
    // Ignore storage unavailability in restricted browser contexts.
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
  login(payload: LoginPayload): Promise<AuthTokenResponse>
  refresh(): Promise<AuthTokenResponse>
  getMe(accessToken: string | null): Promise<AuthenticatedUser>
  logout(accessToken: string | null): Promise<void>
  expireAccessTokenForTest(): void
  resetForTest(): void
}

/**
 * Couche mock isolée pour POST /auth/login, /auth/refresh, /auth/logout et GET /me.
 * Compte étudiant actif fictif : etudiant.test@uca.ac.ma (tout secret d'essai >= 12 car.).
 */
export function createAuthMockDriver(options: AuthMockOptions = {}): AuthMockDriver {
  const latencyMs = options.latencyMs ?? 250
  const persistDemoSession = options.persistDemoSession ?? true
  const state = createInitialState()

  function issueAccessToken(email: string): AuthTokenResponse {
    state.tokenCounter += 1
    state.activeEmail = email
    state.activeAccessToken = `mock-jwt-${state.tokenCounter}`
    writePersistedDemoEmail(persistDemoSession, email)
    return {
      access_token: state.activeAccessToken,
      expires_in: 900,
    }
  }

  return {
    async login(payload: LoginPayload): Promise<AuthTokenResponse> {
      await wait(latencyMs)

      const email = normalizeEmail(payload.email)
      if (!isValidEmailSyntax(email) || !payload.password) {
        throw new ApiClientError({
          status: 422,
          code: 'VALIDATION_ERROR',
          message: 'Veuillez renseigner une adresse e-mail et un mot de passe valides.',
        })
      }

      if (email === 'limite.test@uca.ac.ma') {
        throw new ApiClientError({
          status: 429,
          code: 'TOO_MANY_ATTEMPTS',
          message: 'Trop de tentatives de connexion. Veuillez réessayer dans 60 secondes.',
          retryAfterSeconds: 60,
        })
      }

      const account = MOCK_USERS[email]
      if (!account || payload.password.length < 12) {
        // Réponse générique identique si l'e-mail est inconnu ou le secret erroné (PDF §3.1).
        throw new ApiClientError({
          status: 401,
          code: 'INVALID_CREDENTIALS',
          message: 'Identifiants invalides. Vérifiez votre adresse e-mail et votre mot de passe.',
        })
      }

      if (account.status !== 'ACTIVE') {
        throw new ApiClientError({
          status: 403,
          code: 'ACCOUNT_NOT_ACTIVE',
          message:
            'Votre compte est désactivé ou en attente d’activation. Contactez l’administration.',
        })
      }

      return issueAccessToken(account.email)
    },

    async refresh(): Promise<AuthTokenResponse> {
      await wait(latencyMs)

      const candidateEmail = state.activeEmail ?? readPersistedDemoEmail(persistDemoSession)
      if (!candidateEmail) {
        throw new ApiClientError({
          status: 401,
          code: 'TOKEN_INVALID_OR_EXPIRED',
          message: 'Votre session a expiré. Veuillez vous reconnecter.',
        })
      }

      const account = MOCK_USERS[candidateEmail]
      if (!account || account.status !== 'ACTIVE') {
        state.activeEmail = null
        state.activeAccessToken = null
        writePersistedDemoEmail(persistDemoSession, null)
        throw new ApiClientError({
          status: 401,
          code: 'TOKEN_INVALID_OR_EXPIRED',
          message: 'Votre session a expiré. Veuillez vous reconnecter.',
        })
      }

      return issueAccessToken(account.email)
    },

    async getMe(accessToken: string | null): Promise<AuthenticatedUser> {
      await wait(latencyMs)

      if (!accessToken || accessToken !== state.activeAccessToken || !state.activeEmail) {
        throw new ApiClientError({
          status: 401,
          code: 'TOKEN_INVALID_OR_EXPIRED',
          message: 'Votre session a expiré. Veuillez vous reconnecter.',
        })
      }

      const account = MOCK_USERS[state.activeEmail]
      if (!account || account.status !== 'ACTIVE') {
        throw new ApiClientError({
          status: 403,
          code: 'ACCOUNT_NOT_ACTIVE',
          message: 'Votre compte est désactivé.',
        })
      }

      return account
    },

    async logout(accessToken: string | null): Promise<void> {
      await wait(latencyMs)
      if (!accessToken) {
        throw new ApiClientError({
          status: 401,
          code: 'TOKEN_INVALID_OR_EXPIRED',
          message: 'Session non authentifiée.',
        })
      }
      state.activeEmail = null
      state.activeAccessToken = null
      writePersistedDemoEmail(persistDemoSession, null)
    },

    expireAccessTokenForTest(): void {
      state.activeAccessToken = null
    },

    resetForTest(): void {
      state.activeEmail = null
      state.activeAccessToken = null
      state.tokenCounter = 0
      writePersistedDemoEmail(persistDemoSession, null)
    },
  }
}
