import { ApiClientError, type ApiErrorCode, type FieldErrorMap } from '../types/auth.ts'

export interface HttpRequestOptions {
  readonly method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'
  readonly path: string
  readonly body?: unknown
  readonly accessToken?: string | null
  readonly signal?: AbortSignal
}

export interface HttpClient {
  request<T>(options: HttpRequestOptions): Promise<T>
}

interface RawApiErrorBody {
  readonly code?: unknown
  readonly detail?: unknown
  readonly message?: unknown
  readonly details?: unknown
}

function parseRetryAfter(headerValue: string | null): number | undefined {
  if (!headerValue) {
    return undefined
  }
  const parsed = Number.parseInt(headerValue, 10)
  return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined
}

function mapStatusToDefaultCode(status: number): ApiErrorCode {
  switch (status) {
    case 401:
      return 'INVALID_CREDENTIALS'
    case 403:
      return 'FORBIDDEN'
    case 404:
      return 'NOT_FOUND'
    case 422:
    case 400:
      return 'VALIDATION_ERROR'
    case 429:
      return 'RATE_LIMITED'
    default:
      return 'UNKNOWN_ERROR'
  }
}

function parseErrorCode(rawCode: unknown, status: number): ApiErrorCode {
  const knownCodes: ReadonlySet<string> = new Set<ApiErrorCode>([
    'INVALID_CREDENTIALS',
    'ACCOUNT_NOT_ACTIVE',
    'VALIDATION_ERROR',
    'RATE_LIMITED',
    'TOO_MANY_ATTEMPTS',
    'TOKEN_INVALID_OR_EXPIRED',
    'FORBIDDEN',
    'NOT_FOUND',
    'NETWORK_ERROR',
    'UNKNOWN_ERROR',
  ])

  if (typeof rawCode === 'string' && knownCodes.has(rawCode)) {
    return rawCode as ApiErrorCode
  }
  return mapStatusToDefaultCode(status)
}

function extractFieldErrors(details: unknown): FieldErrorMap {
  if (!details || typeof details !== 'object' || Array.isArray(details)) {
    return {}
  }
  const result: Record<string, string[]> = {}
  for (const [key, value] of Object.entries(details)) {
    if (typeof value === 'string') {
      result[key] = [value]
    } else if (Array.isArray(value)) {
      const messages = value.filter((item): item is string => typeof item === 'string')
      if (messages.length > 0) {
        result[key] = messages
      }
    }
  }
  return result
}

function extractErrorMessage(
  status: number,
  code: ApiErrorCode,
  body: RawApiErrorBody | null,
  retryAfter?: number,
): string {
  if (status === 429 || code === 'RATE_LIMITED' || code === 'TOO_MANY_ATTEMPTS') {
    return retryAfter
      ? `Trop de tentatives de connexion. Veuillez réessayer dans ${retryAfter} secondes.`
      : 'Trop de tentatives de connexion. Veuillez patienter avant de réessayer.'
  }
  if (code === 'ACCOUNT_NOT_ACTIVE') {
    return 'Votre compte est désactivé ou en attente d’activation. Contactez l’administration.'
  }
  if (code === 'INVALID_CREDENTIALS') {
    return 'Identifiants invalides. Vérifiez votre adresse e-mail et votre mot de passe.'
  }
  if (code === 'TOKEN_INVALID_OR_EXPIRED') {
    return 'Votre session a expiré. Veuillez vous reconnecter.'
  }
  if (body && typeof body.detail === 'string' && body.detail.trim()) {
    return body.detail
  }
  if (body && typeof body.message === 'string' && body.message.trim()) {
    return body.message
  }
  if (status === 401) {
    return 'Authentification requise. Veuillez vous reconnecter.'
  }
  if (status === 403) {
    return 'Accès refusé pour ce compte.'
  }
  if (status === 422 || status === 400) {
    return 'Certains champs sont invalides. Veuillez vérifier votre saisie.'
  }
  return 'Une erreur est survenue lors de la communication avec le serveur.'
}

async function parseJsonSafely(response: Response): Promise<RawApiErrorBody | null> {
  const contentType = response.headers.get('content-type') ?? ''
  if (!contentType.includes('application/json')) {
    return null
  }
  try {
    const parsed: unknown = await response.json()
    return parsed && typeof parsed === 'object' ? (parsed as RawApiErrorBody) : null
  } catch {
    return null
  }
}

export function createHttpClient(
  baseUrl: string,
  fetchImpl: typeof fetch = globalThis.fetch.bind(globalThis),
): HttpClient {
  return {
    async request<T>(options: HttpRequestOptions): Promise<T> {
      const headers: Record<string, string> = {
        Accept: 'application/json',
      }
      if (options.body !== undefined) {
        headers['Content-Type'] = 'application/json'
      }
      if (options.accessToken) {
        headers.Authorization = `Bearer ${options.accessToken}`
      }

      const init: RequestInit = {
        method: options.method,
        headers,
        credentials: 'include',
      }
      if (options.body !== undefined) {
        init.body = JSON.stringify(options.body)
      }
      if (options.signal !== undefined) {
        init.signal = options.signal
      }

      let response: Response
      try {
        response = await fetchImpl(`${baseUrl}${options.path}`, init)
      } catch {
        throw new ApiClientError({
          status: 0,
          code: 'NETWORK_ERROR',
          message: 'Impossible de joindre le serveur. Vérifiez votre connexion.',
        })
      }

      if (!response.ok) {
        const body = await parseJsonSafely(response)
        const code = parseErrorCode(body?.code, response.status)
        const retryAfter = parseRetryAfter(response.headers.get('retry-after'))
        throw new ApiClientError({
          status: response.status,
          code,
          message: extractErrorMessage(response.status, code, body, retryAfter),
          fieldErrors: extractFieldErrors(body?.details),
          ...(retryAfter !== undefined ? { retryAfterSeconds: retryAfter } : {}),
        })
      }

      if (response.status === 204) {
        return undefined as T
      }

      const text = await response.text()
      if (!text) {
        return undefined as T
      }
      return JSON.parse(text) as T
    },
  }
}
