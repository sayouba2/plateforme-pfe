import { useEffect, useRef, useState, type FormEvent } from 'react'
import { AppShell } from '../components/layout/AppShell.tsx'
import { OfferContent } from '../components/offers/offerContent.ts'
import { AlertBanner } from '../components/ui/AlertBanner.tsx'
import { FormField } from '../components/ui/FormField.tsx'
import { useAuth } from '../context/useAuth.ts'
import { offerService, toOfferInput } from '../services/offerService.ts'
import { ApiClientError } from '../types/auth.ts'
import { OFFER_STATUS_LABELS, type Offer, type OfferInput } from '../types/offer.ts'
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

type OfferTransition = 'publish' | 'close'

const EMPTY: OfferInput = {
  title: '',
  description: '',
  skills: '',
  location: '',
  start_date: '',
  application_deadline: '',
}

const STATUS_BADGE_CLASSES: Readonly<Record<Offer['status'], string>> = {
  DRAFT: 'admin-statut--attente',
  PUBLISHED: 'admin-statut--succes',
  CLOSED: 'admin-statut--refus',
}

function inputsEqual(a: OfferInput, b: OfferInput): boolean {
  const cleanA = toOfferInput(a)
  const cleanB = toOfferInput(b)
  return (
    cleanA.title === cleanB.title &&
    cleanA.description === cleanB.description &&
    cleanA.skills === cleanB.skills &&
    cleanA.location === cleanB.location &&
    cleanA.start_date === cleanB.start_date &&
    cleanA.application_deadline === cleanB.application_deadline
  )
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
  const { user } = useAuth()
  const [offer, setOffer] = useState<Offer | null>(null)
  const [values, setValues] = useState<OfferInput>(EMPTY)
  const [errors, setErrors] = useState<OfferFormErrors>({})
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [successMessage, setSuccessMessage] = useState<string | null>(null)
  const [isSaving, setIsSaving] = useState(false)
  const [pendingTransition, setPendingTransition] = useState<OfferTransition | null>(null)
  const [isTransitioning, setIsTransitioning] = useState(false)
  const confirmDialogRef = useRef<HTMLDialogElement | null>(null)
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

  useEffect(() => {
    const dialog = confirmDialogRef.current
    if (!dialog) {
      return
    }
    if (pendingTransition && !dialog.open) {
      dialog.showModal()
    } else if (!pendingTransition && dialog.open) {
      dialog.close()
    }
  }, [pendingTransition])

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
    if (isSaving || isTransitioning) return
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

  function handleDialogClose() {
    const dialog = confirmDialogRef.current
    if (dialog) {
      dialog.returnValue = ''
    }
    if (!isTransitioning) {
      setPendingTransition(null)
    }
  }

  function handleCancelTransition() {
    if (isTransitioning) return
    const dialog = confirmDialogRef.current
    if (dialog && dialog.open) {
      dialog.close()
    }
    setPendingTransition(null)
  }

  async function handleConfirmTransition() {
    if (!offer || !pendingTransition || isTransitioning) return
    const transition = pendingTransition
    setIsTransitioning(true)
    setErrorMessage(null)
    setSuccessMessage(null)
    try {
      const updated =
        transition === 'publish'
          ? await offerService.publish(offer.id)
          : await offerService.close(offer.id)
      loadedId.current = updated.id
      setOffer(updated)
      setValues(updated)
      setPendingTransition(null)
      setSuccessMessage(
        transition === 'publish'
          ? 'Offre publiée. Elle est désormais ouverte dans le catalogue.'
          : 'Offre fermée. Elle a été retirée du catalogue.',
      )
    } catch (error) {
      setPendingTransition(null)
      setErrorMessage(describeOfferError(error))
    } finally {
      setIsTransitioning(false)
    }
  }

  const isLoading = offerId !== null && !offer && !errorMessage
  const isEditable = offerId === null || offer?.status === 'DRAFT'
  const hasUnsavedChanges = offer !== null && offer.status === 'DRAFT' && !inputsEqual(values, offer)

  if (!user) return null

  return (
    <AppShell
      user={user}
      currentPath={
        offerId === null
          ? '/espace-entreprise/offres/nouvelle'
          : `/espace-entreprise/offres/${offerId}`
      }
      title={offerId === null ? 'Créer une nouvelle offre de stage' : offer?.title || 'Offre de stage'}
      subtitle="Rédigez votre offre en brouillon puis publiez-la dans le catalogue officiel."
      onNavigate={onNavigate}
      headerActions={
        <div className="app-header-actions-group">
          <a
            className="bouton-secondaire-espace"
            href="/espace-entreprise"
            onClick={(event) => {
              event.preventDefault()
              onNavigate('/espace-entreprise')
            }}
          >
            ← Retour à mes offres
          </a>
          {offer ? (
            <span className={`admin-statut ${STATUS_BADGE_CLASSES[offer.status]}`} role="status">
              {OFFER_STATUS_LABELS[offer.status]}
            </span>
          ) : null}
        </div>
      }
    >
      <section className="admin-carte" aria-labelledby="offre-titre">
        <h2 id="offre-titre" className="admin-section-titre">
          {offerId === null ? 'Informations de l’offre' : 'Gestion de l’offre'}
        </h2>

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
                disabled={isSaving || isTransitioning}
                aria-busy={isSaving}
              >
                {isSaving ? 'Enregistrement…' : 'Enregistrer le brouillon'}
              </button>
            </form>
          ) : null}

          {offer && offer.status === 'DRAFT' ? (
            <div className="offre-actions-statut">
              <button
                type="button"
                className="bouton-valider-entreprise"
                disabled={isSaving || isTransitioning || hasUnsavedChanges}
                onClick={() => {
                  setErrorMessage(null)
                  setSuccessMessage(null)
                  setPendingTransition('publish')
                }}
              >
                Publier l’offre
              </button>
              {hasUnsavedChanges ? (
                <p className="offre-transition-aide">
                  Enregistrez vos modifications avant de publier ce brouillon.
                </p>
              ) : (
                <p className="offre-transition-aide">
                  Une fois publiée, l’offre ne pourra plus être modifiée.
                </p>
              )}
            </div>
          ) : null}

          {offer && offer.status === 'PUBLISHED' ? (
            <div className="offre-actions-statut">
              <button
                type="button"
                className="bouton-fermer-offre"
                disabled={isTransitioning}
                onClick={() => {
                  setErrorMessage(null)
                  setSuccessMessage(null)
                  setPendingTransition('close')
                }}
              >
                Fermer l’offre
              </button>
              <p className="offre-transition-aide">
                La fermeture retire définitivement l’offre du catalogue.
              </p>
            </div>
          ) : null}

          {offer && offer.status === 'CLOSED' ? (
            <p className="offre-transition-aide">
              Cette offre est fermée : elle ne peut plus être modifiée ni republiée.
            </p>
          ) : null}

          {offer ? <OfferContent offer={offer} /> : null}
        </section>

        <dialog
          ref={confirmDialogRef}
          className="admin-dialog"
          aria-labelledby="dialog-offre-transition-titre"
          onClose={handleDialogClose}
        >
          <h2 id="dialog-offre-transition-titre" className="admin-dialog-titre">
            {pendingTransition === 'publish'
              ? 'Confirmer la publication de l’offre'
              : 'Confirmer la fermeture de l’offre'}
          </h2>
          {offer && pendingTransition ? (
            <div className="admin-dialog-corps">
              <p>
                {pendingTransition === 'publish'
                  ? `Vous êtes sur le point de publier l’offre « ${offer.title} ». Elle deviendra visible dans le catalogue et ne sera plus modifiable.`
                  : `Vous êtes sur le point de fermer définitivement l’offre « ${offer.title} ». Elle sera retirée du catalogue et ne pourra plus être republiée.`}
              </p>
            </div>
          ) : null}
          <div className="admin-dialog-actions">
            <button
              type="button"
              className="bouton-secondaire-espace"
              onClick={handleCancelTransition}
              disabled={isTransitioning}
              autoFocus
            >
              Annuler
            </button>
            <button
              type="button"
              className={
                pendingTransition === 'close' ? 'bouton-fermer-offre' : 'bouton-valider-entreprise'
              }
              onClick={handleConfirmTransition}
              disabled={isTransitioning || !offer || !pendingTransition}
            >
              {isTransitioning
                ? 'Traitement…'
                : pendingTransition === 'publish'
                  ? 'Confirmer la publication'
                  : 'Confirmer la fermeture'}
            </button>
          </div>
        </dialog>
    </AppShell>
  )
}
