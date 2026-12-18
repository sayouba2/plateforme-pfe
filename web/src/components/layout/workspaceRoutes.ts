export const studentSections = [
  { id: 'overview', label: 'Vue d’ensemble', icon: 'dashboard', path: '/espace-etudiant' },
  { id: 'candidatures', label: 'Mes candidatures', icon: 'clipboard', path: '/espace-etudiant/candidatures' },
  { id: 'suggestions', label: 'Suggestions IA', icon: 'sparkles', path: '/espace-etudiant/suggestions' },
  { id: 'stage', label: 'Mon stage', icon: 'file', path: '/espace-etudiant/stage' },
] as const

export type StudentSectionId = (typeof studentSections)[number]['id']

export const tutorSections = [
  { id: 'overview', label: 'Vue d’ensemble', icon: 'dashboard', path: '/espace-tuteur' },
  { id: 'stagiaires', label: 'Mes stagiaires', icon: 'users', path: '/espace-tuteur/stagiaires' },
] as const

export const supervisorSections = [
  { id: 'overview', label: 'Vue d’ensemble', icon: 'dashboard', path: '/espace-encadrant' },
  { id: 'stagiaires', label: 'Mes stagiaires', icon: 'users', path: '/espace-encadrant/stagiaires' },
] as const

export type SupervisionSectionId = (typeof tutorSections)[number]['id']
