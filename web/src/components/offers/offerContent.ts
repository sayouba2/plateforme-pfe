import { createElement } from 'react'
import { OFFER_STATUS_LABELS, type Offer } from '../../types/offer.ts'

/**
 * Affichage d'une offre en texte brut (AS-ENT03) : React échappe chaque valeur.
 * Écrit sans JSX pour être rendu directement par les tests Node.
 */
export function OfferContent({ offer }: { readonly offer: Offer }) {
  const rows: ReadonlyArray<readonly [string, string]> = [
    ['Entreprise', offer.company_name],
    ['État', OFFER_STATUS_LABELS[offer.status]],
    ...(offer.published_at ? ([['Publiée le', offer.published_at]] as const) : []),
    ['Lieu', offer.location],
    ['Début du stage', offer.start_date],
    ['Date limite de candidature', offer.application_deadline],
    ['Description', offer.description],
    ['Compétences', offer.skills || 'Non précisées'],
  ]
  return createElement(
    'article',
    { className: 'offre-contenu', 'aria-label': 'Offre enregistrée' },
    createElement('h2', null, offer.title),
    createElement(
      'dl',
      null,
      rows.map(([label, value]) =>
        createElement(
          'div',
          { key: label },
          createElement('dt', null, label),
          createElement('dd', null, value),
        ),
      ),
    ),
  )
}
