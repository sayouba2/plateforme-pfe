import { getAppConfig, type AppConfig } from '../config/env.ts'
import type { PaginatedResponse } from '../types/admin.ts'
import type {
  AddRagDocumentPayload,
  RagDocument,
  RagQueryResponse,
} from '../types/assistant.ts'
import { createHttpClient, type HttpClient } from './httpClient.ts'

export const RAG_MAX_QUESTION_LENGTH = 500

export interface AssistantService {
  listDocuments(page?: number, signal?: AbortSignal): Promise<PaginatedResponse<RagDocument>>
  addDocument(payload: AddRagDocumentPayload): Promise<RagDocument>
  updateDocumentRoles(documentId: number, roles_autorises: readonly string[]): Promise<RagDocument>
  withdrawDocument(documentId: number): Promise<RagDocument>
  query(question: string): Promise<RagQueryResponse>
}

export interface AssistantServiceDeps {
  readonly config?: AppConfig
  readonly httpClient?: HttpClient
}

export function createAssistantService(deps: AssistantServiceDeps = {}): AssistantService {
  const config = deps.config ?? getAppConfig()
  const httpClient = deps.httpClient ?? createHttpClient(config.apiBaseUrl)

  return {
    listDocuments(page = 1, signal?: AbortSignal) {
      return httpClient.request<PaginatedResponse<RagDocument>>({
        method: 'GET',
        path: `/admin/assistant/documents?page=${page}`,
        ...(signal ? { signal } : {}),
      })
    },

    addDocument(payload: AddRagDocumentPayload) {
      return httpClient.request<RagDocument>({
        method: 'POST',
        path: '/admin/assistant/documents',
        body: {
          titre: payload.titre.trim(),
          contenu: payload.contenu,
          source_format: payload.source_format,
          roles_autorises: [...payload.roles_autorises],
          attestation_sans_donnees_personnelles: payload.attestation_sans_donnees_personnelles,
        },
      })
    },

    updateDocumentRoles(documentId: number, roles_autorises: readonly string[]) {
      return httpClient.request<RagDocument>({
        method: 'PATCH',
        path: `/admin/assistant/documents/${documentId}/roles`,
        body: { roles_autorises: [...roles_autorises], confirmation: true },
      })
    },

    withdrawDocument(documentId: number) {
      return httpClient.request<RagDocument>({
        method: 'POST',
        path: `/admin/assistant/documents/${documentId}/withdraw`,
        body: { confirmation: true },
      })
    },

    query(question: string) {
      return httpClient.request<RagQueryResponse>({
        method: 'POST',
        path: '/assistant/query',
        body: { question: question.trim() },
      })
    },
  }
}

export const assistantService: AssistantService = createAssistantService()
