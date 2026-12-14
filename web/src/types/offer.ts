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
