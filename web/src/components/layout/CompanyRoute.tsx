import { useEffect, useState, type ReactNode } from 'react'
import { evaluateRouteAccess } from '../../auth/routeGuard.ts'
import { useAuth } from '../../context/useAuth.ts'
import { AlertBanner } from '../ui/AlertBanner.tsx'
import { AuthLayout } from './AuthLayout.tsx'

interface CompanyRouteProps {
  readonly onNavigate: (path: string, options?: { readonly replace?: boolean }) => void
  readonly children: ReactNode
}

/** Confort d'affichage seulement : l'API refuse elle-même tout autre rôle. */
export function CompanyRoute({ onNavigate, children }: CompanyRouteProps) {
  const { status, user, logout } = useAuth()
  const [logoutError, setLogoutError] = useState<string | null>(null)
  const decision = evaluateRouteAccess(status, user)
  const redirectTarget = decision.action === 'redirect' ? decision.to : null

  useEffect(() => {
    if (redirectTarget) {
      onNavigate(redirectTarget, { replace: true })
    }
  }, [redirectTarget, onNavigate])

  async function handleLogout() {
    try {
      await logout()
      onNavigate('/connexion', { replace: true })
    } catch {
      setLogoutError('La déconnexion a échoué. Réessayez dans un instant.')
    }
  }

  if (decision.action !== 'verify') {
    return (
      <AuthLayout titre="Vérification">
        <AlertBanner variant="info" message="Vérification de l’accès…" />
      </AuthLayout>
    )
  }

  if (user?.role !== 'responsable_entreprise') {
    return (
      <AuthLayout titre="Accès restreint">
        <AlertBanner variant="error" message="Cette section est réservée aux entreprises." />
        {logoutError ? <AlertBanner variant="error" message={logoutError} /> : null}
        <div className="auth-actions-centre">
          <button type="button" className="bouton-auth-principal" onClick={handleLogout}>
            Se déconnecter
          </button>
        </div>
      </AuthLayout>
    )
  }

  return <>{children}</>
}
