import { useEffect, useRef, useState, type FormEvent } from 'react'
import { COMPANY_SECTIONS } from '../components/company/companySections.ts'
import { AppShell } from '../components/layout/AppShell.tsx'
import { OfferContent } from '../components/offers/offerContent.ts'
import { AlertBanner } from '../components/ui/AlertBanner.tsx'
import { FormField } from '../components/ui/FormField.tsx'
import { Icon } from '../components/ui/Icon.tsx'
import '../components/company/company-workspace.css'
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
  CLOSED: 'company-badge-neutral',
}

const OFFER_PHASES = [
  { status: 'DRAFT', label: 'Rédaction' },
  { status: 'PUBLISHED', label: 'Publication' },
  { status: 'CLOSED', label: 'Clôture' },
] as const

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
  const [transitionError, setTransitionError] = useState<string | null>(null)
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
    setTransitionError(null)
  }

  function openTransition(transition: OfferTransition) {
    setErrorMessage(null)
    setTransitionError(null)
    setSuccessMessage(null)
    setPendingTransition(transition)
  }

  async function handleConfirmTransition() {
    if (!offer || !pendingTransition || isTransitioning) return
    const transition = pendingTransition
    setIsTransitioning(true)
    setTransitionError(null)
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
      setTransitionError(describeOfferError(error))
    } finally {
      setIsTransitioning(false)
    }
  }

  const isLoading = offerId !== null && !offer && !errorMessage
  const isEditable = offerId === null || offer?.status === 'DRAFT'
  const hasUnsavedChanges = offer !== null && offer.status === 'DRAFT' && !inputsEqual(values, offer)
  const currentPhase = OFFER_PHASES.findIndex(({ status }) => status === (offer?.status ?? 'DRAFT'))

  if (!user) return null

  return (
    <AppShell
      user={user}
      currentPath={
        offerId === null
          ? '/espace-entreprise/offres/nouvelle'
          : `/espace-entreprise/offres/${offerId}`
      }
      title={offerId === null ? 'Nouvelle offre de stage' : offer?.title || 'Offre de stage'}
      subtitle={isEditable ? 'Préparez la mission et les conditions de candidature.' : offer?.location}
      onNavigate={onNavigate}
      sections={COMPANY_SECTIONS}
      activeSection="offres"
      onSectionChange={(id) => {
        const section = COMPANY_SECTIONS.find((item) => item.id === id)
        if (section) onNavigate(section.path)
      }}
      headerActions={offer ? (
        <span className={`admin-statut ${STATUS_BADGE_CLASSES[offer.status]}`} role="status">
          {OFFER_STATUS_LABELS[offer.status]}
        </span>
      ) : null}
    >
      <div className="company-workspace">
        {errorMessage ? <AlertBanner variant="error" message={errorMessage} /> : null}
        {successMessage ? <AlertBanner variant="success" message={successMessage} /> : null}
        {isLoading ? <p className="company-empty" role="status">Chargement de l’offre…</p> : null}

        {offer || isEditable ? (
          <div className="company-editor-layout">
            {isEditable ? (
              <form id="company-offer-form" className="company-editor-form" onSubmit={handleSubmit} noValidate>
                <fieldset className="company-panel company-editor-section">
                  <legend><Icon name="briefcase" size={18} /> Mission</legend>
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
                </fieldset>
                <fieldset className="company-panel company-editor-section">
                  <legend><Icon name="calendar" size={18} /> Lieu et calendrier</legend>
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
                </fieldset>
                <div className="company-editor-actions">
                  <button
                    type="submit"
                    className="bouton-auth-principal"
                    disabled={isSaving || isTransitioning}
                    aria-busy={isSaving}
                  >
                    <Icon name="check" size={16} />
                    {isSaving ? 'Enregistrement…' : 'Enregistrer le brouillon'}
                  </button>
                </div>
              </form>
            ) : offer ? (
              <section className="company-panel company-offer-reader">
                <OfferContent offer={offer} />
              </section>
            ) : null}

            <aside className="company-editor-sidebar" aria-label="État et aperçu de l’offre">
              <section className="company-panel company-editor-status" aria-labelledby="company-offer-phase">
                <div className="company-panel-head">
                  <h2 id="company-offer-phase"><Icon name="clipboard" size={18} /> Publication</h2>
                </div>
                <ol className="company-phase-list">
                  {OFFER_PHASES.map(({ status, label }, index) => (
                    <li key={status} aria-current={index === currentPhase ? 'step' : undefined} data-complete={index < currentPhase}>
                      <span><Icon name={index < currentPhase ? 'check' : index === 0 ? 'file' : index === 1 ? 'arrowRight' : 'lock'} size={14} /></span>
                      {label}
                    </li>
                  ))}
                </ol>
                {offer?.status === 'DRAFT' ? (
                  <>
                    <button
                      type="button"
                      className="bouton-valider-entreprise"
                      disabled={isSaving || isTransitioning || hasUnsavedChanges}
                      onClick={() => openTransition('publish')}
                    >
                      Publier l’offre
                    </button>
                      <p className="offre-transition-aide">
                        {hasUnsavedChanges
                          ? 'Enregistrez vos modifications avant de publier.'
                          : 'La publication rend l’offre visible dans le catalogue.'}
                      </p>
                  </>
                ) : null}
                {offer?.status === 'PUBLISHED' ? (
                  <>
                    <button
                      type="button"
                      className="bouton-fermer-offre"
                      disabled={isTransitioning}
                      onClick={() => openTransition('close')}
                    >
                      Fermer l’offre
                    </button>
                    <p className="offre-transition-aide">
                      La fermeture retire définitivement l’offre du catalogue.
                    </p>
                  </>
                ) : null}
                {offer?.status === 'CLOSED' ? (
                  <p className="offre-transition-aide">La publication est terminée.</p>
                ) : null}
                {!offer ? (
                  <p className="offre-transition-aide">Enregistrez votre brouillon pour accéder à la publication.</p>
                ) : null}
              </section>

              {isEditable ? (
                <section className="company-panel company-offer-preview" aria-labelledby="company-offer-preview">
                  <div className="company-panel-head">
                    <h2 id="company-offer-preview"><Icon name="eye" size={18} /> Aperçu du catalogue</h2>
                  </div>
                  <div className="company-preview-card">
                    <span className="company-icon-tile"><Icon name="briefcase" /></span>
                    <h3>{values.title.trim() || 'Intitulé du stage'}</h3>
                    {values.location.trim() ? <p><Icon name="pin" size={14} /> {values.location.trim()}</p> : null}
                    {values.description.trim() ? <p className="company-preview-description">{values.description.trim()}</p> : null}
                    <dl>
                      <div><dt>Début du stage</dt><dd>{values.start_date ? <time dateTime={values.start_date}>{values.start_date}</time> : 'À renseigner'}</dd></div>
                      <div><dt>Date limite</dt><dd>{values.application_deadline ? <time dateTime={values.application_deadline}>{values.application_deadline}</time> : 'À renseigner'}</dd></div>
                    </dl>
                  </div>
                </section>
              ) : null}
            </aside>
          </div>
        ) : null}
      </div>

      <dialog
        ref={confirmDialogRef}
        className="admin-dialog company-dialog"
        aria-labelledby="dialog-offre-transition-titre"
        onClose={handleDialogClose}
        onCancel={(event) => {
          event.preventDefault()
          handleCancelTransition()
        }}
      >
        <h2 id="dialog-offre-transition-titre" className="admin-dialog-titre">
          <span className="company-icon-tile"><Icon name={pendingTransition === 'close' ? 'lock' : 'briefcase'} size={20} /></span>
          {pendingTransition === 'publish'
            ? 'Confirmer la publication de l’offre'
            : 'Confirmer la fermeture de l’offre'}
        </h2>
        {offer && pendingTransition ? (
          <div className="admin-dialog-corps">
            {transitionError ? <AlertBanner variant="error" message={transitionError} /> : null}
            <div className="company-dialog-record">
              <span className="company-icon-tile"><Icon name="briefcase" size={17} /></span>
              <div>
                <strong>{offer.title}</strong>
                <span className="company-row-meta">{offer.location}</span>
              </div>
            </div>
            <p>
              {pendingTransition === 'publish'
                ? 'L’offre deviendra visible dans le catalogue. Son contenu sera verrouillé après publication.'
                : 'La fermeture retire définitivement l’offre du catalogue.'}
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
