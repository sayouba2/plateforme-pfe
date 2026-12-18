import { ApiClientError } from '../types/auth.ts'

export function describeCatalogError(error: unknown): string {
  if (!(error instanceof ApiClientError)) {
    return 'Le catalogue des offres est momentanément indisponible. Réessayez dans un instant.'
  }
  if (error.status === 401) {
    return 'Votre session a expiré. Veuillez vous reconnecter pour consulter les offres.'
  }
  if (error.status === 403) {
    return 'Votre compte ne dispose pas des droits requis pour consulter le catalogue.'
  }
  if (error.status === 404 || error.code === 'NOT_FOUND') {
    return 'Cette offre n’est pas disponible (fermée, non publiée ou introuvable).'
  }
  if (error.status === 422) {
    return 'Les critères de recherche saisis ne sont pas valides.'
  }
  if (error.status === 429) {
    return 'Trop de recherches effectuées en peu de temps. Patientez quelques secondes.'
  }
  return error.message
}
