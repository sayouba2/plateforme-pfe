import type { OfferInput } from '../types/offer.ts'

export const OFFER_LIMITS = {
  title: { min: 3, max: 150 },
  description: { min: 10, max: 5000 },
  skills: { min: 0, max: 1000 },
  location: { min: 2, max: 150 },
} as const

export type OfferFormErrors = Partial<Record<keyof OfferInput, string>>

/** Aide à la saisie uniquement : le serveur revalide tout. */
export function validateOfferForm(values: OfferInput): OfferFormErrors {
  const errors: OfferFormErrors = {}
  for (const field of ['title', 'description', 'skills', 'location'] as const) {
    const { min, max } = OFFER_LIMITS[field]
    const length = values[field].trim().length
    if (length < min) {
      errors[field] = `Saisissez au moins ${min} caractères.`
    } else if (length > max) {
      errors[field] = `Ne dépassez pas ${max} caractères.`
    }
  }
  if (!values.start_date) {
    errors.start_date = 'Indiquez la date de début.'
  }
  if (!values.application_deadline) {
    errors.application_deadline = 'Indiquez la date limite de candidature.'
  } else if (values.start_date && values.application_deadline > values.start_date) {
    errors.application_deadline = 'La date limite doit précéder le début du stage.'
  }
  return errors
}
