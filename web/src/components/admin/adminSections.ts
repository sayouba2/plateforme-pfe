import type { IconName } from '../ui/Icon.tsx'

export const adminSections = [
  { id: 'overview', label: 'Vue d’ensemble', icon: 'dashboard', path: '/administration' },
  { id: 'entreprises', label: 'Entreprises', icon: 'building', path: '/administration/entreprises' },
  { id: 'dossiers', label: 'Conventions et stages', icon: 'clipboard', path: '/administration/dossiers' },
  { id: 'utilisateurs', label: 'Utilisateurs', icon: 'users', path: '/administration/utilisateurs' },
  { id: 'assistant', label: 'Base documentaire IA', icon: 'file', path: '/administration/documents' },
] as const satisfies ReadonlyArray<{ readonly id: string; readonly label: string; readonly icon: IconName; readonly path: string }>

export type AdminSectionId = (typeof adminSections)[number]['id']
