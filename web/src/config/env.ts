interface ViteEnvShape {
  readonly DEV?: boolean
  readonly VITE_API_URL?: string
  readonly VITE_USE_MOCKS?: string
}

export interface AppConfig {
  readonly apiBaseUrl: string
  readonly useMocks: boolean
}

function readMetaEnv(): ViteEnvShape {
  const meta = import.meta as ImportMeta & { env?: ViteEnvShape }
  return meta.env ?? {}
}

function normalizeBaseUrl(rawUrl: string | undefined): string {
  const trimmed = (rawUrl ?? '/api/v1').trim()
  if (!trimmed) {
    return '/api/v1'
  }
  return trimmed.endsWith('/') ? trimmed.slice(0, -1) : trimmed
}

export function getAppConfig(overrides?: Partial<AppConfig>): AppConfig {
  const env = readMetaEnv()
  const useMocksFromEnv =
    env.VITE_USE_MOCKS !== undefined ? env.VITE_USE_MOCKS === 'true' : Boolean(env.DEV)

  return {
    apiBaseUrl: overrides?.apiBaseUrl ?? normalizeBaseUrl(env.VITE_API_URL),
    useMocks: overrides?.useMocks ?? useMocksFromEnv,
  }
}
