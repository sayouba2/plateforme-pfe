import type { AuthenticatedUser, Role } from '../types/auth.ts'

export type AuthSessionStatus = 'loading' | 'authenticated' | 'unauthenticated'

export type RouteGuardDecision =
  | { readonly action: 'loading' }
  | { readonly action: 'redirect'; readonly to: '/connexion' }
  | { readonly action: 'verify' }

export function resolveHomePathForRole(role: Role): '/administration' | '/espace-etudiant' {
  if (role === 'administrateur') {
    return '/administration'
  }
  return '/espace-etudiant'
}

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
