import type { ApplicationStatus } from '../../types/internships.ts'

export function statusBadgeClass(status: ApplicationStatus): string {
  switch (status) {
    case 'acceptee':
      return 'admin-statut--succes'
    case 'refusee':
    case 'retiree':
      return 'admin-statut--refus'
    case 'entretien':
      return 'badge-info'
    case 'preselectionnee':
      return 'badge-violet'
    default:
      return 'admin-statut--attente'
  }
}
