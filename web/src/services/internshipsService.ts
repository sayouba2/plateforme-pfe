import { getAppConfig, type AppConfig } from '../config/env.ts'
import type { CompanyTutor } from '../types/auth.ts'
import type { PaginatedResponse } from '../types/admin.ts'
import type {
  AcademicGradeResult,
  AdminApplication,
  AdminConvention,
  AdminStage,
  AdminStageDetail,
  PersonSummary,
  ReportComment,
  StageReport,
  SupervisorConvention,
  SupervisorEvaluation,
  SupervisorStageDetail,
  SupervisorStageListItem,
} from '../types/internships.ts'
import { createHttpClient, type HttpClient } from './httpClient.ts'

export interface InternshipsService {
  listAdminConventions(
    filters?: { readonly statut?: string; readonly page?: number },
    signal?: AbortSignal,
  ): Promise<PaginatedResponse<AdminConvention>>
  validateConvention(conventionId: number): Promise<AdminConvention>
  rejectConvention(conventionId: number, motif?: string): Promise<AdminConvention>
  listAdminStages(
    filters?: { readonly statut?: string; readonly page?: number },
    signal?: AbortSignal,
  ): Promise<PaginatedResponse<AdminStage>>
  getAdminStage(stageId: number, signal?: AbortSignal): Promise<AdminStageDetail>
  assignSupervisor(stageId: number, encadrantId: number): Promise<AdminStageDetail>
  listActiveSupervisors(signal?: AbortSignal): Promise<PaginatedResponse<PersonSummary>>
  listStageTutors(stageId: number, signal?: AbortSignal): Promise<readonly CompanyTutor[]>
  assignStageTutor(stageId: number, tuteurId: number): Promise<AdminStageDetail>
  listAdminApplications(
    filters?: { readonly statut?: string; readonly page?: number },
    signal?: AbortSignal,
  ): Promise<PaginatedResponse<AdminApplication>>
  cvDownloadUrl(applicationId: number): string
  listSupervisorStages(
    page?: number,
    signal?: AbortSignal,
  ): Promise<PaginatedResponse<SupervisorStageListItem>>
  getSupervisorStage(stageId: number, signal?: AbortSignal): Promise<SupervisorStageDetail>
  getSupervisorStageConvention(
    stageId: number,
    signal?: AbortSignal,
  ): Promise<SupervisorConvention>
  supervisorStageCvUrl(stageId: number): string
  listSupervisorStageReports(
    stageId: number,
    signal?: AbortSignal,
  ): Promise<PaginatedResponse<StageReport>>
  reportDownloadUrl(reportId: number): string
  commentReport(reportId: number, contenu: string): Promise<ReportComment>
  gradeStage(stageId: number, note: string, appreciation?: string): Promise<AcademicGradeResult>
  getSupervisorStageEvaluation(
    stageId: number,
    signal?: AbortSignal,
  ): Promise<SupervisorEvaluation>
}

export interface InternshipsServiceDeps {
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

export function createInternshipsService(
  deps: InternshipsServiceDeps = {},
): InternshipsService {
  const config = deps.config ?? getAppConfig()
  const baseUrl = config.apiBaseUrl.replace(/\/+$/, '')
  const httpClient = deps.httpClient ?? createHttpClient(baseUrl)

  return {
    listAdminConventions(filters = {}, signal?: AbortSignal) {
      const query = buildQuery({ statut: filters.statut, page: filters.page ?? 1 })
      return httpClient.request<PaginatedResponse<AdminConvention>>({
        method: 'GET',
        path: `/admin/conventions${query}`,
        ...(signal ? { signal } : {}),
      })
    },

    validateConvention(conventionId: number) {
      return httpClient.request<AdminConvention>({
        method: 'POST',
        path: `/admin/conventions/${conventionId}/validate`,
        body: { confirmation: true },
      })
    },

    rejectConvention(conventionId: number, motif = '') {
      const cleaned = motif.trim()
      return httpClient.request<AdminConvention>({
        method: 'POST',
        path: `/admin/conventions/${conventionId}/reject`,
        body: cleaned ? { confirmation: true, motif: cleaned } : { confirmation: true },
      })
    },

    listAdminStages(filters = {}, signal?: AbortSignal) {
      const query = buildQuery({ statut: filters.statut, page: filters.page ?? 1 })
      return httpClient.request<PaginatedResponse<AdminStage>>({
        method: 'GET',
        path: `/admin/stages${query}`,
        ...(signal ? { signal } : {}),
      })
    },

    getAdminStage(stageId: number, signal?: AbortSignal) {
      return httpClient.request<AdminStageDetail>({
        method: 'GET',
        path: `/admin/stages/${stageId}`,
        ...(signal ? { signal } : {}),
      })
    },

    assignSupervisor(stageId: number, encadrantId: number) {
      return httpClient.request<AdminStageDetail>({
        method: 'POST',
        path: `/admin/stages/${stageId}/assign-supervisor`,
        body: { encadrant_id: encadrantId, confirmation: true },
      })
    },

    listActiveSupervisors(signal?: AbortSignal) {
      return httpClient.request<PaginatedResponse<PersonSummary>>({
        method: 'GET',
        path: '/admin/supervisors?page_size=100',
        ...(signal ? { signal } : {}),
      })
    },

    async listStageTutors(stageId: number, signal?: AbortSignal) {
      const response = await httpClient.request<{ readonly results: readonly CompanyTutor[] }>({
        method: 'GET',
        path: `/admin/stages/${stageId}/tutors`,
        ...(signal ? { signal } : {}),
      })
      return response.results
    },

    assignStageTutor(stageId: number, tuteurId: number) {
      return httpClient.request<AdminStageDetail>({
        method: 'POST',
        path: `/admin/stages/${stageId}/assign-tutor`,
        body: { tuteur_id: tuteurId, confirmation: true },
      })
    },

    listAdminApplications(filters = {}, signal?: AbortSignal) {
      const query = buildQuery({ statut: filters.statut, page: filters.page ?? 1 })
      return httpClient.request<PaginatedResponse<AdminApplication>>({
        method: 'GET',
        path: `/admin/applications${query}`,
        ...(signal ? { signal } : {}),
      })
    },

    cvDownloadUrl(applicationId: number) {
      return `${baseUrl}/applications/${applicationId}/cv`
    },

    listSupervisorStages(page = 1, signal?: AbortSignal) {
      const query = buildQuery({ page })
      return httpClient.request<PaginatedResponse<SupervisorStageListItem>>({
        method: 'GET',
        path: `/supervisor/stages${query}`,
        ...(signal ? { signal } : {}),
      })
    },

    getSupervisorStage(stageId: number, signal?: AbortSignal) {
      return httpClient.request<SupervisorStageDetail>({
        method: 'GET',
        path: `/supervisor/stages/${stageId}`,
        ...(signal ? { signal } : {}),
      })
    },

    getSupervisorStageConvention(stageId: number, signal?: AbortSignal) {
      return httpClient.request<SupervisorConvention>({
        method: 'GET',
        path: `/supervisor/stages/${stageId}/convention`,
        ...(signal ? { signal } : {}),
      })
    },

    supervisorStageCvUrl(stageId: number) {
      return `${baseUrl}/supervisor/stages/${stageId}/cv`
    },

    listSupervisorStageReports(stageId: number, signal?: AbortSignal) {
      return httpClient.request<PaginatedResponse<StageReport>>({
        method: 'GET',
        path: `/supervisor/stages/${stageId}/reports`,
        ...(signal ? { signal } : {}),
      })
    },

    reportDownloadUrl(reportId: number) {
      return `${baseUrl}/reports/${reportId}/download`
    },

    commentReport(reportId: number, contenu: string) {
      return httpClient.request<ReportComment>({
        method: 'POST',
        path: `/supervisor/reports/${reportId}/comments`,
        body: { contenu },
      })
    },

    gradeStage(stageId: number, note: string, appreciation = '') {
      const cleaned = appreciation.trim()
      return httpClient.request<AcademicGradeResult>({
        method: 'POST',
        path: `/supervisor/stages/${stageId}/grade`,
        body: cleaned ? { note, appreciation: cleaned } : { note },
      })
    },

    getSupervisorStageEvaluation(stageId: number, signal?: AbortSignal) {
      return httpClient.request<SupervisorEvaluation>({
        method: 'GET',
        path: `/supervisor/stages/${stageId}/evaluation`,
        ...(signal ? { signal } : {}),
      })
    },
  }
}

export const internshipsService: InternshipsService = createInternshipsService()
