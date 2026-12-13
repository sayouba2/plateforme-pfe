import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import type { AuthSessionStatus } from '../auth/routeGuard.ts'
import { AuthContext, type AuthContextValue } from './useAuth.ts'
import { authService, type AuthService } from '../services/authService.ts'
import type { AuthenticatedUser } from '../types/auth.ts'

interface AuthProviderProps {
  readonly service?: AuthService
  readonly children: ReactNode
}

export function AuthProvider({ service = authService, children }: AuthProviderProps) {
  const [status, setStatus] = useState<AuthSessionStatus>('loading')
  const [user, setUser] = useState<AuthenticatedUser | null>(null)
  const [sessionExpiredNotice, setSessionExpiredNotice] = useState(false)

  useEffect(() => {
    let active = true

    async function bootstrapSession() {
      const restoredUser = await service.restoreSession()
      if (!active) {
        return
      }
      if (restoredUser) {
        setUser(restoredUser)
        setStatus('authenticated')
      } else {
        setUser(null)
        setStatus('unauthenticated')
      }
    }

    void bootstrapSession()

    const unsubscribe = service.subscribeSessionExpired(() => {
      if (!active) {
        return
      }
      setUser(null)
      setStatus('unauthenticated')
      setSessionExpiredNotice(true)
    })

    return () => {
      active = false
      unsubscribe()
    }
  }, [service])

  const login = useCallback(
    async (email: string, password: string): Promise<AuthenticatedUser> => {
      const authenticatedUser = await service.login(email, password)
      setUser(authenticatedUser)
      setStatus('authenticated')
      setSessionExpiredNotice(false)
      return authenticatedUser
    },
    [service],
  )

  const logout = useCallback(async (): Promise<void> => {
    try {
      await service.logout()
    } finally {
      setUser(null)
      setStatus('unauthenticated')
      setSessionExpiredNotice(false)
    }
  }, [service])

  const refreshUser = useCallback(async (): Promise<AuthenticatedUser> => {
    const currentUser = await service.getMe()
    setUser(currentUser)
    setStatus('authenticated')
    return currentUser
  }, [service])

  const clearSessionExpiredNotice = useCallback(() => {
    setSessionExpiredNotice(false)
  }, [])

  const value = useMemo<AuthContextValue>(
    () => ({
      status,
      user,
      sessionExpiredNotice,
      login,
      logout,
      refreshUser,
      clearSessionExpiredNotice,
    }),
    [
      status,
      user,
      sessionExpiredNotice,
      login,
      logout,
      refreshUser,
      clearSessionExpiredNotice,
    ],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
