import { useEffect, useRef, useState } from 'react'
import { recruitmentService, type RecruitmentService } from '../../services/recruitmentService.ts'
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
  readonly onConventionCreated: () => void
  readonly service?: RecruitmentService
}

export function CompanyApplicationsPanel({
  offers,
  selectedOfferId,
  onSelectOffer,
  onConventionCreated,
  service = recruitmentService,
}: CompanyApplicationsPanelProps) {
  const [applications, setApplications] = useState<readonly AdminApplication[]>([])
  const [statusFilter, setStatusFilter] = useState<ApplicationStatus | ''>('')
  const [isLoading, setIsLoading] = useState(false)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [successMessage, setSuccessMessage] = useState<string | null>(null)
  const [scoringId, setScoringId] = useState<number | null>(null)
  const [pendingAction, setPendingAction] = useState<PendingAction | null>(null)
  const [actionNote, setActionNote] = useState('')
  const [isSubmittingAction, setIsSubmittingAction] = useState(false)
  const [reloadTick, setReloadTick] = useState(0)
  const dialogRef = useRef<HTMLDialogElement | null>(null)

  const activeOfferId = selectedOfferId ?? offers[0]?.id ?? null

  useEffect(() => {
    if (activeOfferId === null) return
    const controller = new AbortController()
    let active = true
    async function loadApplications(offerId: number) {
      setIsLoading(true)
      setErrorMessage(null)
      try {
        const page = await service.listOfferApplications(offerId, 1, controller.signal)
        if (!active || controller.signal.aborted) return
        setApplications(page.results)
      } catch (err: unknown) {
        if (!active || controller.signal.aborted) return
        setApplications([])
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
  }, [activeOfferId, reloadTick, service])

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
  }

  async function handleConfirmAction() {
    if (!pendingAction || isSubmittingAction) return
    setIsSubmittingAction(true)
    setErrorMessage(null)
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
      setApplications((prev) => prev.map((item) => (item.id === updated.id ? updated : item)))
      setSuccessMessage(
        `Candidature de ${application.student.first_name} ${application.student.last_name} mise à jour (« ${APPLICATION_STATUS_LABELS[updated.statut]} »). Un e-mail automatique a été envoyé au candidat.`,
      )
      setPendingAction(null)
      setActionNote('')
    } catch (err) {
      setErrorMessage(
        err instanceof ApiClientError
          ? err.message
          : 'Impossible de mettre à jour le statut de la candidature.',
      )
      setPendingAction(null)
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
      setApplications((prev) =>
        prev.map((item) =>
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
        ),
      )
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

  if (offers.length === 0) {
    return (
      <section className="admin-carte">
        <h2 className="admin-section-titre">Candidatures reçues</h2>
        <AlertBanner
          variant="info"
          message="Publiez d’abord une offre de stage pour recevoir et examiner les candidatures."
        />
      </section>
    )
  }

  const filtered = statusFilter
    ? applications.filter((item) => item.statut === statusFilter)
    : applications

  return (
    <section className="admin-carte" aria-labelledby="titre-candidatures-entreprise">
      <div className="admin-section-entete">
        <div>
          <h2 id="titre-candidatures-entreprise" className="admin-section-titre">
            Candidatures par offre
          </h2>
          <p className="admin-section-desc">
            Consultez le dossier complet de chaque candidat, lancez l’analyse IA OpenAI et faites
            avancer les candidats retenus avec notification par e-mail automatique.
          </p>
        </div>
        <button
          type="button"
          className="bouton-secondaire-espace"
          onClick={() => setReloadTick((prev) => prev + 1)}
          disabled={isLoading}
        >
          Actualiser
        </button>
      </div>

      <div className="admin-filtres">
        <div className="champ">
          <label className="champ-label" htmlFor="filtre-offre-entreprise">
            Offre sélectionnée
          </label>
          <select
            id="filtre-offre-entreprise"
            className="champ-input"
            value={activeOfferId ?? ''}
            onChange={(event) => onSelectOffer(Number(event.target.value))}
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
            <option value="">Toutes les étapes ({applications.length})</option>
            <option value="soumise">Soumise</option>
            <option value="preselectionnee">Présélectionnée</option>
            <option value="entretien">Entretien planifié</option>
            <option value="acceptee">Acceptée</option>
            <option value="refusee">Refusée</option>
            <option value="retiree">Retirée</option>
          </select>
        </div>
      </div>

      {successMessage ? <AlertBanner variant="success" message={successMessage} /> : null}
      {errorMessage ? <AlertBanner variant="error" message={errorMessage} /> : null}
      {isLoading ? (
        <AlertBanner variant="info" message="Chargement des candidatures…" />
      ) : filtered.length === 0 ? (
        <AlertBanner
          variant="info"
          message="Aucune candidature ne correspond à cette offre et ce filtre."
        />
      ) : (
        <div className="candidate-list">
          {filtered.map((cand) => {
            const fullName =
              `${cand.student.first_name} ${cand.student.last_name}`.trim() || cand.student.email
            const profile = cand.student_profile
            const skillChips = splitSkills(profile?.competences)
            const isActive =
              cand.statut === 'soumise' ||
              cand.statut === 'preselectionnee' ||
              cand.statut === 'entretien'

            return (
              <article key={cand.id} className="candidate-card">
                <div className="candidate-card-head">
                  <div>
                    <div className="candidate-title-row">
                      <h3 className="candidate-name">{fullName}</h3>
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
                  <div className="candidate-head-actions">
                    <a
                      className="bouton-secondaire-espace"
                      href={service.cvDownloadUrl(cand.id)}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      Télécharger le CV ({Math.max(1, Math.round(cand.cv_taille / 1024))} Ko)
                    </a>
                  </div>
                </div>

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
                  <p className="candidate-convention-info">
                    Convention #{cand.convention_id} · Statut :{' '}
                    <strong>
                      {cand.convention_statut
                        ? CONVENTION_STATUS_LABELS[cand.convention_statut]
                        : 'Générée'}
                    </strong>
                  </p>
                ) : null}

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
              </article>
            )
          })}
        </div>
      )}

      <dialog
        ref={dialogRef}
        className="admin-dialog"
        aria-labelledby="dialog-etape-candidat-titre"
        onClose={() => {
          if (dialogRef.current) dialogRef.current.returnValue = ''
          if (!isSubmittingAction) setPendingAction(null)
        }}
      >
        {pendingAction ? (
          <>
            <h2 id="dialog-etape-candidat-titre" className="admin-dialog-titre">
              {ACTION_CONFIG[pendingAction.kind].title}
            </h2>
            <div className="admin-dialog-corps">
              <p>
                Candidat :{' '}
                <strong>
                  {pendingAction.application.student.first_name}{' '}
                  {pendingAction.application.student.last_name}
                </strong>{' '}
                ({pendingAction.application.student.email})
              </p>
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
