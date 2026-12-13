export interface TokenStore {
  getAccessToken(): string | null
  setAccessToken(token: string | null): void
  clear(): void
}

/**
 * Conserve l'access token JWT uniquement en mémoire (jamais en localStorage ni sessionStorage).
 */
export function createTokenStore(): TokenStore {
  let accessToken: string | null = null

  return {
    getAccessToken(): string | null {
      return accessToken
    },
    setAccessToken(token: string | null): void {
      accessToken = token
    },
    clear(): void {
      accessToken = null
    },
  }
}
