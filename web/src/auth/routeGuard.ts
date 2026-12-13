import type { AuthenticatedUser, Role } from '../types/auth.ts'

export type AuthSessionStatus = 'loading' | 'authenticated' | 'unauthenticated'

export type RouteGuardDecision =
  | { readonly action: 'loading' }
  | { readonly action: 'redirect'; readonly to: '/login' }
  | { readonly action: 'forbidden' }
  | { readonly action: 'allow' }

export function evaluateRouteAccess(
  status: AuthSessionStatus,
  user: AuthenticatedUser | null,
  requiredRole?: Role,
): RouteGuardDecision {
  if (status === 'loading') {
    return { action: 'loading' }
  }
  if (status !== 'authenticated' || !user) {
    return { action: 'redirect', to: '/login' }
  }
  if (requiredRole && user.role !== requiredRole) {
    return { action: 'forbidden' }
  }
  return { action: 'allow' }
}
