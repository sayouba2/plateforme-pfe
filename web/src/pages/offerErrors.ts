import { authService } from '../services/authService.ts'
import { ApiClientError } from '../types/auth.ts'

/** Message à afficher ; une session expirée déclenche le retour à la connexion. */
export function describeOfferError(error: unknown): string {
  if (error instanceof ApiClientError) {
    if (error.status === 401) {
      // /me répond 401 à son tour et avertit le contexte d'authentification.
      void authService.getMe().catch(() => undefined)
    }
    if (error.status === 403 && error.code === 'ROLE_FORBIDDEN') {
      return 'Accès refusé : votre entreprise doit avoir été validée par l’administration.'
    }
    return error.message
  }
  return 'Une erreur est survenue. Réessayez dans un instant.'
}
