import { getAppConfig, type AppConfig } from '../config/env.ts'
import type { PaginatedResponse } from '../types/admin.ts'
import type {
  AdminApplication,
  AdminConvention,
  AdminStage,
  CandidateAiScoreResult,
  ReportComment,
  StageReport,
  StudentApplication,
  StudentEvaluation,
  StudentRecommendationsResult,
  StudentStage,
  SupervisorEvaluation,
  SupervisorStageDetail,
} from '../types/internships.ts'
import { createHttpClient, type HttpClient } from './httpClient.ts'

export interface RecruitmentService {
  // Entreprise : candidatures par offre, étapes, score OpenAI, conventions et tuteurs
  listOfferApplications(
    offerId: number,
    page?: number,
    signal?: AbortSignal,
  ): Promise<PaginatedResponse<AdminApplication>>
  advanceApplication(
    applicationId: number,
    targetStatus: 'preselectionnee' | 'entretien',
    note?: string,
  ): Promise<AdminApplication>
  acceptApplication(applicationId: number, note?: string): Promise<AdminApplication>
  rejectApplication(applicationId: number, note?: string): Promise<AdminApplication>
  computeCandidateAiScore(applicationId: number): Promise<CandidateAiScoreResult>
  listCompanyConventions(
    page?: number,
    signal?: AbortSignal,
  ): Promise<PaginatedResponse<AdminConvention>>
  approveConvention(conventionId: number): Promise<AdminConvention>
  listCompanyStages(page?: number, signal?: AbortSignal): Promise<PaginatedResponse<AdminStage>>
  assignStageTutor(stageId: number, tutorId: number): Promise<AdminStage>
  cvDownloadUrl(applicationId: number): string

  // Étudiant : candidatures, suivi, suggestions OpenAI, stage et rapports
  applyToOffer(
    offerId: number,
    cvFile: File,
    messageMotivation?: string,
  ): Promise<StudentApplication>
  listMyApplications(
    page?: number,
    signal?: AbortSignal,
  ): Promise<PaginatedResponse<StudentApplication>>
  withdrawApplication(applicationId: number): Promise<StudentApplication>
  getOfferRecommendations(): Promise<StudentRecommendationsResult>
  listMyStages(signal?: AbortSignal): Promise<PaginatedResponse<StudentStage>>
  listMyStageReports(stageId: number, signal?: AbortSignal): Promise<readonly StageReport[]>
  uploadStageReport(
    stageId: number,
    typeRapport: 'avancement' | 'final',
    file: File,
    titre?: string,
  ): Promise<StageReport>
  getMyStageEvaluation(stageId: number, signal?: AbortSignal): Promise<StudentEvaluation>
  reportDownloadUrl(reportId: number): string

  // Tuteur entreprise : suivi stagiaires, commentaires, évaluation entreprise
  listTutorStages(
    page?: number,
    signal?: AbortSignal,
  ): Promise<PaginatedResponse<SupervisorStageDetail>>
  listTutorStageReports(stageId: number, signal?: AbortSignal): Promise<readonly StageReport[]>
  commentTutorReport(reportId: number, contenu: string): Promise<ReportComment>
  getTutorStageEvaluation(stageId: number, signal?: AbortSignal): Promise<SupervisorEvaluation>
  submitTutorEvaluation(
    stageId: number,
    note: string,
    appreciation?: string,
  ): Promise<SupervisorEvaluation>
}

export interface RecruitmentServiceDeps {
  readonly config?: AppConfig
  readonly httpClient?: HttpClient
}

function trimTrailingSlashes(url: string): string {
  let end = url.length
  while (end > 0 && url.charCodeAt(end - 1) === 47) {
    end -= 1
  }
  return url.slice(0, end)
}

export function createRecruitmentService(
  deps: RecruitmentServiceDeps = {},
): RecruitmentService {
  const config = deps.config ?? getAppConfig()
  const baseUrl = trimTrailingSlashes(config.apiBaseUrl)
  const httpClient = deps.httpClient ?? createHttpClient(baseUrl)

  return {
    listOfferApplications(offerId: number, page = 1, signal?: AbortSignal) {
      return httpClient.request<PaginatedResponse<AdminApplication>>({
        method: 'GET',
        path: `/company/offers/${offerId}/applications?page=${page}`,
        ...(signal ? { signal } : {}),
      })
    },

    advanceApplication(
      applicationId: number,
      targetStatus: 'preselectionnee' | 'entretien',
      note = '',
    ) {
      const cleaned = note.trim()
      return httpClient.request<AdminApplication>({
        method: 'POST',
        path: `/company/applications/${applicationId}/advance`,
        body: cleaned
          ? { target_status: targetStatus, note: cleaned }
          : { target_status: targetStatus },
      })
    },

    acceptApplication(applicationId: number, note = '') {
      const cleaned = note.trim()
      return httpClient.request<AdminApplication>({
        method: 'POST',
        path: `/company/applications/${applicationId}/accept`,
        body: cleaned ? { note: cleaned } : {},
      })
    },

    rejectApplication(applicationId: number, note = '') {
      const cleaned = note.trim()
      return httpClient.request<AdminApplication>({
        method: 'POST',
        path: `/company/applications/${applicationId}/reject`,
        body: cleaned ? { note: cleaned } : {},
      })
    },

    computeCandidateAiScore(applicationId: number) {
      return httpClient.request<CandidateAiScoreResult>({
        method: 'POST',
        path: `/company/applications/${applicationId}/ai-score`,
        body: {},
      })
    },

    listCompanyConventions(page = 1, signal?: AbortSignal) {
      return httpClient.request<PaginatedResponse<AdminConvention>>({
        method: 'GET',
        path: `/company/conventions?page=${page}`,
        ...(signal ? { signal } : {}),
      })
    },

    approveConvention(conventionId: number) {
      return httpClient.request<AdminConvention>({
        method: 'POST',
        path: `/company/conventions/${conventionId}/approve`,
        body: {},
      })
    },

    listCompanyStages(page = 1, signal?: AbortSignal) {
      return httpClient.request<PaginatedResponse<AdminStage>>({
        method: 'GET',
        path: `/company/stages?page=${page}`,
        ...(signal ? { signal } : {}),
      })
    },

    assignStageTutor(stageId: number, tutorId: number) {
      return httpClient.request<AdminStage>({
        method: 'POST',
        path: `/company/stages/${stageId}/assign-tutor`,
        body: { tuteur_id: tutorId },
      })
    },

    cvDownloadUrl(applicationId: number) {
      return `${baseUrl}/applications/${applicationId}/cv`
    },

    applyToOffer(offerId: number, cvFile: File, messageMotivation = '') {
      const form = new FormData()
      form.append('cv', cvFile)
      const cleaned = messageMotivation.trim()
      if (cleaned) {
        form.append('message_motivation', cleaned)
      }
      return httpClient.request<StudentApplication>({
        method: 'POST',
        path: `/offers/${offerId}/apply`,
        body: form,
      })
    },

    listMyApplications(page = 1, signal?: AbortSignal) {
      return httpClient.request<PaginatedResponse<StudentApplication>>({
        method: 'GET',
        path: `/applications?page=${page}`,
        ...(signal ? { signal } : {}),
      })
    },

    withdrawApplication(applicationId: number) {
      return httpClient.request<StudentApplication>({
        method: 'POST',
        path: `/applications/${applicationId}/withdraw`,
        body: {},
      })
    },

    getOfferRecommendations() {
      return httpClient.request<StudentRecommendationsResult>({
        method: 'POST',
        path: '/student/offers/recommendations',
        body: {},
      })
    },

    listMyStages(signal?: AbortSignal) {
      return httpClient.request<PaginatedResponse<StudentStage>>({
        method: 'GET',
        path: '/my-stages',
        ...(signal ? { signal } : {}),
      })
    },

    listMyStageReports(stageId: number, signal?: AbortSignal) {
      return httpClient.request<readonly StageReport[]>({
        method: 'GET',
        path: `/stages/${stageId}/reports`,
        ...(signal ? { signal } : {}),
      })
    },

    uploadStageReport(
      stageId: number,
      typeRapport: 'avancement' | 'final',
      file: File,
      titre = '',
    ) {
      const form = new FormData()
      form.append('type_rapport', typeRapport)
      form.append('fichier', file)
      const cleaned = titre.trim()
      if (cleaned) {
        form.append('titre', cleaned)
      }
      return httpClient.request<StageReport>({
        method: 'POST',
        path: `/stages/${stageId}/reports`,
        body: form,
      })
    },

    getMyStageEvaluation(stageId: number, signal?: AbortSignal) {
      return httpClient.request<StudentEvaluation>({
        method: 'GET',
        path: `/stages/${stageId}/evaluation`,
        ...(signal ? { signal } : {}),
      })
    },

    reportDownloadUrl(reportId: number) {
      return `${baseUrl}/reports/${reportId}/download`
    },

    listTutorStages(page = 1, signal?: AbortSignal) {
      return httpClient.request<PaginatedResponse<SupervisorStageDetail>>({
        method: 'GET',
        path: `/tutor/stages?page=${page}`,
        ...(signal ? { signal } : {}),
      })
    },

    listTutorStageReports(stageId: number, signal?: AbortSignal) {
      return httpClient.request<readonly StageReport[]>({
        method: 'GET',
        path: `/tutor/stages/${stageId}/reports`,
        ...(signal ? { signal } : {}),
      })
    },

    commentTutorReport(reportId: number, contenu: string) {
      return httpClient.request<ReportComment>({
        method: 'POST',
        path: `/tutor/reports/${reportId}/comments`,
        body: { contenu: contenu.trim() },
      })
    },

    getTutorStageEvaluation(stageId: number, signal?: AbortSignal) {
      return httpClient.request<SupervisorEvaluation>({
        method: 'GET',
        path: `/tutor/stages/${stageId}/evaluation`,
        ...(signal ? { signal } : {}),
      })
    },

    submitTutorEvaluation(stageId: number, note: string, appreciation = '') {
      const cleaned = appreciation.trim()
      return httpClient.request<SupervisorEvaluation>({
        method: 'POST',
        path: `/tutor/stages/${stageId}/evaluation`,
        body: cleaned ? { note, appreciation: cleaned } : { note },
      })
    },
  }
}

export const recruitmentService: RecruitmentService = createRecruitmentService()
