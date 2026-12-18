import { useEffect, useState, type FormEvent } from 'react'
import { evaluateRouteAccess, homePathFor } from '../auth/routeGuard.ts'
import { RegulatoryAssistantBox } from '../components/assistant/RegulatoryAssistantBox.tsx'
import { AuthLayout } from '../components/layout/AuthLayout.tsx'
import { AlertBanner } from '../components/ui/AlertBanner.tsx'
import { useAuth } from '../context/useAuth.ts'
import { accountService, type AccountService } from '../services/accountService.ts'
import {
  internshipsService,
  type InternshipsService,
} from '../services/internshipsService.ts'
import type { PaginatedResponse } from '../types/admin.ts'
import { ApiClientError, type AuthenticatedUser } from '../types/auth.ts'
import type {
  StageReport,
  SupervisorConvention,
  SupervisorEvaluation,
  SupervisorStageDetail,
  SupervisorStageListItem,
} from '../types/internships.ts'

interface SupervisorSpacePageProps {
  readonly onNavigate: (path: string, options?: { readonly replace?: boolean }) => void
  readonly service?: AccountService
  readonly stageService?: InternshipsService
}

type SupervisorState = 'loading' | 'verified' | 'forbidden' | 'error'

const STAGE_STATUS_LABELS: Readonly<Record<string, string>> = {
  en_cours: 'En cours',
  termine: 'Terminé',
  evalue: 'Évalué',
}

const CONVENTION_STATUS_LABELS: Readonly<Record<string, string>> = {
  generee: 'Générée',
  approuvee: 'Approuvée',
  validee: 'Validée',
  rejetee: 'Rejetée',
}

export function SupervisorSpacePage({
  onNavigate,
  service = accountService,
  stageService = internshipsService,
}: SupervisorSpacePageProps) {
  const { status, user, logout, markSessionExpired } = useAuth()
  const decision = evaluateRouteAccess(status, user)
  const redirectTarget = decision.action === 'redirect' ? decision.to : null

  const [accessState, setAccessState] = useState<SupervisorState>('loading')
  const [supervisor, setSupervisor] = useState<AuthenticatedUser | null>(null)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [isLoggingOut, setIsLoggingOut] = useState(false)

  const [stagesPage, setStagesPage] = useState(1)
  const [stagesData, setStagesData] = useState<PaginatedResponse<SupervisorStageListItem> | null>(
    null,
  )
  const [isLoadingStages, setIsLoadingStages] = useState(false)
  const [stagesError, setStagesError] = useState<string | null>(null)

  const [selectedStageId, setSelectedStageId] = useState<number | null>(null)
  const [detailReload, setDetailReload] = useState(0)
  const [stageDetail, setStageDetail] = useState<SupervisorStageDetail | null>(null)
  const [convention, setConvention] = useState<SupervisorConvention | null>(null)
  const [reports, setReports] = useState<readonly StageReport[]>([])
  const [evaluation, setEvaluation] = useState<SupervisorEvaluation | null>(null)
  const [isLoadingDetail, setIsLoadingDetail] = useState(false)
  const [detailError, setDetailError] = useState<string | null>(null)
  const [detailSuccess, setDetailSuccess] = useState<string | null>(null)

  const [commentByReport, setCommentByReport] = useState<Record<number, string>>({})
  const [submittingCommentId, setSubmittingCommentId] = useState<number | null>(null)

  const [gradeValue, setGradeValue] = useState('')
  const [gradeAppreciation, setGradeAppreciation] = useState('')
  const [isGrading, setIsGrading] = useState(false)

  useEffect(() => {
    if (redirectTarget) {
      onNavigate(redirectTarget, { replace: true })
    }
  }, [redirectTarget, onNavigate])

  useEffect(() => {
    if (decision.action !== 'verify' || !user) return
    const controller = new AbortController()
    async function verify() {
      try {
        const verified = await service.getSupervisorProfile(controller.signal)
        if (controller.signal.aborted) return
        setSupervisor(verified)
        setAccessState('verified')
      } catch (err) {
        if (controller.signal.aborted) return
        if (err instanceof ApiClientError) {
          if (err.status === 401) {
            markSessionExpired()
            onNavigate('/connexion', { replace: true })
            return
          }
          if (err.status === 403) {
            setAccessState('forbidden')
            return
          }
          setErrorMessage(err.message)
          setAccessState('error')
        } else {
          setErrorMessage('Impossible de vérifier votre espace encadrant.')
          setAccessState('error')
        }
      }
    }
    void verify()
    return () => controller.abort()
  }, [decision.action, user, service, markSessionExpired, onNavigate])

  useEffect(() => {
    if (accessState !== 'verified') return
    const controller = new AbortController()
    async function loadStages() {
      setIsLoadingStages(true)
      setStagesError(null)
      try {
        const res = await stageService.listSupervisorStages(stagesPage, controller.signal)
        if (!controller.signal.aborted) setStagesData(res)
      } catch (err) {
        if (controller.signal.aborted) return
        if (err instanceof ApiClientError && err.status === 401) {
          markSessionExpired()
          onNavigate('/connexion', { replace: true })
          return
        }
        setStagesError('Impossible de charger la liste de vos stagiaires affectés.')
      } finally {
        if (!controller.signal.aborted) setIsLoadingStages(false)
      }
    }
    void loadStages()
    return () => controller.abort()
  }, [accessState, stagesPage, detailReload, stageService, markSessionExpired, onNavigate])

  useEffect(() => {
    if (accessState !== 'verified' || selectedStageId === null) return
    const stageId = selectedStageId
    const controller = new AbortController()
    async function loadDetail() {
      setIsLoadingDetail(true)
      setDetailError(null)
      try {
        const [detailRes, convRes, reportsRes, evalRes] = await Promise.all([
          stageService.getSupervisorStage(stageId, controller.signal),
          stageService.getSupervisorStageConvention(stageId, controller.signal),
          stageService.listSupervisorStageReports(stageId, controller.signal),
          stageService.getSupervisorStageEvaluation(stageId, controller.signal),
        ])
        if (!controller.signal.aborted) {
          setStageDetail(detailRes)
          setConvention(convRes)
          setReports(reportsRes.results)
          setEvaluation(evalRes)
        }
      } catch (err) {
        if (controller.signal.aborted) return
        if (err instanceof ApiClientError) {
          if (err.status === 401) {
            markSessionExpired()
            onNavigate('/connexion', { replace: true })
            return
          }
          if (err.status === 404) {
            setDetailError('Ce stage n’est plus affecté à votre compte ou est introuvable.')
            setStageDetail(null)
            setConvention(null)
            setReports([])
            setEvaluation(null)
            return
          }
          setDetailError(err.message)
        } else {
          setDetailError('Impossible de charger le dossier complet du stage.')
        }
      } finally {
        if (!controller.signal.aborted) setIsLoadingDetail(false)
      }
    }
    void loadDetail()
    return () => controller.abort()
  }, [accessState, selectedStageId, detailReload, stageService, markSessionExpired, onNavigate])

  async function handleAddComment(reportId: number, event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const text = (commentByReport[reportId] ?? '').trim()
    if (!text) {
      setDetailError('Veuillez saisir un commentaire avant d’envoyer.')
      return
    }
    setSubmittingCommentId(reportId)
    setDetailError(null)
    setDetailSuccess(null)
    try {
      await stageService.commentReport(reportId, text)
      setCommentByReport((prev) => ({ ...prev, [reportId]: '' }))
      setDetailSuccess('Votre commentaire académique a été enregistré.')
      setDetailReload((prev) => prev + 1)
    } catch (err) {
      if (err instanceof ApiClientError && err.status === 401) {
        markSessionExpired()
        onNavigate('/connexion', { replace: true })
        return
      }
      setDetailError(
        err instanceof ApiClientError
          ? err.message
          : 'Impossible d’enregistrer votre commentaire.',
      )
    } finally {
      setSubmittingCommentId(null)
    }
  }

  async function handleSubmitGrade(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (selectedStageId === null || isGrading) return
    const num = Number(gradeValue)
    if (!gradeValue.trim() || Number.isNaN(num) || num < 0 || num > 20) {
      setDetailError('La note doit être un nombre compris entre 0 et 20.')
      return
    }
    setIsGrading(true)
    setDetailError(null)
    setDetailSuccess(null)
    try {
      const res = await stageService.gradeStage(selectedStageId, num.toFixed(2), gradeAppreciation)
      setGradeValue('')
      setGradeAppreciation('')
      setDetailSuccess(
        res.finalisee
          ? `Note ${res.note_academique}/20 enregistrée : le stage est maintenant évalué.`
          : `Note ${res.note_academique}/20 enregistrée (en attente de la fiche tuteur entreprise).`,
      )
      setDetailReload((prev) => prev + 1)
    } catch (err) {
      if (err instanceof ApiClientError && err.status === 401) {
        markSessionExpired()
        onNavigate('/connexion', { replace: true })
        return
      }
      setDetailError(
        err instanceof ApiClientError ? err.message : 'L’enregistrement de la note a échoué.',
      )
    } finally {
      setIsGrading(false)
    }
  }

  async function handleLogout() {
    if (isLoggingOut) return
    setIsLoggingOut(true)
    try {
      await logout()
      onNavigate('/connexion', { replace: true })
    } finally {
      setIsLoggingOut(false)
    }
  }

  if (decision.action === 'loading' || accessState === 'loading') {
    return (
      <AuthLayout titre="Espace encadrant">
        <AlertBanner variant="info" message="Vérification de l’accès encadrant académique…" />
      </AuthLayout>
    )
  }

  if (decision.action === 'redirect' || !user) return null

  if (accessState === 'forbidden') {
    return (
      <AuthLayout titre="Accès restreint">
        <AlertBanner
          variant="error"
          message="Accès refusé : cet espace est réservé aux encadrants académiques."
        />
        <div className="auth-actions-centre">
          <button
            type="button"
            className="bouton-secondaire-espace"
            onClick={() => onNavigate(homePathFor(user.role), { replace: true })}
          >
            Aller à mon espace
          </button>
        </div>
      </AuthLayout>
    )
  }

  if (accessState === 'error' || !supervisor) {
    return (
      <AuthLayout titre="Espace encadrant indisponible">
        <AlertBanner
          variant="error"
          message={errorMessage ?? 'Impossible de charger votre espace.'}
        />
      </AuthLayout>
    )
  }

  const fullName = `${supervisor.first_name} ${supervisor.last_name}`.trim() || supervisor.email

  return (
    <div className="espace-ecran admin-ecran">
      <main className="admin-conteneur">
        <header className="admin-entete">
          <div>
            <span className="badge-session" role="status">
              <span className="badge-point" aria-hidden="true" />
              Encadrant académique
            </span>
            <h1 className="espace-titre admin-titre">Espace encadrant académique</h1>
            <p className="espace-sous-titre admin-sous-titre">
              Connecté en tant que {fullName} ({supervisor.email})
            </p>
          </div>
          <div className="admin-entete-actions">
            <button
              type="button"
              className="bouton-secondaire-espace"
              onClick={() => onNavigate('/profil')}
            >
              Mon profil
            </button>
            <button
              type="button"
              className="bouton-secondaire-espace"
              onClick={() => onNavigate('/offres')}
            >
              Offres publiées
            </button>
            <button
              type="button"
              className="bouton-secondaire-espace"
              onClick={handleLogout}
              disabled={isLoggingOut}
            >
              {isLoggingOut ? 'Déconnexion…' : 'Se déconnecter'}
            </button>
          </div>
        </header>

        <section className="admin-carte" aria-labelledby="titre-stagiaires-affectes">
          <div className="admin-section-entete">
            <div>
              <h2 id="titre-stagiaires-affectes" className="admin-section-titre">
                Mes étudiants affectés ({stagesData?.count ?? 0})
              </h2>
              <p className="admin-section-desc">
                Seuls les stages explicitement affectés à votre compte s’affichent ici (règle R5).
              </p>
            </div>
            <button
              type="button"
              className="bouton-secondaire-espace"
              onClick={() => onNavigate('/offres')}
            >
              Parcourir les offres publiées (lecture seule)
            </button>
          </div>

          {stagesError ? <AlertBanner variant="error" message={stagesError} /> : null}

          {isLoadingStages && !stagesData ? (
            <AlertBanner variant="info" message="Chargement de vos stages affectés…" />
          ) : stagesData && stagesData.results.length === 0 ? (
            <AlertBanner
              variant="info"
              message="Aucun étudiant ne vous est actuellement affecté."
            />
          ) : stagesData ? (
            <>
              <div
                className="table-wrapper"
                tabIndex={0}
                role="region"
                aria-labelledby="titre-stagiaires-affectes"
              >
                <table className="admin-table">
                  <caption className="sr-only">
                    Liste des étudiants et stages affectés à l’encadrant connecté
                  </caption>
                  <thead>
                    <tr>
                      <th scope="col">Étudiant</th>
                      <th scope="col">Entreprise</th>
                      <th scope="col">Offre</th>
                      <th scope="col">Statut du stage</th>
                      <th scope="col">Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {stagesData.results.map((stage) => (
                      <tr key={stage.id}>
                        <th scope="row">
                          {stage.student_first_name} {stage.student_last_name}
                        </th>
                        <td data-label="Entreprise">{stage.company_name}</td>
                        <td data-label="Offre">{stage.offer_title}</td>
                        <td data-label="Statut du stage">
                          <span className="admin-statut">
                            {STAGE_STATUS_LABELS[stage.statut] ?? stage.statut}
                          </span>
                        </td>
                        <td data-label="Action">
                          <button
                            type="button"
                            className="bouton-secondaire-espace"
                            onClick={() => {
                              setSelectedStageId(stage.id)
                              setDetailSuccess(null)
                              setDetailError(null)
                            }}
                          >
                            Ouvrir le dossier
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="admin-pagination">
                <span className="admin-pagination-info">
                  Page {stagesPage} · {stagesData.count} stage(s) affecté(s)
                </span>
                <div className="admin-pagination-boutons">
                  <button
                    type="button"
                    className="bouton-secondaire-espace"
                    disabled={!stagesData.previous || isLoadingStages}
                    onClick={() => setStagesPage((prev) => Math.max(1, prev - 1))}
                  >
                    Précédent
                  </button>
                  <button
                    type="button"
                    className="bouton-secondaire-espace"
                    disabled={!stagesData.next || isLoadingStages}
                    onClick={() => setStagesPage((prev) => prev + 1)}
                  >
                    Suivant
                  </button>
                </div>
              </div>
            </>
          ) : null}
        </section>

        {selectedStageId !== null ? (
          <section className="admin-carte" aria-labelledby="titre-detail-stage">
            <div className="admin-section-entete">
              <h2 id="titre-detail-stage" className="admin-section-titre">
                Dossier du stage #{selectedStageId}
              </h2>
              <div className="admin-pagination-boutons">
                {stageDetail ? (
                  <a
                    className="bouton-secondaire-espace"
                    href={stageService.supervisorStageCvUrl(selectedStageId)}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    Télécharger le CV (PDF)
                  </a>
                ) : null}
                <button
                  type="button"
                  className="bouton-secondaire-espace"
                  onClick={() => {
                    setSelectedStageId(null)
                    setStageDetail(null)
                    setConvention(null)
                    setReports([])
                    setEvaluation(null)
                    setDetailError(null)
                    setDetailSuccess(null)
                  }}
                >
                  Fermer
                </button>
              </div>
            </div>

            {detailSuccess ? <AlertBanner variant="success" message={detailSuccess} /> : null}
            {detailError ? <AlertBanner variant="error" message={detailError} /> : null}

            {isLoadingDetail ? (
              <AlertBanner variant="info" message="Chargement du dossier complet…" />
            ) : stageDetail ? (
              <>
                <dl className="profil-grille">
                  <div>
                    <dt>Étudiant</dt>
                    <dd>
                      {stageDetail.student.first_name} {stageDetail.student.last_name} (
                      {stageDetail.student.email})
                    </dd>
                  </div>
                  <div>
                    <dt>Entreprise</dt>
                    <dd>
                      {stageDetail.company.nom} · {stageDetail.company.secteur} (
                      {stageDetail.company.ville})
                    </dd>
                  </div>
                  <div>
                    <dt>Tuteur entreprise</dt>
                    <dd>
                      {stageDetail.tuteur_entreprise
                        ? `${stageDetail.tuteur_entreprise.first_name} ${stageDetail.tuteur_entreprise.last_name} (${stageDetail.tuteur_entreprise.email})`
                        : 'Non encore assigné'}
                    </dd>
                  </div>
                  <div>
                    <dt>Statut du stage</dt>
                    <dd>{STAGE_STATUS_LABELS[stageDetail.statut] ?? stageDetail.statut}</dd>
                  </div>
                </dl>

                {convention ? (
                  <div className="admin-sous-bloc">
                    <h3 className="admin-section-titre">
                      Convention #{convention.id} (lecture seule)
                    </h3>
                    <p className="admin-section-desc">
                      Statut : {CONVENTION_STATUS_LABELS[convention.statut] ?? convention.statut} ·
                      Date de début : {convention.date_debut} · Lieu : {convention.offer_location}
                    </p>
                    <p>{convention.mission}</p>
                  </div>
                ) : null}

                <div className="admin-sous-bloc">
                  <h3 className="admin-section-titre">Rapports déposés ({reports.length})</h3>
                  {reports.length === 0 ? (
                    <AlertBanner variant="info" message="Aucun rapport déposé pour ce stage." />
                  ) : (
                    reports.map((rep) => (
                      <div key={rep.id} className="admin-carte">
                        <div className="admin-section-entete">
                          <div>
                            <strong>
                              {rep.type_rapport === 'final'
                                ? 'Rapport final'
                                : 'Rapport d’avancement'}
                            </strong>
                            {rep.titre ? ` — ${rep.titre}` : ''} ({rep.fichier_nom_original})
                          </div>
                          <a
                            className="lien-texte"
                            href={stageService.reportDownloadUrl(rep.id)}
                            target="_blank"
                            rel="noopener noreferrer"
                          >
                            Télécharger le PDF
                          </a>
                        </div>
                        {rep.commentaires.length > 0 ? (
                          <ul>
                            {rep.commentaires.map((com) => (
                              <li key={com.id}>
                                <strong>{com.auteur_nom}</strong> : {com.contenu}
                              </li>
                            ))}
                          </ul>
                        ) : null}
                        <form
                          className="admin-filtres"
                          onSubmit={(e) => void handleAddComment(rep.id, e)}
                        >
                          <div className="champ">
                            <label className="champ-label" htmlFor={`com-${rep.id}`}>
                              Ajouter un commentaire académique
                            </label>
                            <input
                              id={`com-${rep.id}`}
                              type="text"
                              maxLength={2000}
                              className="champ-input"
                              value={commentByReport[rep.id] ?? ''}
                              onChange={(e) =>
                                setCommentByReport((prev) => ({
                                  ...prev,
                                  [rep.id]: e.target.value,
                                }))
                              }
                            />
                          </div>
                          <button
                            type="submit"
                            className="bouton-secondaire-espace"
                            disabled={submittingCommentId === rep.id}
                          >
                            {submittingCommentId === rep.id ? 'Envoi…' : 'Commenter'}
                          </button>
                        </form>
                      </div>
                    ))
                  )}
                </div>

                <div className="admin-sous-bloc">
                  <h3 className="admin-section-titre">Évaluation académique et finale</h3>
                  {evaluation?.finalisee ? (
                    <dl className="profil-grille">
                      <div>
                        <dt>Note académique</dt>
                        <dd>
                          {evaluation.note_academique}/20 — {evaluation.appreciation_academique || '—'}
                        </dd>
                      </div>
                      <div>
                        <dt>Évaluation entreprise</dt>
                        <dd>
                          {evaluation.note_entreprise}/20 — {evaluation.appreciation_entreprise || '—'}
                        </dd>
                      </div>
                    </dl>
                  ) : evaluation?.note_academique ? (
                    <AlertBanner
                      variant="info"
                      message={`Votre note académique (${evaluation.note_academique}/20) est enregistrée. La fiche entreprise sera visible dès la finalisation du stage.`}
                    />
                  ) : stageDetail.statut === 'termine' ? (
                    <form className="admin-filtres" onSubmit={(e) => void handleSubmitGrade(e)}>
                      <div className="champ">
                        <label className="champ-label" htmlFor="note-academique">
                          Note académique (0 à 20, saisie unique)
                        </label>
                        <input
                          id="note-academique"
                          type="number"
                          min="0"
                          max="20"
                          step="0.25"
                          required
                          className="champ-input"
                          value={gradeValue}
                          onChange={(e) => setGradeValue(e.target.value)}
                        />
                      </div>
                      <div className="champ">
                        <label className="champ-label" htmlFor="appreciation-academique">
                          Appréciation académique
                        </label>
                        <input
                          id="appreciation-academique"
                          type="text"
                          maxLength={2000}
                          className="champ-input"
                          value={gradeAppreciation}
                          onChange={(e) => setGradeAppreciation(e.target.value)}
                        />
                      </div>
                      <button
                        type="submit"
                        className="bouton-valider-entreprise"
                        disabled={isGrading}
                      >
                        {isGrading ? 'Enregistrement…' : 'Enregistrer la note définitive'}
                      </button>
                    </form>
                  ) : (
                    <AlertBanner
                      variant="info"
                      message="La notation sera disponible dès le dépôt du rapport final par l’étudiant."
                    />
                  )}
                </div>
              </>
            ) : null}
          </section>
        ) : null}

        <RegulatoryAssistantBox
          heading="Assistant réglementaire (ENC-12)"
          onSessionExpired={() => {
            markSessionExpired()
            onNavigate('/connexion', { replace: true })
          }}
        />
      </main>
    </div>
  )
}
