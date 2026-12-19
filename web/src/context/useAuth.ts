import { createContext, useContext } from 'react'
import type { AuthSessionStatus } from '../auth/routeGuard.ts'
import type { AuthenticatedUser } from '../types/auth.ts'

export interface AuthContextValue {
  readonly status: AuthSessionStatus
  readonly user: AuthenticatedUser | null
  readonly sessionExpiredNotice: boolean
  login(email: string, password: string): Promise<AuthenticatedUser>
  logout(): Promise<void>
  getStudentProfile(signal?: AbortSignal): Promise<AuthenticatedUser>
  markSessionExpired(): void
  clearSessionExpiredNotice(): void
  updateUserName(firstName: string, lastName: string): void
}

export const AuthContext = createContext<AuthContextValue | null>(null)

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext)
  if (!ctx) {
    throw new Error('useAuth doit être utilisé à l’intérieur d’un AuthProvider.')
  }
  return ctx
}
