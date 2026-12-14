import { useEffect, type ReactNode } from 'react'
import { evaluateRouteAccess } from '../../auth/routeGuard.ts'
import { useAuth } from '../../context/useAuth.ts'
import type { Role } from '../../types/auth.ts'
import { AlertBanner } from '../ui/AlertBanner.tsx'
import { AuthLayout } from './AuthLayout.tsx'

interface ProtectedRouteProps {
  readonly requiredRole?: Role
  readonly onNavigate: (path: string, options?: { readonly replace?: boolean }) => void
  readonly children: ReactNode
}

export function ProtectedRoute({
  requiredRole,
  onNavigate,
  children,
}: ProtectedRouteProps) {
  const { status, user, logout } = useAuth()
  const decision = evaluateRouteAccess(status, user, requiredRole)
  const redirectTarget = decision.action === 'redirect' ? decision.to : null

  useEffect(() => {
    if (redirectTarget) {
      onNavigate(redirectTarget, { replace: true })
    }
  }, [redirectTarget, onNavigate])

  if (decision.action === 'loading') {
    return (
      <AuthLayout
        titre="Vérification"
        sousTitre="Restauration sécurisée de votre session en cours."
      >
        <AlertBanner variant="info" message="Vérification de votre authentification en cours…" />
      </AuthLayout>
    )
  }

  if (decision.action === 'redirect') {
    return null
  }

  if (decision.action === 'forbidden') {
    return (
      <AuthLayout
        titre="Accès restreint"
        sousTitre="Votre compte ne dispose pas du rôle étudiant requis pour accéder à cet espace."
      >
        <AlertBanner
          variant="error"
          message="Accès refusé : cette section est réservée au rôle étudiant."
        />
        <div className="auth-actions-centre">
          <button
            type="button"
            className="bouton-auth-principal"
            onClick={() => {
              void logout().then(() => onNavigate('/login', { replace: true }))
            }}
          >
            Se déconnecter
          </button>
        </div>
      </AuthLayout>
    )
  }

  return <>{children}</>
}
