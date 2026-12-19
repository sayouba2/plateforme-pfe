import { useEffect, type ReactNode } from 'react'
import { evaluateRouteAccess } from '../../auth/routeGuard.ts'
import { useAuth } from '../../context/useAuth.ts'
import type { AuthenticatedUser } from '../../types/auth.ts'
import { AlertBanner } from '../ui/AlertBanner.tsx'
import { AuthLayout } from './AuthLayout.tsx'

interface AuthenticatedRouteProps {
  readonly onNavigate: (path: string, options?: { readonly replace?: boolean }) => void
  readonly redirectCompanyTo?: string
  readonly children: (user: AuthenticatedUser) => ReactNode
}

/** Exige une session authentifiée avant d'afficher une page (règle R8). */
export function AuthenticatedRoute({ onNavigate, redirectCompanyTo, children }: AuthenticatedRouteProps) {
  const { status, user } = useAuth()
  const decision = evaluateRouteAccess(status, user)
  const redirectTarget = decision.action === 'redirect'
    ? decision.to
    : user?.role === 'responsable_entreprise' ? redirectCompanyTo : undefined

  useEffect(() => {
    if (redirectTarget) {
      onNavigate(redirectTarget, { replace: true })
    }
  }, [redirectTarget, onNavigate])

  if (decision.action === 'loading') {
    return (
      <AuthLayout titre="Vérification">
        <AlertBanner variant="info" message="Vérification de votre session…" />
      </AuthLayout>
    )
  }

  if (redirectTarget || !user) {
    return null
  }

  return <>{children(user)}</>
}
