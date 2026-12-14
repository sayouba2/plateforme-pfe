import { useEffect, useRef, useState, type FormEvent } from 'react'
import { OfferContent } from '../components/offers/offerContent.ts'
import { AlertBanner } from '../components/ui/AlertBanner.tsx'
import { FormField } from '../components/ui/FormField.tsx'
import { offerService } from '../services/offerService.ts'
import { ApiClientError } from '../types/auth.ts'
import type { Offer, OfferInput } from '../types/offer.ts'
import {
  OFFER_LIMITS,
  validateOfferForm,
  type OfferFormErrors,
} from '../validation/offerValidation.ts'
import { describeOfferError } from './offerErrors.ts'

interface OfferFormPageProps {
  /** null pour une nouvelle offre. */
  readonly offerId: number | null
  readonly onNavigate: (path: string, options?: { readonly replace?: boolean }) => void
}

const EMPTY: OfferInput = {
  title: '',
  description: '',
  skills: '',
  location: '',
  start_date: '',
  application_deadline: '',
}

interface TextAreaProps {
  readonly id: string
  readonly label: string
  readonly value: string
  readonly maxLength: number
  readonly error: string | undefined
  readonly required?: boolean
  readonly onChange: (value: string) => void
}

function TextArea({ id, label, value, maxLength, error, required, onChange }: TextAreaProps) {
  return (
    <div className="champ">
      <label className="champ-label" htmlFor={id}>
        {label}
        {required ? (
          <span className="champ-requis" aria-hidden="true">
            {' '}
            *
          </span>
        ) : null}
      </label>
      <textarea
        id={id}
        className={`champ-input champ-zone${error ? ' champ-input--erreur' : ''}`}
        value={value}
        maxLength={maxLength}
        required={required}
        rows={id === 'offer-description' ? 8 : 3}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
        onChange={(event) => onChange(event.target.value)}
      />
      {error ? (
        <p id={`${id}-error`} className="champ-erreur">
          {error}
        </p>
      ) : null}
    </div>
  )
}

export function OfferFormPage({ offerId, onNavigate }: OfferFormPageProps) {
  const [offer, setOffer] = useState<Offer | null>(null)
  const [values, setValues] = useState<OfferInput>(EMPTY)
  const [errors, setErrors] = useState<OfferFormErrors>({})
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [successMessage, setSuccessMessage] = useState<string | null>(null)
  const [isSaving, setIsSaving] = useState(false)
  // Évite de relire l'offre qui vient d'être créée quand l'adresse prend son identifiant.
  const loadedId = useRef<number | null>(null)

  useEffect(() => {
    if (offerId === null || loadedId.current === offerId) return
    const controller = new AbortController()
    offerService.get(offerId, controller.signal).then(
      (result) => {
        if (controller.signal.aborted) return
        loadedId.current = result.id
        setOffer(result)
        setValues(result)
      },
      (error: unknown) => {
        if (!controller.signal.aborted) setErrorMessage(describeOfferError(error))
      },
    )
    return () => controller.abort()
  }, [offerId])

  function update(field: keyof OfferInput, value: string) {
    setValues((previous) => ({ ...previous, [field]: value }))
    setErrors((previous) => {
      const next = { ...previous }
      delete next[field]
      return next
    })
    setSuccessMessage(null)
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (isSaving) return
    setErrorMessage(null)
    setSuccessMessage(null)
    const validationErrors = validateOfferForm(values)
    setErrors(validationErrors)
    if (Object.keys(validationErrors).length > 0) return

    setIsSaving(true)
    try {
      const saved = offer
        ? await offerService.update(offer.id, values)
        : await offerService.create(values)
      loadedId.current = saved.id
      setOffer(saved)
      setValues(saved)
      setSuccessMessage('Brouillon enregistré.')
      if (!offer) {
        onNavigate(`/espace-entreprise/offres/${saved.id}`, { replace: true })
      }
    } catch (error) {
      if (error instanceof ApiClientError) {
        setErrors(
          Object.fromEntries(
            Object.entries(error.fieldErrors).map(([field, messages]) => [field, messages[0]]),
          ),
        )
      }
      setErrorMessage(describeOfferError(error))
    } finally {
      setIsSaving(false)
    }
  }

  const isLoading = offerId !== null && !offer && !errorMessage
  const isEditable = offerId === null || offer?.status === 'DRAFT'

  return (
    <div className="espace-ecran">
      <main className="espace-centreur">
        <section className="espace-carte" aria-labelledby="offre-titre">
          <div className="espace-barre-haut">
            <a
              className="lien-texte"
              href="/espace-entreprise"
              onClick={(event) => {
                event.preventDefault()
                onNavigate('/espace-entreprise')
              }}
            >
              ← Mes offres
            </a>
          </div>
          <h1 id="offre-titre" className="espace-titre">
            {offerId === null ? 'Nouvelle offre' : 'Offre de stage'}
          </h1>

          {errorMessage ? <AlertBanner variant="error" message={errorMessage} /> : null}
          {successMessage ? <AlertBanner variant="success" message={successMessage} /> : null}
          {isLoading ? <AlertBanner variant="info" message="Chargement…" /> : null}

          {isEditable ? (
            <form className="formulaire" onSubmit={handleSubmit} noValidate>
              <FormField
                id="offer-title"
                name="title"
                label="Titre"
                value={values.title}
                onChange={(value) => update('title', value)}
                error={errors.title}
                maxLength={OFFER_LIMITS.title.max}
                required
              />
              <TextArea
                id="offer-description"
                label="Description"
                value={values.description}
                maxLength={OFFER_LIMITS.description.max}
                error={errors.description}
                onChange={(value) => update('description', value)}
                required
              />
              <TextArea
                id="offer-skills"
                label="Compétences (facultatif)"
                value={values.skills}
                maxLength={OFFER_LIMITS.skills.max}
                error={errors.skills}
                onChange={(value) => update('skills', value)}
              />
              <FormField
                id="offer-location"
                name="location"
                label="Lieu"
                value={values.location}
                onChange={(value) => update('location', value)}
                error={errors.location}
                maxLength={OFFER_LIMITS.location.max}
                required
              />
              <div className="champs-doubles">
                <FormField
                  id="offer-start"
                  name="start_date"
                  type="date"
                  label="Début du stage"
                  value={values.start_date}
                  onChange={(value) => update('start_date', value)}
                  error={errors.start_date}
                  required
                />
                <FormField
                  id="offer-deadline"
                  name="application_deadline"
                  type="date"
                  label="Limite de candidature"
                  value={values.application_deadline}
                  onChange={(value) => update('application_deadline', value)}
                  error={errors.application_deadline}
                  required
                />
              </div>
              <button
                type="submit"
                className="bouton-auth-principal"
                disabled={isSaving}
                aria-busy={isSaving}
              >
                {isSaving ? 'Enregistrement…' : 'Enregistrer le brouillon'}
              </button>
            </form>
          ) : null}

          {offer ? <OfferContent offer={offer} /> : null}
        </section>
      </main>
    </div>
  )
}
