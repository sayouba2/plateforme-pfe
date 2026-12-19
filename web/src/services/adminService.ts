import { getAppConfig, type AppConfig } from '../config/env.ts'
import type {
  AdminPasswordResetResult,
  AdminUserAccount,
  AdminUserFilters,
  AuditEvent,
  AuditLogFilters,
  CreateAdminCompanyPayload,
  CreateStudentPayload,
  CreateSupervisorPayload,
  PaginatedResponse,
  PendingCompanyAccount,
} from '../types/admin.ts'
import { createHttpClient, type HttpClient } from './httpClient.ts'

export interface AdminService {
  listPendingCompanyAccounts(
    page?: number,
    signal?: AbortSignal,
  ): Promise<PaginatedResponse<PendingCompanyAccount>>
  validateCompanyAccount(accountId: number): Promise<PendingCompanyAccount>
  listUsers(
    filters?: AdminUserFilters,
    signal?: AbortSignal,
  ): Promise<PaginatedResponse<AdminUserAccount>>
  deactivateUser(userId: number): Promise<AdminUserAccount>
  reactivateUser(userId: number): Promise<AdminUserAccount>
  initiateUserPasswordReset(userId: number): Promise<AdminPasswordResetResult>
  createSupervisor(payload: CreateSupervisorPayload): Promise<AdminUserAccount>
  createStudent(payload: CreateStudentPayload): Promise<AdminUserAccount>
  createCompany(payload: CreateAdminCompanyPayload): Promise<AdminUserAccount>
  listAuditLogs(
    filters?: AuditLogFilters,
    signal?: AbortSignal,
  ): Promise<PaginatedResponse<AuditEvent>>
}

export interface AdminServiceDeps {
  readonly config?: AppConfig
  readonly httpClient?: HttpClient
}

function buildQuery(params: Record<string, string | number | undefined>): string {
  const search = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && String(value).trim() !== '') {
      search.set(key, String(value).trim())
    }
  }
  const encoded = search.toString()
  return encoded ? `?${encoded}` : ''
}

export function createAdminService(deps: AdminServiceDeps = {}): AdminService {
  const config = deps.config ?? getAppConfig()
  const httpClient = deps.httpClient ?? createHttpClient(config.apiBaseUrl)

  return {
    listPendingCompanyAccounts(page = 1, signal?: AbortSignal) {
      const query = buildQuery({ page })
      return httpClient.request<PaginatedResponse<PendingCompanyAccount>>({
        method: 'GET',
        path: `/admin/company-accounts/pending${query}`,
        ...(signal ? { signal } : {}),
      })
    },

    validateCompanyAccount(accountId: number) {
      return httpClient.request<PendingCompanyAccount>({
        method: 'POST',
        path: `/admin/company-accounts/${accountId}/validate`,
        body: { confirmation: true },
      })
    },

    listUsers(filters: AdminUserFilters = {}, signal?: AbortSignal) {
      const query = buildQuery({
        role: filters.role,
        is_active: filters.is_active || undefined,
        q: filters.q,
        page: filters.page ?? 1,
      })
      return httpClient.request<PaginatedResponse<AdminUserAccount>>({
        method: 'GET',
        path: `/admin/users${query}`,
        ...(signal ? { signal } : {}),
      })
    },

    deactivateUser(userId: number) {
      return httpClient.request<AdminUserAccount>({
        method: 'POST',
        path: `/admin/users/${userId}/deactivate`,
        body: { confirmation: true },
      })
    },

    reactivateUser(userId: number) {
      return httpClient.request<AdminUserAccount>({
        method: 'POST',
        path: `/admin/users/${userId}/reactivate`,
        body: { confirmation: true },
      })
    },

    initiateUserPasswordReset(userId: number) {
      return httpClient.request<AdminPasswordResetResult>({
        method: 'POST',
        path: `/admin/users/${userId}/password-reset`,
        body: { confirmation: true },
      })
    },

    createSupervisor(payload: CreateSupervisorPayload) {
      return httpClient.request<AdminUserAccount>({
        method: 'POST',
        path: '/admin/supervisors',
        body: payload,
      })
    },

    createStudent(payload: CreateStudentPayload) {
      return httpClient.request<AdminUserAccount>({
        method: 'POST',
        path: '/admin/students',
        body: payload,
      })
    },

    createCompany(payload: CreateAdminCompanyPayload) {
      return httpClient.request<AdminUserAccount>({
        method: 'POST',
        path: '/admin/companies',
        body: payload,
      })
    },

    listAuditLogs(filters: AuditLogFilters = {}, signal?: AbortSignal) {
      const query = buildQuery({
        action: filters.action,
        resultat: filters.resultat,
        acteur_id: filters.acteur_id,
        date_debut: filters.date_debut,
        date_fin: filters.date_fin,
        page: filters.page ?? 1,
      })
      return httpClient.request<PaginatedResponse<AuditEvent>>({
        method: 'GET',
        path: `/admin/audit-logs${query}`,
        ...(signal ? { signal } : {}),
      })
    },
  }
}

export const adminService: AdminService = createAdminService()
