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
        surtitre="Vérification de session"
        titre="Chargement de votre espace…"
        description="Restauration sécurisée de votre session en cours."
        onNavigate={onNavigate}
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
        surtitre="Accès restreint"
        titre="Espace réservé aux étudiants."
        description="Votre compte est authentifié mais ne dispose pas du rôle étudiant requis pour consulter cet espace."
        onNavigate={onNavigate}
      >
        <AlertBanner
          variant="error"
          message="Accès refusé : cette section est réservée au rôle étudiant."
        />
        <div className="actions-accueil">
          <button
            type="button"
            className="bouton-secondaire"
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
