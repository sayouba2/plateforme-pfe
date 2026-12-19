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
    const controller = new AbortController()

    async function bootstrapSession() {
      const restoredUser = await service.restoreSession(controller.signal)
      if (controller.signal.aborted) {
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
      if (controller.signal.aborted) {
        return
      }
      setUser(null)
      setStatus('unauthenticated')
      setSessionExpiredNotice(true)
    })

    return () => {
      controller.abort()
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
    await service.logout()
    setUser(null)
    setStatus('unauthenticated')
    setSessionExpiredNotice(false)
  }, [service])

  const getStudentProfile = useCallback(
    (signal?: AbortSignal) => service.getStudentProfile(signal),
    [service],
  )

  const markSessionExpired = useCallback(() => {
    setUser(null)
    setStatus('unauthenticated')
    setSessionExpiredNotice(true)
  }, [])

  const clearSessionExpiredNotice = useCallback(() => {
    setSessionExpiredNotice(false)
  }, [])

  const updateUserName = useCallback((firstName: string, lastName: string) => {
    setUser((prev) => (prev ? { ...prev, first_name: firstName, last_name: lastName } : prev))
  }, [])

  const value = useMemo<AuthContextValue>(
    () => ({
      status,
      user,
      sessionExpiredNotice,
      login,
      logout,
      getStudentProfile,
      markSessionExpired,
      clearSessionExpiredNotice,
      updateUserName,
    }),
    [
      status,
      user,
      sessionExpiredNotice,
      login,
      logout,
      getStudentProfile,
      markSessionExpired,
      clearSessionExpiredNotice,
      updateUserName,
    ],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
