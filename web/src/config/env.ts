export interface AppConfig {
  readonly apiBaseUrl: string
  readonly useMocks: boolean
}

function normalizeBaseUrl(rawUrl: string | undefined): string {
  const trimmed = (rawUrl ?? '/api/v1').trim()
  if (!trimmed) {
    return '/api/v1'
  }
  return trimmed.endsWith('/') ? trimmed.slice(0, -1) : trimmed
}

export function getAppConfig(overrides?: Partial<AppConfig>): AppConfig {
  const rawApiUrl =
    typeof import.meta.env?.VITE_API_URL === 'string' ? import.meta.env.VITE_API_URL : undefined
  const rawUseMocks =
    typeof import.meta.env?.VITE_USE_MOCKS === 'string'
      ? import.meta.env.VITE_USE_MOCKS
      : undefined
  const isDev = Boolean(import.meta.env?.DEV)

  const useMocksFromEnv = rawUseMocks !== undefined ? rawUseMocks === 'true' : isDev

  return {
    apiBaseUrl: overrides?.apiBaseUrl ?? normalizeBaseUrl(rawApiUrl),
    useMocks: overrides?.useMocks ?? useMocksFromEnv,
  }
}
