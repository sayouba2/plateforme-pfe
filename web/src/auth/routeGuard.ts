import type { AuthenticatedUser, Role } from '../types/auth.ts'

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

export function homePathFor(
  role: Role,
):
  | '/administration'
  | '/espace-entreprise'
  | '/espace-encadrant'
  | '/espace-tuteur'
  | '/espace-etudiant' {
  if (role === 'administrateur') {
    return '/administration'
  }
  if (role === 'responsable_entreprise') {
    return '/espace-entreprise'
  }
  if (role === 'encadrant_academique') {
    return '/espace-encadrant'
  }
  if (role === 'tuteur_entreprise') {
    return '/espace-tuteur'
  }
  return '/espace-etudiant'
}
