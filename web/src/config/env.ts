export interface AppConfig {
  readonly apiBaseUrl: string
  readonly useMocks: boolean
}

function normalizeBaseUrl(rawUrl: string | undefined): string {
  const trimmed = (rawUrl ?? '/api/v1').trim()
  if (!trimmed) {
    return '/api/v1'
  }
  let end = trimmed.length
  while (end > 0 && trimmed[end - 1] === '/') {
    end -= 1
  }
  return end === 0 ? '/api/v1' : trimmed.slice(0, end)
}

export function getAppConfig(overrides?: Partial<AppConfig>): AppConfig {
  const rawApiUrl =
    typeof import.meta.env?.VITE_API_URL === 'string' ? import.meta.env.VITE_API_URL : undefined
  const rawUseMocks =
    typeof import.meta.env?.VITE_USE_MOCKS === 'string'
      ? import.meta.env.VITE_USE_MOCKS
      : undefined

  // Par défaut : API Django réelle (/api/v1 sur la même origine).
  // Le simulateur reste réservé au serveur Vite de développement.
  const useMocksFromEnv = import.meta.env?.DEV === true && rawUseMocks === 'true'

  return {
    apiBaseUrl: overrides?.apiBaseUrl ?? normalizeBaseUrl(rawApiUrl),
    useMocks: overrides?.useMocks ?? useMocksFromEnv,
  }
}
