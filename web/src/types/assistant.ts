export interface RagDocument {
  readonly id: number
  readonly titre: string
  readonly source_format: 'text' | 'markdown'
  readonly statut: 'en_attente' | 'indexe' | 'echec' | 'retire'
  readonly roles_autorises: readonly string[]
  readonly version_modele_embedding: string
  readonly taille_octets: number
  readonly nombre_fragments: number
  readonly erreur_ingestion: string
  readonly cree_le: string
  readonly mise_a_jour_le: string
  readonly retire_le: string | null
}

export interface AddRagDocumentPayload {
  readonly titre: string
  readonly contenu: string
  readonly source_format: 'text' | 'markdown'
  readonly roles_autorises: readonly string[]
  readonly attestation_sans_donnees_personnelles: boolean
}

export interface RagSource {
  readonly fragment_id: number
  readonly document_id: number
  readonly document_titre: string
  readonly extrait: string
}

export interface RagQueryResponse {
  readonly reponse: string
  readonly sans_source: boolean
  readonly sources: readonly RagSource[]
  readonly avertissement: string
  readonly indicatif: boolean
  readonly modele_version: string
  readonly prompt_version: string
}
