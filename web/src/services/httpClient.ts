import { ApiClientError, type ApiErrorCode, type FieldErrorMap } from '../types/auth.ts'

export interface HttpRequestOptions {
  readonly method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'
  readonly path: string
  readonly body?: unknown
  readonly signal?: AbortSignal
}

export interface HttpClient {
  request<T>(options: HttpRequestOptions): Promise<T>
}

export interface HttpClientOptions {
  readonly fetchImpl?: typeof fetch
  readonly getCookieString?: () => string
  readonly origin?: string
}

interface RawApiErrorBody {
  readonly code?: unknown
  readonly detail?: unknown
  readonly errors?: unknown
}

const KNOWN_CODES: ReadonlySet<string> = new Set<ApiErrorCode>([
  'MALFORMED_REQUEST',
  'VALIDATION_ERROR',
  'CONFIRMATION_LINK_INVALID',
  'INVALID_CREDENTIALS',
  'ACCOUNT_NOT_ACTIVE',
  'NOT_AUTHENTICATED',
  'ROLE_FORBIDDEN',
  'CSRF_FAILED',
  'UNSUPPORTED_MEDIA_TYPE',
  'NOT_ACCEPTABLE',
  'COMPANY_VALIDATION_NOT_ELIGIBLE',
  'EMAIL_NOT_VERIFIED',
  'ALREADY_VALIDATED',
  'MFA_REQUIRED',
  'MFA_CODE_INVALID',
  'MFA_ALREADY_ACTIVE',
  'MFA_NOT_CONFIGURED',
  'INVALID_CURRENT_PASSWORD',
  'RESET_LINK_INVALID',
  'CANNOT_DEACTIVATE_SELF',
  'LAST_ADMIN_PROTECTED',
  'TECHNICAL_ACCOUNT_PROTECTED',
  'ACCOUNT_ALREADY_INACTIVE',
  'THROTTLED',
  'NOT_FOUND',
  'INVALID_STATE',
  'APPLICATION_ALREADY_EXISTS',
  'MAX_ACTIVE_APPLICATIONS',
  'INVALID_CV_FILE',
  'INVALID_REPORT_FILE',
  'OPENAI_NOT_CONFIGURED',
  'ASSISTANT_UNAVAILABLE',
  'ASSISTANT_TIMEOUT',
  'ASSISTANT_BUSY',
  'PROFILE_INCOMPLETE',
  'INVALID_TUTOR_TARGET',
  'TUTOR_EMAIL_ALREADY_USED',
  'SUPERVISOR_EMAIL_ALREADY_USED',
  'ACCOUNT_EMAIL_ALREADY_USED',
  'ACCOUNT_ALREADY_ACTIVE',
  'NETWORK_ERROR',
  'UNKNOWN_ERROR',
])

function parseRetryAfter(headerValue: string | null): number | undefined {
  if (!headerValue) {
    return undefined
  }
  const parsed = Number.parseInt(headerValue, 10)
  return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined
}

function mapStatusToDefaultCode(status: number): ApiErrorCode {
  switch (status) {
    case 400:
      return 'MALFORMED_REQUEST'
    case 401:
      return 'NOT_AUTHENTICATED'
    case 403:
      return 'ROLE_FORBIDDEN'
    case 415:
      return 'UNSUPPORTED_MEDIA_TYPE'
    case 422:
      return 'VALIDATION_ERROR'
    case 429:
      return 'THROTTLED'
    default:
      return 'UNKNOWN_ERROR'
  }
}

function parseErrorCode(rawCode: unknown, status: number): ApiErrorCode {
  if (typeof rawCode === 'string' && KNOWN_CODES.has(rawCode)) {
    return rawCode as ApiErrorCode
  }
  return mapStatusToDefaultCode(status)
}

function extractFieldErrors(rawErrors: unknown): FieldErrorMap {
  if (!rawErrors || typeof rawErrors !== 'object' || Array.isArray(rawErrors)) {
    return {}
  }
  const result: Record<string, string[]> = {}
  for (const [key, value] of Object.entries(rawErrors)) {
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
  if (status === 429 || code === 'THROTTLED') {
    return retryAfter
      ? `Trop de demandes. Veuillez réessayer dans ${retryAfter} secondes.`
      : 'Trop de demandes. Veuillez patienter avant de réessayer.'
  }
  if (code === 'CSRF_FAILED') {
    return 'La vérification de sécurité a échoué. Actualisez la page puis réessayez.'
  }
  if (code === 'INVALID_CREDENTIALS') {
    return 'Adresse e-mail ou mot de passe incorrect.'
  }
  if (code === 'ACCOUNT_NOT_ACTIVE') {
    return 'Votre compte est inactif ou en attente de confirmation par e-mail.'
  }
  if (code === 'CONFIRMATION_LINK_INVALID') {
    return 'Ce lien de confirmation est invalide, expiré ou déjà utilisé.'
  }
  if (code === 'NOT_AUTHENTICATED') {
    return 'Authentification requise. Veuillez vous reconnecter.'
  }
  if (code === 'ROLE_FORBIDDEN') {
    return 'Action non autorisée pour ce compte.'
  }
  if (code === 'EMAIL_NOT_VERIFIED') {
    return 'L’adresse e-mail de ce compte doit être confirmée avant validation.'
  }
  if (code === 'ALREADY_VALIDATED') {
    return 'Ce compte entreprise est déjà validé.'
  }
  if (code === 'COMPANY_VALIDATION_NOT_ELIGIBLE') {
    return 'Ce compte n’est pas éligible à la validation administrative d’entreprise.'
  }
  if (code === 'MFA_REQUIRED') {
    return 'La validation du second facteur (MFA) est requise pour accéder à cet espace.'
  }
  if (code === 'MFA_CODE_INVALID') {
    return 'Code de vérification invalide, expiré ou déjà utilisé.'
  }
  if (code === 'MFA_ALREADY_ACTIVE') {
    return 'La double authentification est déjà activée sur ce compte.'
  }
  if (code === 'MFA_NOT_CONFIGURED') {
    return 'La double authentification doit d’abord être configurée.'
  }
  if (code === 'INVALID_CURRENT_PASSWORD') {
    return 'Le mot de passe actuel saisi est incorrect.'
  }
  if (code === 'RESET_LINK_INVALID') {
    return 'Ce lien de réinitialisation est invalide, expiré ou déjà utilisé.'
  }
  if (code === 'CANNOT_DEACTIVATE_SELF') {
    return 'Vous ne pouvez pas désactiver votre propre compte administrateur.'
  }
  if (code === 'LAST_ADMIN_PROTECTED') {
    return 'Impossible de désactiver le dernier administrateur actif.'
  }
  if (code === 'TECHNICAL_ACCOUNT_PROTECTED') {
    return 'Ce compte technique ne peut pas être modifié depuis l’interface métier.'
  }
  if (code === 'ACCOUNT_ALREADY_INACTIVE') {
    return 'Ce compte est déjà inactif.'
  }
  if (code === 'SUPERVISOR_EMAIL_ALREADY_USED' || code === 'ACCOUNT_EMAIL_ALREADY_USED') {
    return 'Cette adresse e-mail est déjà associée à un compte existant.'
  }
  if (code === 'ACCOUNT_ALREADY_ACTIVE') {
    return 'Ce compte est déjà actif.'
  }
  if (body && typeof body.detail === 'string' && body.detail.trim()) {
    return body.detail
  }
  if (status === 422) {
    return 'Certains champs sont invalides. Veuillez vérifier votre saisie.'
  }
  return 'Le service est momentanément indisponible. Réessayez dans un instant.'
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

function readCsrfCookie(cookieString: string): string | null {
  const parts = cookieString.split(';')
  for (const part of parts) {
    const trimmed = part.trim()
    if (trimmed.startsWith('csrftoken=')) {
      const value = trimmed.slice('csrftoken='.length)
      return value || null
    }
  }
  return null
}

function resolveRequestUrl(baseUrl: string, path: string, expectedOrigin?: string): string {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`
  const target = `${baseUrl}${normalizedPath}`

  if (expectedOrigin) {
    const resolved = new URL(target, expectedOrigin)
    if (resolved.origin !== expectedOrigin) {
      throw new ApiClientError({
        status: 0,
        code: 'NETWORK_ERROR',
        message: 'L’API doit être accessible sur la même origine.',
      })
    }
    return resolved.toString()
  }

  return target
}

function defaultGetCookieString(): string {
  return typeof document !== 'undefined' ? document.cookie : ''
}

function defaultGetOrigin(): string | undefined {
  return typeof window !== 'undefined' ? window.location.origin : undefined
}

export function createHttpClient(
  baseUrl: string,
  options: HttpClientOptions = {},
): HttpClient {
  const fetchImpl = options.fetchImpl ?? globalThis.fetch.bind(globalThis)
  const getCookieString = options.getCookieString ?? defaultGetCookieString
  const expectedOrigin = options.origin ?? defaultGetOrigin()

  async function executeFetch(requestOptions: HttpRequestOptions, extraHeaders?: Record<string, string>) {
    const url = resolveRequestUrl(baseUrl, requestOptions.path, expectedOrigin)
    const isFormData = typeof FormData !== 'undefined' && requestOptions.body instanceof FormData
    const headers: Record<string, string> = {
      Accept: 'application/json',
      ...extraHeaders,
    }
    if (requestOptions.body !== undefined && !isFormData) {
      headers['Content-Type'] = 'application/json'
    }

    const init: RequestInit = {
      method: requestOptions.method,
      headers,
      credentials: 'same-origin',
      cache: 'no-store',
      redirect: 'error',
    }
    if (requestOptions.body !== undefined) {
      init.body = isFormData ? (requestOptions.body as FormData) : JSON.stringify(requestOptions.body)
    }
    if (requestOptions.signal !== undefined) {
      init.signal = requestOptions.signal
    }

    let response: Response
    try {
      response = await fetchImpl(url, init)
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
        fieldErrors: extractFieldErrors(body?.errors),
        ...(retryAfter !== undefined ? { retryAfterSeconds: retryAfter } : {}),
      })
    }

    return response
  }

  return {
    async request<T>(requestOptions: HttpRequestOptions): Promise<T> {
      const extraHeaders: Record<string, string> = {}

      if (requestOptions.method !== 'GET') {
        await executeFetch({ method: 'GET', path: '/auth/csrf' })
        const csrfToken = readCsrfCookie(getCookieString())
        if (!csrfToken) {
          throw new ApiClientError({
            status: 403,
            code: 'CSRF_FAILED',
            message: 'La vérification de sécurité a échoué. Actualisez la page puis réessayez.',
          })
        }
        extraHeaders['X-CSRFToken'] = csrfToken
      }

      const response = await executeFetch(requestOptions, extraHeaders)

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
