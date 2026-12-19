import { useEffect, useRef, useState } from 'react'
import { recruitmentService, type RecruitmentService } from '../../services/recruitmentService.ts'
import type { PaginatedResponse } from '../../types/admin.ts'
import { ApiClientError } from '../../types/auth.ts'
import {
  APPLICATION_STATUS_LABELS,
  CONVENTION_STATUS_LABELS,
  type AdminApplication,
  type ApplicationStatus,
} from '../../types/internships.ts'
import { OFFER_STATUS_LABELS, type Offer } from '../../types/offer.ts'
import { AiScoreCard } from '../recruitment/AiScoreCard.tsx'
import { ApplicationStepper } from '../recruitment/ApplicationStepper.tsx'
import { statusBadgeClass } from '../recruitment/statusBadge.ts'
import { AlertBanner } from '../ui/AlertBanner.tsx'
import { FilterDisclosure } from '../ui/FilterDisclosure.tsx'
import { Icon } from '../ui/Icon.tsx'
import { IconButton } from '../ui/IconButton.tsx'
import { IconLink } from '../ui/IconLink.tsx'
import { CompanyCandidateBoard } from './CompanyCandidateBoard.tsx'
import { displayPersonName, personInitials } from './companyIdentity.ts'

type StageActionKind = 'preselectionnee' | 'entretien' | 'acceptee' | 'refusee'

interface PendingAction {
  readonly application: AdminApplication
  readonly kind: StageActionKind
}

const ACTION_CONFIG: Readonly<
  Record<
    StageActionKind,
    {
      readonly title: string
      readonly confirmLabel: string
      readonly buttonClass: string
      readonly placeholder: string
    }
  >
> = {
  preselectionnee: {
    title: 'Présélectionner ce candidat',
    confirmLabel: 'Confirmer la présélection et notifier',
    buttonClass: 'bouton-valider-entreprise',
    placeholder: 'Ex. Votre profil a retenu notre attention, nous revenons vers vous rapidement.',
  },
  entretien: {
    title: 'Convoquer en entretien',
    confirmLabel: 'Planifier l’entretien et envoyer l’e-mail',
    buttonClass: 'bouton-valider-entreprise',
    placeholder: 'Ex. Entretien technique mardi 10 mars à 14h30 (lien visio ou adresse).',
  },
  acceptee: {
    title: 'Accepter la candidature et générer la convention',
    confirmLabel: 'Confirmer l’acceptation et notifier',
    buttonClass: 'bouton-valider-entreprise',
    placeholder: 'Ex. Bienvenue dans notre équipe ! Nous préparons votre convention.',
  },
  refusee: {
    title: 'Refuser la candidature',
    confirmLabel: 'Confirmer le refus et envoyer l’e-mail',
    buttonClass: 'bouton-fermer-offre',
    placeholder: 'Motif ou message courtois facultatif transmis au candidat…',
  },
}

function splitSkills(raw: string | undefined): readonly string[] {
  if (!raw) return []
  return raw
    .split(/[,;\n]+/)
    .map((s) => s.trim())
    .filter(Boolean)
}

interface CompanyApplicationsPanelProps {
  readonly offers: readonly Offer[]
  readonly selectedOfferId: number | null
  readonly onSelectOffer: (offerId: number) => void
  readonly onOpenOffers: () => void
  readonly onOpenConventions: () => void
  readonly onConventionCreated: () => void
  readonly service?: RecruitmentService
}

export function CompanyApplicationsPanel({
  offers,
  selectedOfferId,
  onSelectOffer,
  onOpenOffers,
  onOpenConventions,
  onConventionCreated,
  service = recruitmentService,
}: CompanyApplicationsPanelProps) {
  const [applicationPage, setApplicationPage] = useState<PaginatedResponse<AdminApplication> | null>(null)
  const [pageNumber, setPageNumber] = useState(1)
  const [selectedCandidateId, setSelectedCandidateId] = useState<number | null>(null)
  const [view, setView] = useState<'dossiers' | 'etapes'>('dossiers')
  const [statusFilter, setStatusFilter] = useState<ApplicationStatus | ''>('')
  const [isLoading, setIsLoading] = useState(true)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const [successMessage, setSuccessMessage] = useState<string | null>(null)
  const [scoringId, setScoringId] = useState<number | null>(null)
  const [pendingAction, setPendingAction] = useState<PendingAction | null>(null)
  const [actionNote, setActionNote] = useState('')
  const [isSubmittingAction, setIsSubmittingAction] = useState(false)
  const [reloadTick, setReloadTick] = useState(0)
  const dialogRef = useRef<HTMLDialogElement | null>(null)
  const shouldFocusCandidate = useRef(false)

  const activeOffer = offers.find((offer) => offer.id === selectedOfferId) ?? offers[0]
  const activeOfferId = activeOffer?.id ?? null
  const applications = applicationPage?.results ?? []

  useEffect(() => {
    if (activeOfferId === null) return
    const controller = new AbortController()
    let active = true
    async function loadApplications(offerId: number) {
      setIsLoading(true)
      setErrorMessage(null)
      try {
        const page = await service.listOfferApplications(offerId, pageNumber, controller.signal)
        if (!active || controller.signal.aborted) return
        setApplicationPage(page)
      } catch (err: unknown) {
        if (!active || controller.signal.aborted) return
        setApplicationPage(null)
        setErrorMessage(
          err instanceof ApiClientError
            ? err.message
            : 'Impossible de charger les candidatures de cette offre.',
        )
      } finally {
        if (active && !controller.signal.aborted) setIsLoading(false)
      }
    }
    void loadApplications(activeOfferId)
    return () => {
      active = false
      controller.abort()
    }
  }, [activeOfferId, pageNumber, reloadTick, service])

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    if (pendingAction && !dialog.open) {
      dialog.showModal()
    } else if (!pendingAction && dialog.open) {
      dialog.close()
    }
  }, [pendingAction])

  function openAction(application: AdminApplication, kind: StageActionKind) {
    setErrorMessage(null)
    setSuccessMessage(null)
    setActionError(null)
    setActionNote('')
    setPendingAction({ application, kind })
  }

  function closeAction() {
    if (isSubmittingAction) return
    const dialog = dialogRef.current
    if (dialog && dialog.open) {
      dialog.close()
    }
    setPendingAction(null)
    setActionNote('')
    setActionError(null)
  }

  async function handleConfirmAction() {
    if (!pendingAction || isSubmittingAction) return
    setIsSubmittingAction(true)
    setActionError(null)
    setSuccessMessage(null)
    const { application, kind } = pendingAction
    try {
      let updated: AdminApplication
      if (kind === 'preselectionnee' || kind === 'entretien') {
        updated = await service.advanceApplication(application.id, kind, actionNote)
      } else if (kind === 'acceptee') {
        updated = await service.acceptApplication(application.id, actionNote)
        onConventionCreated()
      } else {
        updated = await service.rejectApplication(application.id, actionNote)
      }
      setApplicationPage((page) => {
        if (!page) return page
        const results = page.results.map((item) => (item.id === updated.id ? updated : item))
        return { ...page, results }
      })
      setSuccessMessage(
        `Candidature de ${application.student.first_name} ${application.student.last_name} mise à jour (« ${APPLICATION_STATUS_LABELS[updated.statut]} »). Un e-mail automatique a été envoyé au candidat.`,
      )
      setPendingAction(null)
      setActionNote('')
    } catch (err) {
      setActionError(
        err instanceof ApiClientError
          ? err.message
          : 'Impossible de mettre à jour le statut de la candidature.',
      )
    } finally {
      setIsSubmittingAction(false)
    }
  }

  async function handleComputeScore(applicationId: number) {
    if (scoringId !== null) return
    setScoringId(applicationId)
    setErrorMessage(null)
    setSuccessMessage(null)
    try {
      const result = await service.computeCandidateAiScore(applicationId)
      setApplicationPage((page) => {
        if (!page) return page
        const results = page.results.map((item) =>
          item.id === applicationId
            ? {
                ...item,
                score_ia: result.score,
                points_forts_ia: result.points_forts,
                lacunes_ia: result.competences_manquantes,
                justification_ia: result.justification,
                modele_ia_version: result.modele_version,
                prompt_ia_version: result.prompt_version,
                score_ia_calcule_le: result.calcule_le,
              }
            : item,
        )
        return { ...page, results }
      })
      setSuccessMessage(
        `Score de compatibilité OpenAI calculé : ${result.score}/100 (analyse consultative sur données anonymisées).`,
      )
    } catch (err) {
      setErrorMessage(
        err instanceof ApiClientError
          ? err.message
          : 'Impossible de calculer le score de compatibilité OpenAI.',
      )
    } finally {
      setScoringId(null)
    }
  }

  const filtered = statusFilter
    ? applications.filter((item) => item.statut === statusFilter)
    : applications
  const applicationCount = applicationPage?.count ?? 0
  const cand = filtered.find((candidate) => candidate.id === selectedCandidateId) ?? filtered[0]
  const profile = cand?.student_profile
  const skillChips = splitSkills(profile?.competences)
  const isActive =
    cand?.statut === 'soumise' || cand?.statut === 'preselectionnee' || cand?.statut === 'entretien'

  function changeApplicationPage(nextPage: number) {
    setApplicationPage(null)
    setSelectedCandidateId(null)
    setSuccessMessage(null)
    setIsLoading(true)
    setPageNumber(nextPage)
  }

  if (offers.length === 0) {
    return (
      <section className="company-panel">
        <div className="company-panel-head">
          <h2>Candidatures reçues</h2>
        </div>
        <div className="company-empty">
          <span className="company-icon-tile"><Icon name="users" size={22} /></span>
          <strong>Aucune offre à examiner</strong>
          <p>Publiez une offre de stage pour recevoir des candidatures.</p>
          <button type="button" className="bouton-secondaire-espace" onClick={onOpenOffers}>
            Voir mes offres
          </button>
        </div>
      </section>
    )
  }

  return (
    <section className="company-panel" aria-labelledby="titre-candidatures-entreprise">
      <div className="company-panel-head">
        <div>
          <h2 id="titre-candidatures-entreprise"><Icon name="users" size={20} /> Candidatures par offre</h2>
          <p>Choisissez une offre pour consulter les dossiers et mettre à jour leurs étapes.</p>
        </div>
        <IconButton
          icon="refresh"
          label="Actualiser les candidatures"
          onClick={() => setReloadTick((prev) => prev + 1)}
          disabled={isLoading}
        />
      </div>

      <FilterDisclosure label="Filtrer les candidatures" activeCount={statusFilter ? 1 : 0}>
        <div className="company-filters">
          <div className="champ">
            <label className="champ-label" htmlFor="filtre-offre-entreprise">
              Offre sélectionnée
            </label>
            <select
              id="filtre-offre-entreprise"
              className="champ-input"
              value={activeOfferId ?? ''}
              onChange={(event) => {
                changeApplicationPage(1)
                setStatusFilter('')
                onSelectOffer(Number(event.target.value))
              }}
            >
              {offers.map((offer) => (
                <option key={offer.id} value={offer.id}>
                  {offer.title} ({OFFER_STATUS_LABELS[offer.status]}
                  {offer.applications_count !== undefined
                    ? ` · ${offer.applications_count} candidature${offer.applications_count > 1 ? 's' : ''}`
                    : ''}
                  )
                </option>
              ))}
            </select>
          </div>

          <div className="champ">
            <label className="champ-label" htmlFor="filtre-etape-candidature">
              Filtrer par étape
            </label>
            <select
              id="filtre-etape-candidature"
              className="champ-input"
              value={statusFilter}
              onChange={(event) => setStatusFilter(event.target.value as ApplicationStatus | '')}
            >
              <option value="">Toutes les étapes</option>
              {Object.entries(APPLICATION_STATUS_LABELS).map(([status, label]) => (
                <option key={status} value={status}>{label}</option>
              ))}
            </select>
          </div>
        </div>
      </FilterDisclosure>
      {activeOffer ? (
        <p className="company-active-offer"><Icon name="briefcase" size={15} /> {activeOffer.title}</p>
      ) : null}

      {successMessage ? <AlertBanner variant="success" message={successMessage} /> : null}
      {errorMessage ? <AlertBanner variant="error" message={errorMessage} /> : null}
      {isLoading ? (
        <p className="company-empty" role="status">Chargement des candidatures…</p>
      ) : null}

      {!isLoading && applicationPage ? (
        <div className="company-candidate-toolbar">
          <div className="company-view-switch" role="group" aria-label="Mode d’affichage des candidatures">
            <button type="button" aria-pressed={view === 'dossiers'} onClick={() => setView('dossiers')}>
              <Icon name="file" size={16} /> Dossiers
            </button>
            <button type="button" aria-pressed={view === 'etapes'} onClick={() => setView('etapes')}>
              <Icon name="dashboard" size={16} /> Étapes
            </button>
          </div>
          {view === 'etapes' ? (
            <span className="company-row-meta">Candidatures affichées sur cette page</span>
          ) : null}
        </div>
      ) : null}

      {!isLoading && view === 'etapes' && applicationPage ? (
        <CompanyCandidateBoard
          candidates={applications}
          statusFilter={statusFilter}
          onSelectCandidate={(candidateId) => {
            shouldFocusCandidate.current = true
            setSelectedCandidateId(candidateId)
            setSuccessMessage(null)
            setView('dossiers')
          }}
        />
      ) : null}

      {!isLoading && view === 'dossiers' && cand ? (
        <div className="company-candidate-layout">
          <div className="company-candidate-index">
            <p className="company-candidate-count">
              {statusFilter
                ? `${filtered.length} résultat${filtered.length === 1 ? '' : 's'} sur cette page`
                : `${applicationCount} candidature${applicationCount === 1 ? '' : 's'}`}
            </p>
            <ul aria-label="Liste des candidats">
              {filtered.map((candidate) => (
                <li key={candidate.id}>
                  <button
                    type="button"
                    aria-pressed={candidate.id === cand.id}
                    aria-controls="dossier-candidature"
                    onClick={() => {
                      setSelectedCandidateId(candidate.id)
                      setSuccessMessage(null)
                    }}
                  >
                    <span className="company-avatar" aria-hidden="true">{personInitials(candidate.student)}</span>
                    <span className="company-board-person">
                      <strong>{displayPersonName(candidate.student)}</strong>
                      <small>{APPLICATION_STATUS_LABELS[candidate.statut]}</small>
                    </span>
                    <Icon name="chevronRight" size={14} />
                  </button>
                </li>
              ))}
            </ul>
          </div>
          <article id="dossier-candidature" aria-labelledby="nom-candidat" className="candidate-card">
            <div className="candidate-card-head company-candidate-header">
              <div className="company-candidate-person">
                <span className="company-avatar" aria-hidden="true">{personInitials(cand.student)}</span>
                <div>
                  <div className="candidate-title-row">
                    <h3
                      id="nom-candidat"
                      className="candidate-name"
                      tabIndex={-1}
                      ref={(heading) => {
                        if (heading && shouldFocusCandidate.current) {
                          shouldFocusCandidate.current = false
                          heading.focus()
                        }
                      }}
                    >
                      {displayPersonName(cand.student)}
                    </h3>
                    <span className={`admin-statut ${statusBadgeClass(cand.statut)}`}>
                      {APPLICATION_STATUS_LABELS[cand.statut]}
                    </span>
                    {typeof cand.score_ia === 'number' ? (
                      <span className="candidate-score-mini">IA : {cand.score_ia}/100</span>
                    ) : null}
                  </div>
                  <p className="candidate-sub">
                    {cand.student.email}
                    {profile?.filiere ? ` · ${profile.filiere}` : ''}
                    {profile?.niveau ? ` · ${profile.niveau}` : ''}
                    {profile?.ville ? ` · ${profile.ville}` : ''}
                  </p>
                </div>
              </div>
              <div className="candidate-head-actions">
                <IconLink
                  icon="download"
                  label={`Télécharger le CV (${Math.max(1, Math.round(cand.cv_taille / 1024))} Ko)`}
                  href={service.cvDownloadUrl(cand.id)}
                  target="_blank"
                  rel="noopener noreferrer"
                />
              </div>
            </div>

            {isActive ? (
              <div className="candidate-actions-bar">
                {cand.statut === 'soumise' ? (
                  <button
                    type="button"
                    className="bouton-secondaire-espace"
                    onClick={() => openAction(cand, 'preselectionnee')}
                  >
                    Présélectionner
                  </button>
                ) : null}
                {cand.statut === 'soumise' || cand.statut === 'preselectionnee' ? (
                  <button
                    type="button"
                    className="bouton-secondaire-espace"
                    onClick={() => openAction(cand, 'entretien')}
                  >
                    Convoquer en entretien
                  </button>
                ) : null}
                <button
                  type="button"
                  className="bouton-valider-entreprise"
                  onClick={() => openAction(cand, 'acceptee')}
                >
                  Accepter et générer la convention
                </button>
                <button
                  type="button"
                  className="bouton-fermer-offre"
                  onClick={() => openAction(cand, 'refusee')}
                >
                  Refuser
                </button>
              </div>
            ) : null}

            <dl className="candidate-info-grid">
              <div>
                <dt>Filière &amp; niveau</dt>
                <dd>
                  {profile?.filiere || profile?.niveau
                    ? `${profile.filiere || '—'}${profile.niveau ? ` (${profile.niveau})` : ''}`
                    : 'Non renseigné'}
                </dd>
              </div>
              <div>
                <dt>Téléphone</dt>
                <dd>{profile?.telephone || 'Non renseigné'}</dd>
              </div>
              <div>
                <dt>Disponibilité</dt>
                <dd>{profile?.disponibilite || 'Non renseignée'}</dd>
              </div>
              <div>
                <dt>Portfolio</dt>
                <dd>
                  {profile?.url_portfolio ? (
                    <a
                      className="lien-texte"
                      href={profile.url_portfolio}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      Consulter le portfolio
                    </a>
                  ) : (
                    'Non renseigné'
                  )}
                </dd>
              </div>
            </dl>

            {skillChips.length > 0 ? (
              <div className="skill-chips" aria-label="Compétences du candidat">
                {skillChips.map((skill) => (
                  <span key={skill} className="skill-chip">
                    {skill}
                  </span>
                ))}
              </div>
            ) : null}

            {profile?.bio ? (
              <div className="candidate-text-block">
                <h4>Présentation du candidat</h4>
                <p>{profile.bio}</p>
              </div>
            ) : null}

            {cand.message_motivation ? (
              <div className="candidate-text-block">
                <h4>Message de motivation</h4>
                <p>{cand.message_motivation}</p>
              </div>
            ) : null}

            <AiScoreCard
              score={cand.score_ia}
              strengths={cand.points_forts_ia ?? []}
              missingSkills={cand.lacunes_ia ?? []}
              justification={cand.justification_ia ?? ''}
              modelVersion={cand.modele_ia_version ?? ''}
              computedAt={cand.score_ia_calcule_le ?? null}
              isLoading={scoringId === cand.id}
              onCompute={() => void handleComputeScore(cand.id)}
            />

            <ApplicationStepper
              status={cand.statut}
              history={cand.historique_etapes ?? []}
            />

            {cand.convention_id ? (
              <div className="candidate-convention-info">
                <p>
                  Convention n°{cand.convention_id} ·{' '}
                  <strong>
                    {cand.convention_statut
                      ? CONVENTION_STATUS_LABELS[cand.convention_statut]
                      : 'Générée'}
                  </strong>
                </p>
                <button
                  type="button"
                  className="bouton-secondaire-espace"
                  onClick={onOpenConventions}
                >
                  Voir les conventions
                </button>
              </div>
            ) : null}

          </article>
        </div>
      ) : null}

      {!isLoading && !errorMessage && !cand && view === 'dossiers' ? (
        <div className="company-empty">
          <span className="company-icon-tile"><Icon name="users" size={22} /></span>
          <strong>{statusFilter ? 'Aucun résultat sur cette page' : 'Aucune candidature reçue'}</strong>
          {statusFilter ? (
            <button
              type="button"
              className="bouton-secondaire-espace"
              onClick={() => setStatusFilter('')}
            >
              Afficher toutes les étapes
            </button>
          ) : (
            <button type="button" className="bouton-secondaire-espace" onClick={onOpenOffers}>
              Voir les offres
            </button>
          )}
        </div>
      ) : null}

      {applicationPage && (applicationPage.previous || applicationPage.next) ? (
        <div className="company-pagination">
          <span>Page {pageNumber}</span>
          <div>
            <IconButton
              icon="chevronLeft"
              label="Page précédente"
              disabled={!applicationPage.previous || isLoading}
              onClick={() => changeApplicationPage(pageNumber - 1)}
            />
            <IconButton
              icon="chevronRight"
              label="Page suivante"
              disabled={!applicationPage.next || isLoading}
              onClick={() => changeApplicationPage(pageNumber + 1)}
            />
          </div>
        </div>
      ) : null}

      <dialog
        ref={dialogRef}
        className="admin-dialog company-dialog"
        aria-labelledby="dialog-etape-candidat-titre"
        onCancel={(event) => {
          event.preventDefault()
          closeAction()
        }}
        onClose={() => {
          if (dialogRef.current) dialogRef.current.returnValue = ''
          if (!isSubmittingAction) setPendingAction(null)
        }}
      >
        {pendingAction ? (
          <>
            <h2 id="dialog-etape-candidat-titre" className="admin-dialog-titre">
              <span className="company-icon-tile"><Icon name={pendingAction.kind === 'refusee' ? 'alert' : 'clipboard'} size={20} /></span>
              {ACTION_CONFIG[pendingAction.kind].title}
            </h2>
            <div className="admin-dialog-corps">
              {actionError ? <AlertBanner variant="error" message={actionError} /> : null}
              <div className="company-dialog-record">
                <span className="company-avatar" aria-hidden="true">{personInitials(pendingAction.application.student)}</span>
                <div>
                  <strong>{displayPersonName(pendingAction.application.student)}</strong>
                  <span className="company-row-meta">{pendingAction.application.student.email}</span>
                </div>
              </div>
              <p className="champ-aide">
                Un e-mail automatique contenant la nouvelle étape et votre message éventuel sera
                envoyé au candidat.
              </p>
              <div className="champ">
                <label className="champ-label" htmlFor="note-transition-candidat">
                  Message pour le candidat (facultatif)
                </label>
                <textarea
                  id="note-transition-candidat"
                  className="champ-input champ-zone"
                  rows={4}
                  maxLength={1000}
                  placeholder={ACTION_CONFIG[pendingAction.kind].placeholder}
                  value={actionNote}
                  disabled={isSubmittingAction}
                  onChange={(event) => setActionNote(event.target.value)}
                />
              </div>
            </div>
            <div className="admin-dialog-actions">
              <button
                type="button"
                className="bouton-secondaire-espace"
                onClick={closeAction}
                disabled={isSubmittingAction}
                autoFocus
              >
                Annuler
              </button>
              <button
                type="button"
                className={ACTION_CONFIG[pendingAction.kind].buttonClass}
                onClick={() => void handleConfirmAction()}
                disabled={isSubmittingAction}
              >
                {isSubmittingAction
                  ? 'Envoi en cours…'
                  : ACTION_CONFIG[pendingAction.kind].confirmLabel}
              </button>
            </div>
          </>
        ) : null}
      </dialog>
    </section>
  )
}
