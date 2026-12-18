import { createElement } from 'react'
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
export function CatalogOfferDetailContent({ offer }: { readonly offer: CatalogOffer }) {
  const rows: ReadonlyArray<readonly [string, string]> = [
    ['Entreprise', offer.company_name],
    ['Secteur', offer.company_sector || 'Non précisé'],
    ['Ville de l’entreprise', offer.company_city || 'Non précisée'],
    ['Lieu du stage', offer.location],
    ['Publiée le', formatPublishedDate(offer.published_at)],
    ['Début du stage', offer.start_date],
    ['Date limite de candidature', offer.application_deadline],
    ['Description', offer.description],
    ['Compétences recherchées', offer.skills || 'Non précisées'],
  ]

  return createElement(
    'article',
    { className: 'offre-contenu', 'aria-label': 'Informations de l’offre de stage' },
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
  )
}
