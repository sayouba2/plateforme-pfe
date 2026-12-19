export type OfferStatus = 'DRAFT' | 'PUBLISHED' | 'CLOSED'

/** Seuls champs envoyés par le client ; l'entreprise et l'état sont fixés par le serveur. */
export interface OfferInput {
  readonly title: string
  readonly description: string
  readonly skills: string
  readonly location: string
  readonly start_date: string
  readonly application_deadline: string
}

export interface Offer extends OfferInput {
  readonly id: number
  readonly company_id: number
  readonly company_name: string
  readonly status: OfferStatus
  readonly published_at: string | null
  readonly updated_at: string
  readonly applications_count?: number
}

export interface OfferPage {
  readonly count: number
  readonly next: string | null
  readonly previous: string | null
  readonly results: readonly Offer[]
}

export const OFFER_STATUS_LABELS: Readonly<Record<OfferStatus, string>> = {
  DRAFT: 'Brouillon',
  PUBLISHED: 'Publiée',
  CLOSED: 'Fermée',
}

/** Représentation publique en lecture seule exposée par le catalogue (#95, #132, #143). */
export interface CatalogOffer {
  readonly id: number
  readonly title: string
  readonly description: string
  readonly skills: string
  readonly location: string
  readonly start_date: string
  readonly application_deadline: string
  readonly published_at: string | null
  readonly company_name: string
  readonly company_sector: string
  readonly company_city: string
}

export interface CatalogOfferPage {
  readonly count: number
  readonly next: string | null
  readonly previous: string | null
  readonly results: readonly CatalogOffer[]
}

export interface CatalogSearchParams {
  readonly q?: string
  readonly location?: string
  readonly page?: number
}
