import { getAppConfig, type AppConfig } from '../config/env.ts'
import type {
  AuthenticatedUser,
  MfaConfirmResult,
  MfaSetupResult,
  MfaStatus,
  MfaVerifyResult,
  PasswordChangePayload,
  PasswordResetConfirmPayload,
  ProfileUpdatePayload,
  StudentRegistrationResponse,
  UserProfile,
} from '../types/auth.ts'
import { normalizeEmail } from '../validation/authValidation.ts'
import { createHttpClient, type HttpClient } from './httpClient.ts'

export interface AccountService {
  getProfile(signal?: AbortSignal): Promise<UserProfile>
  updateProfile(payload: ProfileUpdatePayload): Promise<UserProfile>
  changePassword(payload: PasswordChangePayload): Promise<void>
  requestPasswordReset(email: string): Promise<StudentRegistrationResponse>
  confirmPasswordReset(payload: PasswordResetConfirmPayload): Promise<void>
  getMfaStatus(signal?: AbortSignal): Promise<MfaStatus>
  setupMfa(): Promise<MfaSetupResult>
  confirmMfa(code: string): Promise<MfaConfirmResult>
  verifyMfa(code: string): Promise<MfaVerifyResult>
  getSupervisorProfile(signal?: AbortSignal): Promise<AuthenticatedUser>
}

export interface AccountServiceDeps {
  readonly config?: AppConfig
  readonly httpClient?: HttpClient
}

export function createAccountService(deps: AccountServiceDeps = {}): AccountService {
  const config = deps.config ?? getAppConfig()
  const httpClient = deps.httpClient ?? createHttpClient(config.apiBaseUrl)

  return {
    getProfile(signal?: AbortSignal) {
      return httpClient.request<UserProfile>({
        method: 'GET',
        path: '/me/profile',
        ...(signal ? { signal } : {}),
      })
    },

    updateProfile(payload: ProfileUpdatePayload) {
      // Liste blanche stricte (AS-ADM03 / F03) : seuls nom et prénom sont transmis.
      const sanitized: ProfileUpdatePayload = {
        first_name: payload.first_name.trim(),
        last_name: payload.last_name.trim(),
      }
      return httpClient.request<UserProfile>({
        method: 'PATCH',
        path: '/me/profile',
        body: sanitized,
      })
    },

    async changePassword(payload: PasswordChangePayload) {
      const sanitized: PasswordChangePayload = {
        current_password: payload.current_password,
        new_password: payload.new_password,
      }
      await httpClient.request<void>({
        method: 'POST',
        path: '/me/password',
        body: sanitized,
      })
    },

    requestPasswordReset(email: string) {
      return httpClient.request<StudentRegistrationResponse>({
        method: 'POST',
        path: '/auth/password-reset/request',
        body: { email: normalizeEmail(email) },
      })
    },

    async confirmPasswordReset(payload: PasswordResetConfirmPayload) {
      const sanitized: PasswordResetConfirmPayload = {
        token: payload.token,
        new_password: payload.new_password,
      }
      await httpClient.request<void>({
        method: 'POST',
        path: '/auth/password-reset/confirm',
        body: sanitized,
      })
    },

    getMfaStatus(signal?: AbortSignal) {
      return httpClient.request<MfaStatus>({
        method: 'GET',
        path: '/auth/mfa/status',
        ...(signal ? { signal } : {}),
      })
    },

    setupMfa() {
      return httpClient.request<MfaSetupResult>({
        method: 'POST',
        path: '/auth/mfa/setup',
        body: {},
      })
    },

    confirmMfa(code: string) {
      return httpClient.request<MfaConfirmResult>({
        method: 'POST',
        path: '/auth/mfa/confirm',
        body: { code: code.trim() },
      })
    },

    verifyMfa(code: string) {
      return httpClient.request<MfaVerifyResult>({
        method: 'POST',
        path: '/auth/mfa/verify',
        body: { code: code.trim() },
      })
    },

    getSupervisorProfile(signal?: AbortSignal) {
      return httpClient.request<AuthenticatedUser>({
        method: 'GET',
        path: '/supervisor/me',
        ...(signal ? { signal } : {}),
      })
    },
  }
}

export const accountService: AccountService = createAccountService()
