import { getAppConfig, type AppConfig } from '../config/env.ts'
import { createAuthMockDriver, type AuthMockDriver } from '../mocks/authMock.ts'
import {
  ApiClientError,
  type AuthenticatedUser,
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
  login(email: string, password: string): Promise<AuthenticatedUser>
  getMe(signal?: AbortSignal): Promise<AuthenticatedUser>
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

    async getMe(signal?: AbortSignal): Promise<AuthenticatedUser> {
      try {
        if (config.useMocks) {
          return await mockDriver.getMe()
        }
        return await httpClient.request<AuthenticatedUser>({
          method: 'GET',
          path: '/me',
          ...(signal ? { signal } : {}),
        })
      } catch (error) {
        if (error instanceof ApiClientError && error.status === 401) {
          notifySessionExpired()
        }
        throw error
      }
    },

    async restoreSession(signal?: AbortSignal): Promise<AuthenticatedUser | null> {
      try {
        if (config.useMocks) {
          return await mockDriver.getMe()
        }
        return await httpClient.request<AuthenticatedUser>({
          method: 'GET',
          path: '/me',
          ...(signal ? { signal } : {}),
        })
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
