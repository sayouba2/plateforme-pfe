import type { StudentProfile } from './auth.ts'

export interface PersonSummary {
  readonly id: number
  readonly first_name: string
  readonly last_name: string
  readonly email: string
}

export type ApplicationStatus =
  | 'soumise'
  | 'preselectionnee'
  | 'entretien'
  | 'acceptee'
  | 'refusee'
  | 'retiree'

export const APPLICATION_STATUS_LABELS: Readonly<Record<ApplicationStatus, string>> = {
  soumise: 'Soumise',
  preselectionnee: 'Présélectionnée',
  entretien: 'Entretien planifié',
  acceptee: 'Acceptée',
  refusee: 'Refusée',
  retiree: 'Retirée',
}

export type ConventionStatus = 'generee' | 'approuvee' | 'validee' | 'rejetee'
export type StageStatus = 'en_cours' | 'termine' | 'evalue'

export const CONVENTION_STATUS_LABELS: Readonly<Record<ConventionStatus, string>> = {
  generee: 'Générée',
  approuvee: 'Approuvée par l’entreprise',
  validee: 'Validée par l’établissement',
  rejetee: 'Rejetée',
}

export const STAGE_STATUS_LABELS: Readonly<Record<StageStatus, string>> = {
  en_cours: 'En cours',
  termine: 'Terminé',
  evalue: 'Évalué',
}

export interface ApplicationStepEntry {
  readonly id: number
  readonly ancien_statut: string
  readonly nouveau_statut: ApplicationStatus
  readonly note: string
  readonly cree_le: string
}

export interface AdminConvention {
  readonly id: number
  readonly candidature_id: number
  readonly statut: ConventionStatus
  readonly mission: string
  readonly date_debut: string
  readonly offer_id: number
  readonly offer_title: string
  readonly company_id: number
  readonly company_name: string
  readonly student: PersonSummary
  readonly approuvee_le: string | null
  readonly decidee_le: string | null
  readonly motif_rejet: string
  readonly stage_id: number | null
  readonly creee_le: string
  readonly mise_a_jour_le: string
}

export interface AssignmentHistoryEntry {
  readonly id: number
  readonly ancien_encadrant: PersonSummary | null
  readonly nouvel_encadrant: PersonSummary
  readonly affecte_le: string
}

export interface AdminStage {
  readonly id: number
  readonly statut: StageStatus
  readonly date_debut: string
  readonly convention_id: number
  readonly convention_statut: ConventionStatus
  readonly candidature_id: number
  readonly offer_id: number
  readonly offer_title: string
  readonly company_id: number
  readonly company_name: string
  readonly student: PersonSummary
  readonly encadrant_academique: PersonSummary | null
  readonly tuteur_entreprise: PersonSummary | null
  readonly cree_le: string
  readonly mise_a_jour_le: string
}

export interface AdminStageDetail extends AdminStage {
  readonly historique_affectations: readonly AssignmentHistoryEntry[]
}

export interface AdminApplication {
  readonly id: number
  readonly statut: ApplicationStatus
  readonly offer_id: number
  readonly offer_title: string
  readonly company_id: number
  readonly company_name: string
  readonly student: PersonSummary
  readonly student_profile?: StudentProfile
  readonly cv_nom_original: string
  readonly cv_taille: number
  readonly message_motivation: string
  readonly score_ia?: number | null
  readonly points_forts_ia?: readonly string[]
  readonly lacunes_ia?: readonly string[]
  readonly justification_ia?: string
  readonly modele_ia_version?: string
  readonly prompt_ia_version?: string
  readonly score_ia_calcule_le?: string | null
  readonly convention_id: number | null
  readonly convention_statut?: ConventionStatus | null
  readonly historique_etapes?: readonly ApplicationStepEntry[]
  readonly soumise_le: string
  readonly mise_a_jour_le: string
}

export interface StudentApplication {
  readonly id: number
  readonly offer_id: number
  readonly offer_title: string
  readonly offer_location: string
  readonly company_name: string
  readonly statut: ApplicationStatus
  readonly message_motivation: string
  readonly cv_nom_original: string
  readonly cv_taille: number
  readonly soumise_le: string
  readonly mise_a_jour_le: string
  readonly historique_etapes: readonly ApplicationStepEntry[]
  readonly convention_id: number | null
  readonly convention_statut: ConventionStatus | null
  readonly stage_id: number | null
}

export interface CandidateAiScoreResult {
  readonly candidature_id: number
  readonly score: number
  readonly points_forts: readonly string[]
  readonly competences_manquantes: readonly string[]
  readonly justification: string
  readonly modele_version: string
  readonly prompt_version: string
  readonly calcule_le: string
  readonly indicatif: boolean
  readonly avertissement: string
}

export interface StudentOfferRecommendation {
  readonly offer_id: number
  readonly offer_title: string
  readonly company_name: string
  readonly location: string
  readonly start_date: string
  readonly score: number
  readonly raison: string
  readonly competences_cles: readonly string[]
}

export interface StudentRecommendationsResult {
  readonly recommandations: readonly StudentOfferRecommendation[]
  readonly modele_version: string
  readonly prompt_version: string
  readonly indicatif: boolean
  readonly avertissement: string
}

export interface StudentStage {
  readonly id: number
  readonly statut: StageStatus
  readonly date_debut: string
  readonly company_name: string
  readonly offer_title: string
  readonly offer_location: string
  readonly convention_statut: ConventionStatus
  readonly encadrant_nom: string | null
  readonly cree_le: string
}

export interface StudentEvaluation {
  readonly stage_id: number
  readonly stage_statut: StageStatus
  readonly note_academique: string
  readonly appreciation_academique: string
  readonly note_entreprise: string
  readonly appreciation_entreprise: string
  readonly finalisee_le: string
}

export interface SupervisorStageListItem {
  readonly id: number
  readonly statut: StageStatus
  readonly date_debut: string
  readonly student_first_name: string
  readonly student_last_name: string
  readonly company_name: string
  readonly offer_title: string
  readonly convention_statut: ConventionStatus
}

export interface SupervisorStageDetail {
  readonly id: number
  readonly statut: StageStatus
  readonly date_debut: string
  readonly cree_le: string
  readonly student: PersonSummary
  readonly company: {
    readonly id: number
    readonly nom: string
    readonly secteur: string
    readonly ville: string
  }
  readonly offer: {
    readonly id: number
    readonly title: string
    readonly location: string
    readonly start_date: string
  }
  readonly tuteur_entreprise: PersonSummary | null
  readonly convention_id: number
  readonly convention_statut: ConventionStatus
}

export interface SupervisorConvention {
  readonly id: number
  readonly statut: ConventionStatus
  readonly mission: string
  readonly date_debut: string
  readonly offer_title: string
  readonly offer_location: string
  readonly company_name: string
  readonly student: PersonSummary
  readonly approuvee_le: string | null
  readonly decidee_le: string | null
}

export interface ReportComment {
  readonly id: number
  readonly rapport_id: number
  readonly auteur_id: number
  readonly auteur_nom: string
  readonly auteur_role: string
  readonly contenu: string
  readonly cree_le: string
}

export interface StageReport {
  readonly id: number
  readonly stage_id: number
  readonly type_rapport: 'avancement' | 'final'
  readonly titre: string
  readonly fichier_nom_original: string
  readonly fichier_taille: number
  readonly depose_le: string
  readonly commentaires: readonly ReportComment[]
}

export interface AcademicGradeResult {
  readonly stage_id: number
  readonly stage_statut: StageStatus
  readonly note_academique: string
  readonly appreciation_academique: string
  readonly notee_le: string
  readonly finalisee: boolean
}

export interface SupervisorEvaluation {
  readonly stage_id: number
  readonly stage_statut: StageStatus
  readonly finalisee: boolean
  readonly note_academique: string | null
  readonly appreciation_academique: string
  readonly notee_le: string | null
  readonly note_entreprise: string | null
  readonly appreciation_entreprise: string
  readonly fiche_remplie_le: string | null
  readonly finalisee_le: string | null
}
