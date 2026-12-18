import { createElement, type ReactNode } from 'react'
import type { CatalogOffer } from '../../types/offer.ts'

function formatPublishedDate(isoValue: string | null): string {
  if (!isoValue) {
    return 'Non précisée'
  }
  const parsed = new Date(isoValue)
  if (Number.isNaN(parsed.getTime())) {
    return isoValue
  }
  return new Intl.DateTimeFormat('fr-FR', { dateStyle: 'long' }).format(parsed)
}

/**
 * Détail d'une offre du catalogue en texte brut (AS-ENT03 / #132 / #143).
 * Écrit sans JSX pour être vérifié directement par les tests Node de rendu statique.
 */
export function CatalogOfferDetailContent({ offer, companyMark }: {
  readonly offer: CatalogOffer
  readonly companyMark?: ReactNode
}) {
  const rows: ReadonlyArray<readonly [string, string]> = [
    ['Ville de l’entreprise', offer.company_city || 'Non précisée'],
    ['Lieu du stage', offer.location],
    ['Publiée le', formatPublishedDate(offer.published_at)],
    ['Début du stage', offer.start_date],
    ['Date limite de candidature', offer.application_deadline],
  ]

  return createElement(
    'div',
    { className: 'offre-contenu', 'aria-label': 'Informations de l’offre de stage' },
    createElement(
      'header', { className: 'offer-detail-company' }, companyMark,
      createElement('div', null,
        createElement('h2', null, offer.company_name),
        offer.company_sector ? createElement('p', null, offer.company_sector) : null,
      ),
    ),
    createElement(
      'dl',
      { className: 'catalogue-detail-liste' },
      rows.map(([label, value]) =>
        createElement(
          'div',
          { key: label, className: 'catalogue-detail-item' },
          createElement('dt', null, label),
          createElement('dd', null, value),
        ),
      ),
    ),
    createElement('section', { className: 'offer-detail-prose' },
      createElement('h3', null, 'Mission du stage'),
      createElement('p', null, offer.description),
    ),
    createElement('section', { className: 'offer-detail-prose' },
      createElement('h3', null, 'Compétences recherchées'),
      createElement('p', null, offer.skills || 'Non précisées'),
    ),
  )
}
