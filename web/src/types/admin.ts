import type { CompanyRegistrationPayload } from './auth.ts'

export interface EntrepriseResume {
  readonly id: number
  readonly nom: string
  readonly secteur: string
  readonly ville: string
  readonly forme_juridique: string
  readonly ice: string
  readonly ice_cle_valide: boolean | null
  readonly identifiant_fiscal: string
  readonly registre_commerce: string
  readonly adresse: string
  readonly creee_le: string
  readonly validee_le: string | null
}

export interface PendingCompanyAccount {
  readonly id: number
  readonly email: string
  readonly first_name: string
  readonly last_name: string
  readonly role: string
  readonly is_active: boolean
  readonly date_joined: string
  readonly email_verifie: boolean
  readonly pret_pour_validation: boolean
  readonly entreprise: EntrepriseResume | null
}

export interface AuditEvent {
  readonly id: number
  readonly horodate: string
  readonly acteur_id: number | null
  readonly acteur_role: string
  readonly action: string
  readonly resultat: 'succes' | 'refus' | 'echec'
  readonly cible_type: string
  readonly cible_id: string
  readonly details: Readonly<Record<string, unknown>>
}

export interface AuditLogFilters {
  readonly action?: string
  readonly resultat?: string
  readonly acteur_id?: string
  readonly date_debut?: string
  readonly date_fin?: string
  readonly page?: number
}

export interface PaginatedResponse<T> {
  readonly count: number
  readonly next: string | null
  readonly previous: string | null
  readonly results: readonly T[]
}

export interface AdminUserAccount {
  readonly id: number
  readonly email: string
  readonly first_name: string
  readonly last_name: string
  readonly role: string
  readonly is_active: boolean
  readonly mfa_actif: boolean
  readonly date_joined: string
}

export interface AdminUserFilters {
  readonly role?: string
  readonly is_active?: 'true' | 'false' | ''
  readonly q?: string
  readonly page?: number
}

export interface AdminPasswordResetResult {
  readonly detail: string
  readonly user_id: number
}

export interface CreateSupervisorPayload {
  readonly first_name: string
  readonly last_name: string
  readonly email: string
}

export type CreateStudentPayload = CreateSupervisorPayload

export type CreateAdminCompanyPayload = Omit<CompanyRegistrationPayload, 'password'>
