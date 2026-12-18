import { getAppConfig, type AppConfig } from '../config/env.ts'
import { createAuthMockDriver, type AuthMockDriver } from '../mocks/authMock.ts'
import {
  ApiClientError,
  type AuthenticatedUser,
  type CompanyRegistrationPayload,
  type EmailConfirmationPayload,
  type LoginPayload,
  type StudentRegistrationPayload,
  type StudentRegistrationResponse,
} from '../types/auth.ts'
import { normalizeEmail } from '../validation/authValidation.ts'
import { createHttpClient, type HttpClient } from './httpClient.ts'

export interface AuthService {
  registerStudent(payload: StudentRegistrationPayload): Promise<StudentRegistrationResponse>
  confirmStudentEmail(token: string): Promise<void>
  registerCompany(payload: CompanyRegistrationPayload): Promise<StudentRegistrationResponse>
  confirmCompanyEmail(token: string): Promise<void>
  login(email: string, password: string): Promise<AuthenticatedUser>
  getMe(signal?: AbortSignal): Promise<AuthenticatedUser>
  getStudentProfile(signal?: AbortSignal): Promise<AuthenticatedUser>
  restoreSession(signal?: AbortSignal): Promise<AuthenticatedUser | null>
  logout(): Promise<void>
  subscribeSessionExpired(listener: () => void): () => void
}

export interface AuthServiceDeps {
  readonly config?: AppConfig
  readonly httpClient?: HttpClient
  readonly mockDriver?: AuthMockDriver
}

function sanitizeRegistrationPayload(
  payload: StudentRegistrationPayload,
): StudentRegistrationPayload {
  // Whitelist explicite (additionalProperties: false côté serveur).
  return {
    email: normalizeEmail(payload.email),
    first_name: payload.first_name.trim(),
    last_name: payload.last_name.trim(),
    password: payload.password,
  }
}

function sanitizeCompanyRegistrationPayload(
  payload: CompanyRegistrationPayload,
): CompanyRegistrationPayload {
  // Whitelist explicite (AS-ENT00 : aucun champ privilégié n'est transmis).
  return {
    email: normalizeEmail(payload.email),
    first_name: payload.first_name.trim(),
    last_name: payload.last_name.trim(),
    password: payload.password,
    company_name: payload.company_name.trim(),
    company_sector: payload.company_sector.trim(),
    company_city: payload.company_city.trim(),
    company_legal_form: payload.company_legal_form,
    company_ice: payload.company_ice.trim(),
    company_if: payload.company_if.trim(),
    company_rc: payload.company_rc.trim(),
    company_address: payload.company_address.trim(),
  }
}

export function createAuthService(deps: AuthServiceDeps = {}): AuthService {
  const config = deps.config ?? getAppConfig()
  const httpClient = deps.httpClient ?? createHttpClient(config.apiBaseUrl)
  const mockDriver = deps.mockDriver ?? createAuthMockDriver()
  const expiredListeners = new Set<() => void>()

  function notifySessionExpired() {
    for (const listener of expiredListeners) {
      listener()
    }
  }

  async function requestUser(path: '/me' | '/student/me', signal?: AbortSignal) {
    if (config.useMocks) {
      const user = await mockDriver.getMe()
      if (path === '/student/me' && user.role !== 'etudiant') {
        throw new ApiClientError({
          status: 403,
          code: 'ROLE_FORBIDDEN',
          message: 'Action non autorisée pour ce compte.',
        })
      }
      return user
    }
    return httpClient.request<AuthenticatedUser>({
      method: 'GET',
      path,
      ...(signal ? { signal } : {}),
    })
  }

  async function requestAuthenticatedUser(path: '/me' | '/student/me', signal?: AbortSignal) {
    try {
      return await requestUser(path, signal)
    } catch (error) {
      if (!signal?.aborted && error instanceof ApiClientError && error.status === 401) {
        notifySessionExpired()
      }
      throw error
    }
  }

  return {
    async registerStudent(
      payload: StudentRegistrationPayload,
    ): Promise<StudentRegistrationResponse> {
      const sanitized = sanitizeRegistrationPayload(payload)
      if (config.useMocks) {
        return mockDriver.registerStudent(sanitized)
      }
      return httpClient.request<StudentRegistrationResponse>({
        method: 'POST',
        path: '/auth/register/student',
        body: sanitized,
      })
    },

    async confirmStudentEmail(token: string): Promise<void> {
      const payload: EmailConfirmationPayload = { token }
      if (config.useMocks) {
        return mockDriver.confirmStudentEmail(token)
      }
      await httpClient.request<void>({
        method: 'POST',
        path: '/auth/register/student/confirm',
        body: payload,
      })
    },

    async registerCompany(
      payload: CompanyRegistrationPayload,
    ): Promise<StudentRegistrationResponse> {
      const sanitized = sanitizeCompanyRegistrationPayload(payload)
      if (config.useMocks) {
        return mockDriver.registerCompany(sanitized)
      }
      return httpClient.request<StudentRegistrationResponse>({
        method: 'POST',
        path: '/auth/register/company',
        body: sanitized,
      })
    },

    async confirmCompanyEmail(token: string): Promise<void> {
      const payload: EmailConfirmationPayload = { token }
      if (config.useMocks) {
        return mockDriver.confirmCompanyEmail(token)
      }
      await httpClient.request<void>({
        method: 'POST',
        path: '/auth/register/company/confirm',
        body: payload,
      })
    },

    async login(email: string, password: string): Promise<AuthenticatedUser> {
      const payload: LoginPayload = {
        email: normalizeEmail(email),
        password,
      }
      if (config.useMocks) {
        return mockDriver.login(payload)
      }
      return httpClient.request<AuthenticatedUser>({
        method: 'POST',
        path: '/auth/login',
        body: payload,
      })
    },

    getMe: (signal) => requestAuthenticatedUser('/me', signal),

    getStudentProfile: (signal) => requestAuthenticatedUser('/student/me', signal),

    async restoreSession(signal?: AbortSignal): Promise<AuthenticatedUser | null> {
      try {
        return await requestUser('/me', signal)
      } catch {
        return null
      }
    },

    async logout(): Promise<void> {
      try {
        if (config.useMocks) {
          await mockDriver.logout()
        } else {
          await httpClient.request<void>({
            method: 'POST',
            path: '/auth/logout',
          })
        }
      } catch (error) {
        // Si la session était déjà expirée côté serveur (401), la déconnexion locale reste valide.
        if (!(error instanceof ApiClientError && error.status === 401)) {
          throw error
        }
      }
    },

    subscribeSessionExpired(listener: () => void): () => void {
      expiredListeners.add(listener)
      return () => {
        expiredListeners.delete(listener)
      }
    },
  }
}

export const authService: AuthService = createAuthService()
