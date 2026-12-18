import { useEffect, useState, type FormEvent } from 'react'
import { evaluateRouteAccess, homePathFor } from '../auth/routeGuard.ts'
import { WorkspaceEmpty, WorkspaceHeading, WorkspaceIdentity, WorkspaceResults } from '../components/admin/WorkspaceBlocks.tsx'
import { WorkspaceOverview } from '../components/admin/WorkspaceOverview.tsx'
import { WorkspaceDate, WorkspaceGrade, WorkspaceGradeEditor, WorkspaceReportCard } from '../components/admin/WorkspaceStageBlocks.tsx'
import { AppShell } from '../components/layout/AppShell.tsx'
import { AuthLayout } from '../components/layout/AuthLayout.tsx'
import { supervisorSections, type SupervisionSectionId } from '../components/layout/workspaceRoutes.ts'
import { AlertBanner } from '../components/ui/AlertBanner.tsx'
import { Icon } from '../components/ui/Icon.tsx'
import { IconButton } from '../components/ui/IconButton.tsx'
import { IconLink } from '../components/ui/IconLink.tsx'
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
import './RoleWorkspace.css'

interface SupervisorSpacePageProps {
  readonly section: SupervisionSectionId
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
  section,
  onNavigate,
  service = accountService,
  stageService = internshipsService,
}: SupervisorSpacePageProps) {
  const { status, user, markSessionExpired } = useAuth()
  const decision = evaluateRouteAccess(status, user)
  const redirectTarget = decision.action === 'redirect' ? decision.to : null

  const [accessState, setAccessState] = useState<SupervisorState>('loading')
  const [supervisor, setSupervisor] = useState<AuthenticatedUser | null>(null)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)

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

  const activeSection = supervisorSections.find(({ id }) => id === section) ?? supervisorSections[0]
  const stageCountDetail =
    stagesData && stagesData.count !== stagesData.results.length ? 'Sur la page affichée' : undefined

  return (
    <AppShell
      user={supervisor}
      currentPath={activeSection.path}
      title={activeSection.label}
      subtitle="Consultez les dossiers de vos étudiants, annotez leurs rapports et saisissez les notes."
      sections={supervisorSections}
      activeSection={section}
      onSectionChange={(id) => {
        const next = supervisorSections.find((item) => item.id === id)
        if (next) onNavigate(next.path)
      }}
      headerActions={
        <IconButton
          icon="refresh"
          label="Actualiser mes stagiaires"
          onClick={() => setDetailReload((prev) => prev + 1)}
          disabled={isLoadingStages}
        />
      }
      onNavigate={onNavigate}
    >
      <div className="role-workspace">
        {section === 'overview' ? (
          <>
            {stagesError ? <AlertBanner variant="error" message={stagesError} /> : null}
            {stagesData ? (
              <WorkspaceOverview
                label="Vue d’ensemble de vos stages"
                metrics={[
                  { label: 'Stages affectés', value: stagesData.count, icon: 'users' },
                  {
                    label: 'En cours',
                    value: stagesData.results.filter((stage) => stage.statut === 'en_cours').length,
                    detail: stageCountDetail,
                    icon: 'clock',
                    total: stagesData.results.length,
                  },
                  {
                    label: 'Évalués',
                    value: stagesData.results.filter((stage) => stage.statut === 'evalue').length,
                    detail: stageCountDetail,
                    icon: 'check',
                    total: stagesData.results.length,
                  },
                ]}
              />
            ) : isLoadingStages ? (
              <AlertBanner variant="info" message="Chargement de vos stages affectés…" />
            ) : null}

            <section className="admin-carte" aria-labelledby="titre-overview-encadrant">
              <WorkspaceHeading id="titre-overview-encadrant" icon="dashboard" title="Accès rapide" />
              <div className="workspace-overview-links">
                <button
                  type="button"
                  className="workspace-overview-link"
                  onClick={() => onNavigate('/espace-encadrant/stagiaires')}
                >
                  <span className="workspace-icon"><Icon name="users" size={20} /></span>
                  <span className="workspace-overview-link-copy">
                    <strong>Mes stagiaires</strong>
                    <span>Ouvrir les dossiers, annoter les rapports PDF et saisir la note académique.</span>
                  </span>
                  <Icon name="arrowRight" size={17} />
                </button>
                <button
                  type="button"
                  className="workspace-overview-link"
                  onClick={() => onNavigate('/offres')}
                >
                  <span className="workspace-icon"><Icon name="briefcase" size={20} /></span>
                  <span className="workspace-overview-link-copy">
                    <strong>Offres publiées</strong>
                    <span>Consulter les sujets de stage publiés par les entreprises partenaires.</span>
                  </span>
                  <Icon name="arrowRight" size={17} />
                </button>
              </div>
            </section>
          </>
        ) : (
          <>
            <section className="admin-carte" aria-labelledby="titre-stagiaires-affectes">
              <WorkspaceHeading
                id="titre-stagiaires-affectes"
                icon="users"
                title="Mes étudiants affectés"
              />

              {stagesError ? <AlertBanner variant="error" message={stagesError} /> : null}

              {isLoadingStages && !stagesData ? (
                <AlertBanner variant="info" message="Chargement de vos stages affectés…" />
              ) : stagesData && stagesData.results.length === 0 ? (
                <WorkspaceEmpty icon="users" title="Aucun étudiant affecté" detail="Les dossiers apparaîtront ici après affectation par l’administration." />
              ) : stagesData ? (
                <>
                  <WorkspaceResults count={stagesData.count} label="stages affectés" />
                  <div
                    className="table-wrapper"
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
                          <tr key={stage.id} data-selected={selectedStageId === stage.id}>
                            <th scope="row" data-label="Étudiant">
                              <WorkspaceIdentity
                                name={`${stage.student_first_name} ${stage.student_last_name}`}
                                detail={<>Début le <WorkspaceDate value={stage.date_debut} /></>}
                              />
                            </th>
                            <td data-label="Entreprise">{stage.company_name}</td>
                            <td data-label="Offre">{stage.offer_title}</td>
                            <td data-label="Statut du stage">
                              <span className="admin-statut" data-status={stage.statut}>
                                {STAGE_STATUS_LABELS[stage.statut] ?? stage.statut}
                              </span>
                            </td>
                            <td data-label="Action">
                              <IconButton
                                icon={selectedStageId === stage.id ? 'check' : 'eye'}
                                label={
                                  selectedStageId === stage.id
                                    ? `Dossier ouvert : ${stage.student_first_name} ${stage.student_last_name}`
                                    : `Ouvrir le dossier de ${stage.student_first_name} ${stage.student_last_name}`
                                }
                                aria-expanded={selectedStageId === stage.id}
                                aria-controls={
                                  selectedStageId === stage.id ? 'suivi-stage-encadrant' : undefined
                                }
                                aria-pressed={selectedStageId === stage.id}
                                onClick={() => {
                                  setSelectedStageId(stage.id)
                                  setDetailSuccess(null)
                                  setDetailError(null)
                                }}
                              />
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
                      <IconButton
                        icon="chevronLeft"
                        label="Page précédente"
                        disabled={!stagesData.previous || isLoadingStages}
                        onClick={() => setStagesPage((prev) => Math.max(1, prev - 1))}
                      />
                      <IconButton
                        icon="chevronRight"
                        label="Page suivante"
                        disabled={!stagesData.next || isLoadingStages}
                        onClick={() => setStagesPage((prev) => prev + 1)}
                      />
                    </div>
                  </div>
                </>
              ) : null}
            </section>

            {selectedStageId !== null ? (
              <section
                id="suivi-stage-encadrant"
                className="admin-carte"
                aria-labelledby="titre-detail-stage"
              >
                <WorkspaceHeading
                  id="titre-detail-stage"
                  icon="clipboard"
                  title={stageDetail?.id === selectedStageId
                    ? `${stageDetail.student.first_name} ${stageDetail.student.last_name}`
                    : `Dossier du stage #${selectedStageId}`}
                  description={stageDetail?.id === selectedStageId ? `Dossier du stage #${selectedStageId}` : undefined}
                  actions={(
                    <>
                      {stageDetail ? (
                        <IconLink
                          icon="download"
                          label={`Télécharger le CV de ${stageDetail.student.first_name} ${stageDetail.student.last_name}`}
                          href={stageService.supervisorStageCvUrl(selectedStageId)}
                          target="_blank"
                          rel="noopener noreferrer"
                        />
                      ) : null}
                      <IconButton
                        icon="close"
                        label="Fermer le dossier"
                        onClick={() => {
                          setSelectedStageId(null)
                          setStageDetail(null)
                          setConvention(null)
                          setReports([])
                          setEvaluation(null)
                          setDetailError(null)
                          setDetailSuccess(null)
                        }}
                      />
                    </>
                  )}
                />

                {detailSuccess ? <AlertBanner variant="success" message={detailSuccess} /> : null}
                {detailError ? <AlertBanner variant="error" message={detailError} /> : null}

                {isLoadingDetail ? (
                  <AlertBanner variant="info" message="Chargement du dossier complet…" />
                ) : stageDetail ? (
                  <>
                    <dl className="workspace-dossier-meta">
                      <div>
                        <dt><Icon name="mail" size={15} /> Étudiant</dt>
                        <dd>{stageDetail.student.email}</dd>
                      </div>
                      <div>
                        <dt><Icon name="building" size={15} /> Entreprise</dt>
                        <dd>
                          {stageDetail.company.nom}
                          <span>{stageDetail.company.secteur} · {stageDetail.company.ville}</span>
                        </dd>
                      </div>
                      <div>
                        <dt><Icon name="user" size={15} /> Tuteur entreprise</dt>
                        <dd>
                          {stageDetail.tuteur_entreprise ? (
                            <>
                              {stageDetail.tuteur_entreprise.first_name} {stageDetail.tuteur_entreprise.last_name}
                              <span>{stageDetail.tuteur_entreprise.email}</span>
                            </>
                          ) : 'Non encore assigné'}
                        </dd>
                      </div>
                      <div>
                        <dt><Icon name="clock" size={15} /> Statut du stage</dt>
                        <dd><span className="admin-statut" data-status={stageDetail.statut}>{STAGE_STATUS_LABELS[stageDetail.statut] ?? stageDetail.statut}</span></dd>
                      </div>
                    </dl>

                    {convention ? (
                      <div className="workspace-convention">
                        <div className="workspace-subheading">
                          <Icon name="file" size={17} />
                          <h3 className="admin-section-titre">Convention #{convention.id}</h3>
                          <span className="admin-statut" data-status={convention.statut}>
                            {CONVENTION_STATUS_LABELS[convention.statut] ?? convention.statut}
                          </span>
                        </div>
                        <dl className="workspace-dossier-meta">
                          <div>
                            <dt><Icon name="calendar" size={15} /> Début</dt>
                            <dd><WorkspaceDate value={convention.date_debut} /></dd>
                          </div>
                          <div>
                            <dt><Icon name="pin" size={15} /> Lieu</dt>
                            <dd>{convention.offer_location}</dd>
                          </div>
                        </dl>
                        <p>{convention.mission}</p>
                      </div>
                    ) : null}

                    <div className="role-workspace-report-list">
                      <div className="workspace-subheading">
                        <Icon name="file" size={17} />
                        <h3 className="admin-section-titre">Rapports déposés</h3>
                        <span className="role-workspace-tab-count">{reports.length}</span>
                      </div>
                      {reports.length === 0 ? (
                        <WorkspaceEmpty icon="file" title="Aucun rapport déposé" />
                      ) : (
                        reports.map((report) => (
                          <WorkspaceReportCard key={report.id} report={report} downloadUrl={stageService.reportDownloadUrl(report.id)}>
                            <form className="workspace-comment-form" onSubmit={(event) => void handleAddComment(report.id, event)}>
                              <label className="sr-only" htmlFor={`com-${report.id}`}>Ajouter un commentaire académique</label>
                              <input
                                id={`com-${report.id}`}
                                type="text"
                                maxLength={2000}
                                className="champ-input"
                                placeholder="Ajouter un commentaire académique"
                                value={commentByReport[report.id] ?? ''}
                                onChange={(event) =>
                                  setCommentByReport((prev) => ({ ...prev, [report.id]: event.target.value }))
                                }
                              />
                              <IconButton
                                type="submit"
                                icon="send"
                                label={submittingCommentId === report.id ? 'Envoi du commentaire…' : 'Envoyer le commentaire'}
                                disabled={submittingCommentId === report.id}
                              />
                            </form>
                          </WorkspaceReportCard>
                        ))
                      )}
                    </div>

                    <div className="card-subpanel">
                      <div className="workspace-subheading">
                        <Icon name="clipboard" size={17} />
                        <h3 className="admin-section-titre">Évaluation académique et finale</h3>
                      </div>
                      {evaluation?.finalisee ? (
                        <div className="workspace-grade-pair">
                          <WorkspaceGrade label="Note académique" note={evaluation.note_academique} appreciation={evaluation.appreciation_academique} />
                          <WorkspaceGrade label="Évaluation entreprise" note={evaluation.note_entreprise} appreciation={evaluation.appreciation_entreprise} />
                        </div>
                      ) : evaluation?.note_academique ? (
                        <>
                          <WorkspaceGrade label="Note académique enregistrée" note={evaluation.note_academique} appreciation={evaluation.appreciation_academique} />
                          <p className="admin-section-desc">La fiche entreprise sera visible dès la finalisation du stage.</p>
                        </>
                      ) : stageDetail.statut === 'termine' ? (
                        <WorkspaceGradeEditor
                          id="evaluation-encadrant"
                          note={gradeValue}
                          appreciation={gradeAppreciation}
                          onNoteChange={setGradeValue}
                          onAppreciationChange={setGradeAppreciation}
                          onSubmit={(event) => void handleSubmitGrade(event)}
                          disabled={isGrading}
                          submitLabel={isGrading ? 'Enregistrement…' : 'Enregistrer la note définitive'}
                          hint="Saisie unique."
                        />
                      ) : (
                        <WorkspaceEmpty icon="lock" title="Notation à venir" detail="La notation sera disponible après le dépôt du rapport final." />
                      )}
                    </div>
                  </>
                ) : null}
              </section>
            ) : null}
          </>
        )}
      </div>
    </AppShell>
  )
}
