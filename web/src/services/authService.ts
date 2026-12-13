import { createTokenStore, type TokenStore } from '../auth/tokenStore.ts'
import { getAppConfig, type AppConfig } from '../config/env.ts'
import { createAuthMockDriver, type AuthMockDriver } from '../mocks/authMock.ts'
import {
  ApiClientError,
  type AuthTokenResponse,
  type AuthenticatedUser,
  type LoginPayload,
} from '../types/auth.ts'
import { normalizeEmail } from '../validation/authValidation.ts'
import { createHttpClient, type HttpClient } from './httpClient.ts'

export interface AuthService {
  login(email: string, password: string): Promise<AuthenticatedUser>
  refresh(): Promise<AuthTokenResponse>
  getMe(): Promise<AuthenticatedUser>
  restoreSession(): Promise<AuthenticatedUser | null>
  logout(): Promise<void>
  getAccessToken(): string | null
  subscribeSessionExpired(listener: () => void): () => void
}

export interface AuthServiceDeps {
  readonly config?: AppConfig
  readonly httpClient?: HttpClient
  readonly tokenStore?: TokenStore
  readonly mockDriver?: AuthMockDriver
}

export function createAuthService(deps: AuthServiceDeps = {}): AuthService {
  const config = deps.config ?? getAppConfig()
  const httpClient = deps.httpClient ?? createHttpClient(config.apiBaseUrl)
  const tokenStore = deps.tokenStore ?? createTokenStore()
  const mockDriver = deps.mockDriver ?? createAuthMockDriver()
  const expiredListeners = new Set<() => void>()
  let refreshPromise: Promise<AuthTokenResponse> | null = null

  function notifySessionExpired() {
    for (const listener of expiredListeners) {
      listener()
    }
  }

  async function executeRefresh(): Promise<AuthTokenResponse> {
    if (refreshPromise) {
      return refreshPromise
    }

    const run = async (): Promise<AuthTokenResponse> => {
      try {
        const tokens = config.useMocks
          ? await mockDriver.refresh()
          : await httpClient.request<AuthTokenResponse>({
              method: 'POST',
              path: '/auth/refresh',
            })
        tokenStore.setAccessToken(tokens.access_token)
        return tokens
      } catch (error) {
        tokenStore.clear()
        throw error
      } finally {
        refreshPromise = null
      }
    }

    refreshPromise = run()
    return refreshPromise
  }

  async function fetchCurrentUser(): Promise<AuthenticatedUser> {
    const token = tokenStore.getAccessToken()
    if (!token) {
      throw new ApiClientError({
        status: 401,
        code: 'TOKEN_INVALID_OR_EXPIRED',
        message: 'Votre session a expiré. Veuillez vous reconnecter.',
      })
    }

    if (config.useMocks) {
      return mockDriver.getMe(token)
    }

    return httpClient.request<AuthenticatedUser>({
      method: 'GET',
      path: '/me',
      accessToken: token,
    })
  }

  async function requestWithTokenRefresh<T>(operation: () => Promise<T>): Promise<T> {
    try {
      return await operation()
    } catch (error) {
      if (error instanceof ApiClientError && error.status === 401) {
        try {
          await executeRefresh()
          return await operation()
        } catch (refreshError) {
          tokenStore.clear()
          notifySessionExpired()
          throw refreshError
        }
      }
      throw error
    }
  }

  return {
    async login(email: string, password: string): Promise<AuthenticatedUser> {
      const payload: LoginPayload = {
        email: normalizeEmail(email),
        password,
        client_type: 'web',
      }

      const tokens = config.useMocks
        ? await mockDriver.login(payload)
        : await httpClient.request<AuthTokenResponse>({
            method: 'POST',
            path: '/auth/login',
            body: payload,
          })

      tokenStore.setAccessToken(tokens.access_token)

      try {
        return await fetchCurrentUser()
      } catch (error) {
        tokenStore.clear()
        throw error
      }
    },

    async refresh(): Promise<AuthTokenResponse> {
      return executeRefresh()
    },

    async getMe(): Promise<AuthenticatedUser> {
      return requestWithTokenRefresh(() => fetchCurrentUser())
    },

    async restoreSession(): Promise<AuthenticatedUser | null> {
      try {
        await executeRefresh()
        return await fetchCurrentUser()
      } catch {
        tokenStore.clear()
        return null
      }
    },

    async logout(): Promise<void> {
      const token = tokenStore.getAccessToken()
      try {
        if (config.useMocks) {
          if (token) {
            await mockDriver.logout(token)
          }
        } else if (token) {
          await httpClient.request<void>({
            method: 'POST',
            path: '/auth/logout',
            accessToken: token,
          })
        }
      } finally {
        tokenStore.clear()
      }
    },

    getAccessToken(): string | null {
      return tokenStore.getAccessToken()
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
