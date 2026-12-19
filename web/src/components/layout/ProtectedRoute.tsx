import { useEffect, useState, type ReactNode } from 'react'
import { evaluateRouteAccess } from '../../auth/routeGuard.ts'
import { useAuth } from '../../context/useAuth.ts'
import { ApiClientError, type AuthenticatedUser } from '../../types/auth.ts'
import { AlertBanner } from '../ui/AlertBanner.tsx'
import { AuthLayout } from './AuthLayout.tsx'

interface ProtectedRouteProps {
  readonly onNavigate: (path: string, options?: { readonly replace?: boolean }) => void
  readonly children: (profile: AuthenticatedUser, refresh: () => void) => ReactNode
}

type StudentAccess =
  | { readonly action: 'loading' }
  | { readonly action: 'verified'; readonly profile: AuthenticatedUser }
  | { readonly action: 'forbidden' }
  | { readonly action: 'unavailable' }

function VerifierSession() {
  return (
    <AuthLayout titre="Vérification">
      <AlertBanner variant="info" message="Vérification de l’accès étudiant…" />
    </AuthLayout>
  )
}

export function ProtectedRoute({ onNavigate, children }: ProtectedRouteProps) {
  const { status, user } = useAuth()
  const decision = evaluateRouteAccess(status, user)
  const redirectTarget = decision.action === 'redirect' ? decision.to : null

  useEffect(() => {
    if (redirectTarget) {
      onNavigate(redirectTarget, { replace: true })
    }
  }, [redirectTarget, onNavigate])

  if (decision.action === 'loading') {
    return <VerifierSession />
  }

  if (decision.action === 'redirect') {
    return null
  }

  return <StudentRouteAccess key={user?.id} onNavigate={onNavigate}>{children}</StudentRouteAccess>
}

function StudentRouteAccess({ onNavigate, children }: ProtectedRouteProps) {
  const { getStudentProfile, logout } = useAuth()
  const [access, setAccess] = useState<StudentAccess>({ action: 'loading' })
  const [attempt, setAttempt] = useState(0)
  const [isLoggingOut, setIsLoggingOut] = useState(false)
  const [logoutError, setLogoutError] = useState<string | null>(null)

  useEffect(() => {
    const controller = new AbortController()

    async function verifyAccess() {
      try {
        const profile = await getStudentProfile(controller.signal)
        if (!controller.signal.aborted) {
          setAccess({ action: 'verified', profile })
        }
      } catch (error) {
        if (controller.signal.aborted) return

        if (error instanceof ApiClientError && error.status === 403) {
          setAccess({ action: 'forbidden' })
        } else {
          setAccess({ action: 'unavailable' })
        }
      }
    }

    void verifyAccess()
    return () => controller.abort()
  }, [attempt, getStudentProfile])

  function refresh() {
    setAccess({ action: 'loading' })
    setAttempt((previous) => previous + 1)
  }

  async function handleLogout() {
    setIsLoggingOut(true)
    setLogoutError(null)
    try {
      await logout()
      onNavigate('/connexion', { replace: true })
    } catch {
      setLogoutError('La déconnexion a échoué. Réessayez dans un instant.')
    } finally {
      setIsLoggingOut(false)
    }
  }

  if (access.action === 'loading') {
    return <VerifierSession />
  }

  if (access.action === 'forbidden') {
    return (
      <AuthLayout
        titre="Accès restreint"
        sousTitre="Votre compte est connecté mais ne dispose pas du rôle étudiant requis pour accéder à cet espace."
      >
        <AlertBanner
          variant="error"
          message="Accès refusé : cette section est réservée au rôle étudiant."
        />
        {logoutError && <AlertBanner variant="error" message={logoutError} />}
        <div className="auth-actions-centre">
          <button
            type="button"
            className="bouton-auth-principal"
            onClick={handleLogout}
            disabled={isLoggingOut}
          >
            {isLoggingOut ? 'Déconnexion…' : 'Se déconnecter'}
          </button>
        </div>
      </AuthLayout>
    )
  }

  if (access.action === 'unavailable') {
    return (
      <AuthLayout titre="Espace étudiant indisponible">
        <AlertBanner variant="error" message="Impossible de vérifier votre accès pour le moment." />
        <div className="auth-actions-centre">
          <button type="button" className="bouton-auth-principal" onClick={refresh}>
            Réessayer
          </button>
        </div>
      </AuthLayout>
    )
  }

  return <>{children(access.profile, refresh)}</>
}
