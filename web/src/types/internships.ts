export interface PersonSummary {
  readonly id: number
  readonly first_name: string
  readonly last_name: string
  readonly email: string
}

export type ConventionStatus = 'generee' | 'approuvee' | 'validee' | 'rejetee'
export type StageStatus = 'en_cours' | 'termine' | 'evalue'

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
  readonly statut: 'soumise' | 'acceptee' | 'refusee' | 'retiree'
  readonly offer_id: number
  readonly offer_title: string
  readonly company_id: number
  readonly company_name: string
  readonly student: PersonSummary
  readonly cv_nom_original: string
  readonly cv_taille: number
  readonly message_motivation: string
  readonly convention_id: number | null
  readonly soumise_le: string
  readonly mise_a_jour_le: string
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
