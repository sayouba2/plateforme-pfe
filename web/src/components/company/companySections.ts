export const COMPANY_SECTIONS = [
  { id: 'overview', label: 'Vue d’ensemble', icon: 'dashboard', path: '/espace-entreprise' },
  { id: 'offres', label: 'Mes offres', icon: 'briefcase', path: '/espace-entreprise/offres' },
  { id: 'candidatures', label: 'Candidatures', icon: 'users', path: '/espace-entreprise/candidatures' },
  { id: 'conventions', label: 'Conventions', icon: 'file', path: '/espace-entreprise/conventions' },
  { id: 'tuteurs', label: 'Tuteurs et stagiaires', icon: 'user', path: '/espace-entreprise/tuteurs' },
] as const

export type CompanySectionId = (typeof COMPANY_SECTIONS)[number]['id']

export function companySectionForPath(path: string): CompanySectionId | undefined {
  return COMPANY_SECTIONS.find((section) => section.path === path)?.id
}
