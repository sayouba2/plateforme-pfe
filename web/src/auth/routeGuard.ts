import type { AuthenticatedUser } from '../types/auth.ts'

export type AuthSessionStatus = 'loading' | 'authenticated' | 'unauthenticated'

export type RouteGuardDecision =
  | { readonly action: 'loading' }
  | { readonly action: 'redirect'; readonly to: '/connexion' }
  | { readonly action: 'verify' }

export function evaluateRouteAccess(
  status: AuthSessionStatus,
  user: AuthenticatedUser | null,
): RouteGuardDecision {
  if (status === 'loading') {
    return { action: 'loading' }
  }
  if (status !== 'authenticated' || !user) {
    return { action: 'redirect', to: '/connexion' }
  }
  return { action: 'verify' }
}

export function homePathFor(role: AuthenticatedUser['role']): string {
  return role === 'responsable_entreprise' ? '/espace-entreprise' : '/espace-etudiant'
}
