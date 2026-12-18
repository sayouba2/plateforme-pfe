import { useEffect, useRef, useState, type FormEvent } from 'react'
import { RegulatoryAssistantBox } from '../components/assistant/RegulatoryAssistantBox.tsx'
import { AppShell } from '../components/layout/AppShell.tsx'
import { ApplicationStepper } from '../components/recruitment/ApplicationStepper.tsx'
import { statusBadgeClass } from '../components/recruitment/statusBadge.ts'
import { AlertBanner } from '../components/ui/AlertBanner.tsx'
import { useAuth } from '../context/useAuth.ts'
import { accountService } from '../services/accountService.ts'
import { recruitmentService } from '../services/recruitmentService.ts'
import { ApiClientError, type AuthenticatedUser, type StudentProfile } from '../types/auth.ts'
import {
  APPLICATION_STATUS_LABELS,
  CONVENTION_STATUS_LABELS,
  STAGE_STATUS_LABELS,
  type StageReport,
  type StudentApplication,
  type StudentEvaluation,
  type StudentRecommendationsResult,
  type StudentStage,
} from '../types/internships.ts'

type StudentTab = 'candidatures' | 'suggestions' | 'stage' | 'assistant'

interface StudentSpacePageProps {
  readonly user: AuthenticatedUser
  readonly onRefresh: () => void
  readonly onNavigate: (path: string, options?: { readonly replace?: boolean }) => void
}

export function StudentSpacePage({ user, onNavigate }: StudentSpacePageProps) {
  const { markSessionExpired } = useAuth()
  const [activeTab, setActiveTab] = useState<StudentTab>('candidatures')

  const [studentProfile, setStudentProfile] = useState<StudentProfile | null>(null)
  const [applications, setApplications] = useState<readonly StudentApplication[]>([])
  const [isLoadingApps, setIsLoadingApps] = useState(true)
  const [appsError, setAppsError] = useState<string | null>(null)
  const [appsSuccess, setAppsSuccess] = useState<string | null>(null)
  const [withdrawTarget, setWithdrawTarget] = useState<StudentApplication | null>(null)
  const [isWithdrawing, setIsWithdrawing] = useState(false)
  const withdrawDialogRef = useRef<HTMLDialogElement | null>(null)

  const [recommendations, setRecommendations] = useState<StudentRecommendationsResult | null>(null)
  const [isLoadingRecs, setIsLoadingRecs] = useState(false)
  const [recsError, setRecsError] = useState<string | null>(null)

  const [stages, setStages] = useState<readonly StudentStage[]>([])
  const [selectedStageId, setSelectedStageId] = useState<number | null>(null)
  const [reports, setReports] = useState<readonly StageReport[]>([])
  const [evaluation, setEvaluation] = useState<StudentEvaluation | null>(null)
  const [stageError, setStageError] = useState<string | null>(null)
  const [stageSuccess, setStageSuccess] = useState<string | null>(null)
  const [reportType, setReportType] = useState<'avancement' | 'final'>('avancement')
  const [reportTitle, setReportTitle] = useState('')
  const [reportFile, setReportFile] = useState<File | null>(null)
  const [isUploadingReport, setIsUploadingReport] = useState(false)

  useEffect(() => {
    const controller = new AbortController()
    let active = true
    Promise.all([
      accountService.getStudentProfile(controller.signal),
      recruitmentService.listMyApplications(1, controller.signal),
      recruitmentService.listMyStages(controller.signal),
    ]).then(
      ([prof, appsPage, stagesPage]) => {
        if (!active || controller.signal.aborted) return
        setStudentProfile(prof)
        setApplications(appsPage.results)
        setStages(stagesPage.results)
        if (stagesPage.results[0]) {
          setSelectedStageId(stagesPage.results[0].id)
        }
        setIsLoadingApps(false)
      },
      (err: unknown) => {
        if (!active || controller.signal.aborted) return
        if (err instanceof ApiClientError && err.status === 401) {
          markSessionExpired()
          onNavigate('/connexion', { replace: true })
          return
        }
        setAppsError(
          err instanceof ApiClientError
            ? err.message
            : 'Impossible de charger votre tableau de bord.',
        )
        setIsLoadingApps(false)
      },
    )
    return () => {
      active = false
      controller.abort()
    }
  }, [markSessionExpired, onNavigate])

  useEffect(() => {
    if (selectedStageId === null) return
    const controller = new AbortController()
    let active = true
    recruitmentService.listMyStageReports(selectedStageId, controller.signal).then(
      (items) => {
        if (!active || controller.signal.aborted) return
        setReports(items)
      },
      () => {
        if (!active || controller.signal.aborted) return
        setReports([])
      },
    )
    recruitmentService.getMyStageEvaluation(selectedStageId, controller.signal).then(
      (ev) => {
        if (!active || controller.signal.aborted) return
        setEvaluation(ev)
      },
      () => {
        if (!active || controller.signal.aborted) return
        setEvaluation(null)
      },
    )
    return () => {
      active = false
      controller.abort()
    }
  }, [selectedStageId])

  useEffect(() => {
    const dialog = withdrawDialogRef.current
    if (!dialog) return
    if (withdrawTarget && !dialog.open) dialog.showModal()
    else if (!withdrawTarget && dialog.open) dialog.close()
  }, [withdrawTarget])

  async function handleConfirmWithdraw() {
    if (!withdrawTarget || isWithdrawing) return
    setIsWithdrawing(true)
    setAppsError(null)
    setAppsSuccess(null)
    try {
      const updated = await recruitmentService.withdrawApplication(withdrawTarget.id)
      setApplications((prev) => prev.map((a) => (a.id === updated.id ? updated : a)))
      setAppsSuccess(`Candidature pour « ${updated.offer_title} » retirée.`)
      setWithdrawTarget(null)
    } catch (err) {
      setAppsError(
        err instanceof ApiClientError ? err.message : 'Impossible de retirer cette candidature.',
      )
      setWithdrawTarget(null)
    } finally {
      setIsWithdrawing(false)
    }
  }

  async function handleFetchRecommendations() {
    if (isLoadingRecs) return
    setIsLoadingRecs(true)
    setRecsError(null)
    try {
      const result = await recruitmentService.getOfferRecommendations()
      setRecommendations(result)
    } catch (err) {
      setRecsError(
        err instanceof ApiClientError
          ? err.message
          : 'Impossible de générer des suggestions personnalisées pour le moment.',
      )
    } finally {
      setIsLoadingRecs(false)
    }
  }

  async function handleUploadReport(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (selectedStageId === null || !reportFile || isUploadingReport) return
    setIsUploadingReport(true)
    setStageError(null)
    setStageSuccess(null)
    try {
      const created = await recruitmentService.uploadStageReport(
        selectedStageId,
        reportType,
        reportFile,
        reportTitle,
      )
      setReports((prev) => [created, ...prev])
      setReportTitle('')
      setReportFile(null)
      setStageSuccess(
        reportType === 'final'
          ? 'Rapport final déposé avec succès. Votre stage passe au statut « Terminé » pour évaluation.'
          : 'Rapport d’avancement déposé avec succès.',
      )
      if (reportType === 'final') {
        setStages((prev) =>
          prev.map((s) => (s.id === selectedStageId ? { ...s, statut: 'termine' } : s)),
        )
      }
    } catch (err) {
      setStageError(
        err instanceof ApiClientError ? err.message : 'Le dépôt du rapport PDF a échoué.',
      )
    } finally {
      setIsUploadingReport(false)
    }
  }

  const activeApplicationsCount = applications.filter(
    (a) => a.statut === 'soumise' || a.statut === 'preselectionnee' || a.statut === 'entretien',
  ).length
  const interviewsCount = applications.filter((a) => a.statut === 'entretien').length
  const acceptedCount = applications.filter((a) => a.statut === 'acceptee').length
  const completeness = studentProfile?.completude ?? 0
  const selectedStage = stages.find((s) => s.id === selectedStageId) ?? stages[0] ?? null

  return (
    <AppShell
      user={user}
      currentPath="/espace-etudiant"
      title={`Bonjour, ${user.first_name || 'étudiant'}`}
      subtitle="Suivez l’évolution de vos candidatures, explorez les offres recommandées par l’IA et gérez votre stage."
      onNavigate={onNavigate}
      headerActions={
        <div className="app-header-actions-group">
          <a
            className="bouton-secondaire-espace"
            href="/profil"
            onClick={(e) => {
              e.preventDefault()
              onNavigate('/profil')
            }}
          >
            Compléter mon profil ({completeness}%)
          </a>
          <a
            className="bouton-auth-principal app-header-cta"
            href="/offres"
            onClick={(e) => {
              e.preventDefault()
              onNavigate('/offres')
            }}
          >
            Parcourir les offres
          </a>
        </div>
      }
    >
      {studentProfile && completeness < 70 ? (
        <div className="profile-nudge">
          <div>
            <strong>Votre profil étudiant est complété à {completeness} %</strong>
            <p>
              Renseignez votre filière, vos compétences et votre présentation pour enrichir vos
              dossiers auprès des entreprises et activer les suggestions IA OpenAI.
            </p>
          </div>
          <button
            type="button"
            className="bouton-auth-principal app-header-cta"
            onClick={() => onNavigate('/profil')}
          >
            Compléter mon profil
          </button>
        </div>
      ) : null}

      <div className="kpi-grid" aria-label="Résumé de vos démarches">
        <div className="kpi-card">
          <span className="kpi-label">Candidatures en cours</span>
          <strong className="kpi-value">{activeApplicationsCount} / 10</strong>
        </div>
        <div className="kpi-card">
          <span className="kpi-label">Entretiens planifiés</span>
          <strong className="kpi-value">{interviewsCount}</strong>
        </div>
        <div className="kpi-card">
          <span className="kpi-label">Offres acceptées</span>
          <strong className="kpi-value">{acceptedCount}</strong>
        </div>
        <div className="kpi-card">
          <span className="kpi-label">Complétude du profil</span>
          <strong className="kpi-value">{completeness} %</strong>
        </div>
      </div>

      <div className="admin-onglets" role="tablist" aria-label="Sections étudiant">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'candidatures'}
          className={`admin-onglet ${activeTab === 'candidatures' ? 'admin-onglet--actif' : ''}`}
          onClick={() => setActiveTab('candidatures')}
        >
          Mes candidatures ({applications.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'suggestions'}
          className={`admin-onglet ${activeTab === 'suggestions' ? 'admin-onglet--actif' : ''}`}
          onClick={() => setActiveTab('suggestions')}
        >
          Suggestions IA
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'stage'}
          className={`admin-onglet ${activeTab === 'stage' ? 'admin-onglet--actif' : ''}`}
          onClick={() => setActiveTab('stage')}
        >
          Mon stage &amp; Rapports ({stages.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'assistant'}
          className={`admin-onglet ${activeTab === 'assistant' ? 'admin-onglet--actif' : ''}`}
          onClick={() => setActiveTab('assistant')}
        >
          Assistant réglementaire
        </button>
      </div>

      {activeTab === 'candidatures' ? (
        <section className="admin-carte" aria-labelledby="titre-mes-candidatures">
          <div>
            <h2 id="titre-mes-candidatures" className="admin-section-titre">
              Suivi de mes candidatures
            </h2>
            <p className="admin-section-desc">
              Suivez en temps réel chaque étape de sélection et les retours transmis par les
              entreprises.
            </p>
          </div>

          {appsSuccess ? <AlertBanner variant="success" message={appsSuccess} /> : null}
          {appsError ? <AlertBanner variant="error" message={appsError} /> : null}

          {isLoadingApps ? (
            <AlertBanner variant="info" message="Chargement de vos candidatures…" />
          ) : applications.length === 0 ? (
            <AlertBanner
              variant="info"
              message="Vous n’avez encore soumis aucune candidature. Parcourez le catalogue pour postuler."
            />
          ) : (
            <div className="candidate-list">
              {applications.map((app) => {
                const canWithdraw =
                  app.statut === 'soumise' ||
                  app.statut === 'preselectionnee' ||
                  app.statut === 'entretien'
                return (
                  <article key={app.id} className="candidate-card">
                    <div className="candidate-card-head">
                      <div>
                        <div className="candidate-title-row">
                          <h3 className="candidate-name">{app.offer_title}</h3>
                          <span className={`admin-statut ${statusBadgeClass(app.statut)}`}>
                            {APPLICATION_STATUS_LABELS[app.statut]}
                          </span>
                        </div>
                        <p className="candidate-sub">
                          {app.company_name} · {app.offer_location} · CV joint :{' '}
                          {app.cv_nom_original}
                        </p>
                      </div>
                      <div className="candidate-head-actions">
                        <a
                          className="bouton-secondaire-espace"
                          href={recruitmentService.cvDownloadUrl(app.id)}
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          Télécharger mon CV
                        </a>
                        {canWithdraw ? (
                          <button
                            type="button"
                            className="bouton-fermer-offre"
                            onClick={() => setWithdrawTarget(app)}
                          >
                            Retirer
                          </button>
                        ) : null}
                      </div>
                    </div>

                    <ApplicationStepper
                      status={app.statut}
                      history={app.historique_etapes}
                    />

                    {app.convention_statut ? (
                      <div className="candidate-convention-info">
                        Convention de stage :{' '}
                        <strong>{CONVENTION_STATUS_LABELS[app.convention_statut]}</strong>
                        {app.stage_id ? (
                          <>
                            {' '}
                            ·{' '}
                            <button
                              type="button"
                              className="lien-texte bouton-lien-inline"
                              onClick={() => {
                                setSelectedStageId(app.stage_id)
                                setActiveTab('stage')
                              }}
                            >
                              Ouvrir mon stage →
                            </button>
                          </>
                        ) : null}
                      </div>
                    ) : null}
                  </article>
                )
              })}
            </div>
          )}
        </section>
      ) : null}

      {activeTab === 'suggestions' ? (
        <section className="admin-carte" aria-labelledby="titre-suggestions-ia">
          <div className="admin-section-entete">
            <div>
              <h2 id="titre-suggestions-ia" className="admin-section-titre">
                Offres recommandées pour votre profil (OpenAI)
              </h2>
              <p className="admin-section-desc">
                L’assistant analyse votre filière, vos compétences et vos objectifs (après
                anonymisation de vos coordonnées) pour identifier les offres les plus pertinentes.
              </p>
            </div>
            <button
              type="button"
              className="bouton-auth-principal app-header-cta"
              disabled={isLoadingRecs}
              onClick={() => void handleFetchRecommendations()}
            >
              {isLoadingRecs ? 'Analyse en cours…' : 'Générer mes suggestions IA'}
            </button>
          </div>

          {recsError ? <AlertBanner variant="error" message={recsError} /> : null}

          {recommendations ? (
            recommendations.recommandations.length === 0 ? (
              <AlertBanner
                variant="info"
                message="Aucune nouvelle offre publiée à recommander pour le moment."
              />
            ) : (
              <>
                <p className="ai-meta">{recommendations.avertissement}</p>
                <div className="suggestions-grid">
                  {recommendations.recommandations.map((rec) => (
                    <article key={rec.offer_id} className="suggestion-card">
                      <div className="suggestion-card-head">
                        <h3>{rec.offer_title}</h3>
                        <span className="ai-score-pill ai-score--high">{rec.score} / 100</span>
                      </div>
                      <p className="candidate-sub">
                        {rec.company_name} · {rec.location} · Début : {rec.start_date}
                      </p>
                      <p className="suggestion-reason">{rec.raison}</p>
                      {rec.competences_cles.length > 0 ? (
                        <div className="skill-chips">
                          {rec.competences_cles.map((c) => (
                            <span key={c} className="skill-chip">
                              {c}
                            </span>
                          ))}
                        </div>
                      ) : null}
                      <div className="suggestion-card-footer">
                        <a
                          className="bouton-secondaire-espace"
                          href={`/offres/${rec.offer_id}`}
                          onClick={(e) => {
                            e.preventDefault()
                            onNavigate(`/offres/${rec.offer_id}`)
                          }}
                        >
                          Voir l’offre et postuler →
                        </a>
                      </div>
                    </article>
                  ))}
                </div>
              </>
            )
          ) : (
            <AlertBanner
              variant="info"
              message="Cliquez sur « Générer mes suggestions IA » pour obtenir une sélection personnalisée basée sur votre profil."
            />
          )}
        </section>
      ) : null}

      {activeTab === 'stage' ? (
        <section className="admin-carte" aria-labelledby="titre-mon-stage">
          <div>
            <h2 id="titre-mon-stage" className="admin-section-titre">
              Mon stage, mes rapports et mon évaluation
            </h2>
            <p className="admin-section-desc">
              Déposez vos rapports d’avancement et votre rapport final au format PDF (5 Mo max),
              consultez les commentaires de vos encadrants et votre évaluation finale.
            </p>
          </div>

          {stageSuccess ? <AlertBanner variant="success" message={stageSuccess} /> : null}
          {stageError ? <AlertBanner variant="error" message={stageError} /> : null}

          {!selectedStage ? (
            <AlertBanner
              variant="info"
              message="Vous n’avez pas encore de stage validé. Votre stage apparaîtra ici dès que votre convention sera validée par l’établissement."
            />
          ) : (
            <div className="stack-vertical">
              <div className="candidate-card">
                <div className="candidate-title-row">
                  <h3 className="candidate-name">{selectedStage.offer_title}</h3>
                  <span className="admin-statut admin-statut--succes">
                    {STAGE_STATUS_LABELS[selectedStage.statut]}
                  </span>
                </div>
                <p className="candidate-sub">
                  {selectedStage.company_name} · {selectedStage.offer_location} · Début :{' '}
                  {selectedStage.date_debut} · Encadrant académique :{' '}
                  {selectedStage.encadrant_nom ?? 'En cours d’affectation'}
                </p>
              </div>

              {selectedStage.statut === 'en_cours' ? (
                <form className="formulaire card-subpanel" onSubmit={(e) => void handleUploadReport(e)}>
                  <h3 className="admin-section-titre">Déposer un rapport PDF</h3>
                  <div className="champs-doubles">
                    <div className="champ">
                      <label className="champ-label" htmlFor="stage-report-type">
                        Type de rapport
                      </label>
                      <select
                        id="stage-report-type"
                        className="champ-input"
                        value={reportType}
                        onChange={(e) => setReportType(e.target.value as 'avancement' | 'final')}
                      >
                        <option value="avancement">Rapport d’avancement</option>
                        <option value="final">Rapport final (clôture le stage pour évaluation)</option>
                      </select>
                    </div>
                    <div className="champ">
                      <label className="champ-label" htmlFor="stage-report-title">
                        Titre (facultatif)
                      </label>
                      <input
                        id="stage-report-title"
                        type="text"
                        className="champ-input"
                        maxLength={150}
                        placeholder="Ex. Rapport d’avancement — Lot 2"
                        value={reportTitle}
                        onChange={(e) => setReportTitle(e.target.value)}
                      />
                    </div>
                  </div>
                  <div className="champ">
                    <label className="champ-label" htmlFor="stage-report-file">
                      Fichier PDF (5 Mo maximum)
                    </label>
                    <input
                      id="stage-report-file"
                      type="file"
                      accept="application/pdf,.pdf"
                      className="champ-input"
                      required
                      onChange={(e) => setReportFile(e.target.files?.[0] ?? null)}
                    />
                  </div>
                  <button
                    type="submit"
                    className="bouton-auth-principal app-header-cta"
                    disabled={isUploadingReport || !reportFile}
                  >
                    {isUploadingReport ? 'Envoi en cours…' : 'Déposer le rapport PDF'}
                  </button>
                </form>
              ) : null}

              <div className="stack-vertical">
                <h3 className="admin-section-titre">Rapports déposés ({reports.length})</h3>
                {reports.length === 0 ? (
                  <AlertBanner variant="info" message="Aucun rapport déposé pour ce stage." />
                ) : (
                  reports.map((rep) => (
                    <article key={rep.id} className="candidate-card">
                      <div className="candidate-card-head">
                        <div>
                          <h4>
                            {rep.titre || rep.fichier_nom_original}{' '}
                            <span className="admin-statut admin-statut--attente">
                              {rep.type_rapport === 'final' ? 'Rapport final' : 'Avancement'}
                            </span>
                          </h4>
                          <p className="candidate-sub">
                            {rep.fichier_nom_original} ({Math.max(1, Math.round(rep.fichier_taille / 1024))} Ko)
                          </p>
                        </div>
                        <a
                          className="bouton-secondaire-espace"
                          href={recruitmentService.reportDownloadUrl(rep.id)}
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          Télécharger
                        </a>
                      </div>
                      {rep.commentaires.length > 0 ? (
                        <ul className="pipeline-history">
                          {rep.commentaires.map((c) => (
                            <li key={c.id} className="pipeline-history-item">
                              <strong>{c.auteur_nom}</strong>
                              <p className="pipeline-history-note">{c.contenu}</p>
                            </li>
                          ))}
                        </ul>
                      ) : null}
                    </article>
                  ))
                )}
              </div>

              {evaluation ? (
                <div className="candidate-card">
                  <h3 className="admin-section-titre">Évaluation finale</h3>
                  <dl className="candidate-info-grid">
                    <div>
                      <dt>Note académique</dt>
                      <dd>
                        <strong>{evaluation.note_academique} / 20</strong>
                      </dd>
                    </div>
                    <div>
                      <dt>Appréciation académique</dt>
                      <dd>{evaluation.appreciation_academique || '—'}</dd>
                    </div>
                    <div>
                      <dt>Note entreprise</dt>
                      <dd>
                        <strong>{evaluation.note_entreprise} / 20</strong>
                      </dd>
                    </div>
                    <div>
                      <dt>Appréciation entreprise</dt>
                      <dd>{evaluation.appreciation_entreprise || '—'}</dd>
                    </div>
                  </dl>
                </div>
              ) : null}
            </div>
          )}
        </section>
      ) : null}

      {activeTab === 'assistant' ? (
        <RegulatoryAssistantBox
          heading="Assistant réglementaire des stages"
          onSessionExpired={() => {
            markSessionExpired()
            onNavigate('/connexion', { replace: true })
          }}
        />
      ) : null}

      <dialog
        ref={withdrawDialogRef}
        className="admin-dialog"
        aria-labelledby="dialog-retrait-cand-titre"
        onClose={() => {
          if (withdrawDialogRef.current) withdrawDialogRef.current.returnValue = ''
          if (!isWithdrawing) setWithdrawTarget(null)
        }}
      >
        <h2 id="dialog-retrait-cand-titre" className="admin-dialog-titre">
          Retirer cette candidature
        </h2>
        {withdrawTarget ? (
          <div className="admin-dialog-corps">
            <p>
              Souhaitez-vous retirer définitivement votre candidature pour «{' '}
              <strong>{withdrawTarget.offer_title}</strong> » ? Vous ne pourrez pas postuler à
              nouveau sur cette offre.
            </p>
          </div>
        ) : null}
        <div className="admin-dialog-actions">
          <button
            type="button"
            className="bouton-secondaire-espace"
            disabled={isWithdrawing}
            autoFocus
            onClick={() => setWithdrawTarget(null)}
          >
            Annuler
          </button>
          <button
            type="button"
            className="bouton-fermer-offre"
            disabled={isWithdrawing}
            onClick={() => void handleConfirmWithdraw()}
          >
            {isWithdrawing ? 'Retrait…' : 'Confirmer le retrait'}
          </button>
        </div>
      </dialog>
    </AppShell>
  )
}
