import { useEffect, useState, type FormEvent } from 'react'
import { evaluateRouteAccess, homePathFor } from '../auth/routeGuard.ts'
import { WorkspaceEmpty, WorkspaceHeading, WorkspaceIdentity } from '../components/admin/WorkspaceBlocks.tsx'
import { WorkspaceOverview } from '../components/admin/WorkspaceOverview.tsx'
import { WorkspaceDate, WorkspaceGrade, WorkspaceGradeEditor, WorkspaceReportCard } from '../components/admin/WorkspaceStageBlocks.tsx'
import { AppShell } from '../components/layout/AppShell.tsx'
import { AuthLayout } from '../components/layout/AuthLayout.tsx'
import { tutorSections, type SupervisionSectionId } from '../components/layout/workspaceRoutes.ts'
import { AlertBanner } from '../components/ui/AlertBanner.tsx'
import { Icon } from '../components/ui/Icon.tsx'
import { IconButton } from '../components/ui/IconButton.tsx'
import { useAuth } from '../context/useAuth.ts'
import { accountService } from '../services/accountService.ts'
import { recruitmentService } from '../services/recruitmentService.ts'
import { ApiClientError, type AuthenticatedUser } from '../types/auth.ts'
import {
  STAGE_STATUS_LABELS,
  type StageReport,
  type SupervisorEvaluation,
  type SupervisorStageDetail,
} from '../types/internships.ts'
import './RoleWorkspace.css'

interface TutorSpacePageProps {
  readonly section: SupervisionSectionId
  readonly onNavigate: (path: string, options?: { readonly replace?: boolean }) => void
}

export function TutorSpacePage({ section, onNavigate }: TutorSpacePageProps) {
  const { status, user, markSessionExpired } = useAuth()
  const decision = evaluateRouteAccess(status, user)
  const redirectTarget = decision.action === 'redirect' ? decision.to : null

  const [tutor, setTutor] = useState<AuthenticatedUser | null>(null)
  const [accessState, setAccessState] = useState<'loading' | 'ready' | 'forbidden' | 'error'>(
    'loading',
  )
  const [stages, setStages] = useState<readonly SupervisorStageDetail[]>([])
  const [stageCount, setStageCount] = useState<number | null>(null)
  const [reloadTick, setReloadTick] = useState(0)
  const [selectedStageId, setSelectedStageId] = useState<number | null>(null)
  const [reports, setReports] = useState<readonly StageReport[]>([])
  const [evaluation, setEvaluation] = useState<SupervisorEvaluation | null>(null)
  const [commentByReport, setCommentByReport] = useState<Record<number, string>>({})
  const [noteInput, setNoteInput] = useState('')
  const [appreciationInput, setAppreciationInput] = useState('')
  const [isBusy, setIsBusy] = useState(false)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [successMsg, setSuccessMsg] = useState<string | null>(null)

  useEffect(() => {
    if (redirectTarget) onNavigate(redirectTarget, { replace: true })
  }, [redirectTarget, onNavigate])

  useEffect(() => {
    if (decision.action !== 'verify' || !user) return
    const controller = new AbortController()
    let active = true
    Promise.all([
      accountService.getTutorProfile(controller.signal),
      recruitmentService.listTutorStages(1, controller.signal),
    ]).then(
      ([profile, page]) => {
        if (!active || controller.signal.aborted) return
        setTutor(profile)
        setStages(page.results)
        setStageCount(page.count)
        setSelectedStageId((prev) =>
          prev !== null && page.results.some((s) => s.id === prev)
            ? prev
            : (page.results[0]?.id ?? null),
        )
        setAccessState('ready')
      },
      (err: unknown) => {
        if (!active || controller.signal.aborted) return
        if (err instanceof ApiClientError && err.status === 401) {
          markSessionExpired()
          onNavigate('/connexion', { replace: true })
          return
        }
        if (err instanceof ApiClientError && err.status === 403) {
          setAccessState('forbidden')
          return
        }
        setAccessState('error')
        setErrorMsg(
          err instanceof ApiClientError ? err.message : 'Impossible de charger votre espace.',
        )
      },
    )
    return () => {
      active = false
      controller.abort()
    }
  }, [decision.action, user, reloadTick, markSessionExpired, onNavigate])

  useEffect(() => {
    if (selectedStageId === null) return
    const controller = new AbortController()
    let active = true
    Promise.all([
      recruitmentService.listTutorStageReports(selectedStageId, controller.signal),
      recruitmentService.getTutorStageEvaluation(selectedStageId, controller.signal),
    ]).then(
      ([repList, ev]) => {
        if (!active || controller.signal.aborted) return
        setReports(repList)
        setEvaluation(ev)
      },
      (err: unknown) => {
        if (!active || controller.signal.aborted) return
        if (err instanceof ApiClientError && err.status === 401) {
          markSessionExpired()
          onNavigate('/connexion', { replace: true })
          return
        }
        setReports([])
        setEvaluation(null)
      },
    )
    return () => {
      active = false
      controller.abort()
    }
  }, [selectedStageId, reloadTick, markSessionExpired, onNavigate])

  async function handleComment(reportId: number) {
    const content = (commentByReport[reportId] ?? '').trim()
    if (!content || isBusy) return
    setIsBusy(true)
    setErrorMsg(null)
    setSuccessMsg(null)
    try {
      const created = await recruitmentService.commentTutorReport(reportId, content)
      setReports((prev) =>
        prev.map((r) =>
          r.id === reportId ? { ...r, commentaires: [...r.commentaires, created] } : r,
        ),
      )
      setCommentByReport((prev) => ({ ...prev, [reportId]: '' }))
      setSuccessMsg('Commentaire enregistré sur le rapport.')
    } catch (err) {
      setErrorMsg(err instanceof ApiClientError ? err.message : 'Impossible d’ajouter le commentaire.')
    } finally {
      setIsBusy(false)
    }
  }

  async function handleSubmitEvaluation(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (selectedStageId === null || !noteInput.trim() || isBusy) return
    setIsBusy(true)
    setErrorMsg(null)
    setSuccessMsg(null)
    try {
      const updated = await recruitmentService.submitTutorEvaluation(
        selectedStageId,
        noteInput.trim(),
        appreciationInput,
      )
      setEvaluation(updated)
      setStages((prev) =>
        prev.map((s) => (s.id === selectedStageId ? { ...s, statut: updated.stage_statut } : s)),
      )
      setSuccessMsg('Fiche d’évaluation entreprise enregistrée.')
    } catch (err) {
      setErrorMsg(err instanceof ApiClientError ? err.message : 'Impossible d’enregistrer la fiche.')
    } finally {
      setIsBusy(false)
    }
  }

  if (decision.action === 'loading' || accessState === 'loading') {
    return (
      <AuthLayout titre="Espace tuteur entreprise">
        <AlertBanner variant="info" message="Vérification de votre accès…" />
      </AuthLayout>
    )
  }

  if (decision.action === 'redirect' || !user) return null

  if (accessState === 'forbidden') {
    const targetHome = homePathFor(user.role)
    return (
      <AuthLayout titre="Accès non autorisé">
        <AlertBanner
          variant="error"
          message="Cet espace est réservé aux tuteurs entreprise actifs."
        />
        <div className="auth-actions-centre">
          <button
            type="button"
            className="bouton-auth-principal"
            onClick={() => onNavigate(targetHome, { replace: true })}
          >
            Retour à mon espace
          </button>
        </div>
      </AuthLayout>
    )
  }

  const activeSection = tutorSections.find(({ id }) => id === section) ?? tutorSections[0]
  const activeStage = stages.find((stage) => stage.id === selectedStageId) ?? stages[0] ?? null
  const stageCountDetail = stageCount !== stages.length ? 'Sur la page affichée' : undefined

  return (
    <AppShell
      user={tutor ?? user}
      currentPath={activeSection.path}
      title={activeSection.label}
      subtitle="Consultez les rapports, commentez-les et complétez les évaluations de l’entreprise."
      sections={tutorSections}
      activeSection={section}
      onSectionChange={(id) => {
        const next = tutorSections.find((item) => item.id === id)
        if (next) onNavigate(next.path)
      }}
      headerActions={
        <IconButton
          icon="refresh"
          label="Actualiser mes stagiaires"
          onClick={() => setReloadTick((prev) => prev + 1)}
          disabled={isBusy}
        />
      }
      onNavigate={onNavigate}
    >
      <div className="role-workspace">
        {successMsg ? <AlertBanner variant="success" message={successMsg} /> : null}
        {errorMsg ? <AlertBanner variant="error" message={errorMsg} /> : null}

        {section === 'overview' ? (
          <>
            {stageCount !== null ? (
              <WorkspaceOverview
                label="Vue d’ensemble de vos stages"
                metrics={[
                  { label: 'Stages affectés', value: stageCount, icon: 'users' },
                  {
                    label: 'En cours',
                    value: stages.filter((stage) => stage.statut === 'en_cours').length,
                    detail: stageCountDetail,
                    icon: 'clock',
                    total: stages.length,
                  },
                  {
                    label: 'Évalués',
                    value: stages.filter((stage) => stage.statut === 'evalue').length,
                    detail: stageCountDetail,
                    icon: 'check',
                    total: stages.length,
                  },
                ]}
              />
            ) : null}

            <section className="admin-carte" aria-labelledby="titre-overview-tuteur">
              <WorkspaceHeading id="titre-overview-tuteur" icon="dashboard" title="Accès rapide" />
              <div className="workspace-overview-links">
                <button
                  type="button"
                  className="workspace-overview-link"
                  onClick={() => onNavigate('/espace-tuteur/stagiaires')}
                >
                  <span className="workspace-icon"><Icon name="users" size={20} /></span>
                  <span className="workspace-overview-link-copy">
                    <strong>Mes stagiaires</strong>
                    <span>Suivre les rapports déposés, commenter et saisir l’évaluation entreprise.</span>
                  </span>
                  <Icon name="arrowRight" size={17} />
                </button>
              </div>
            </section>
          </>
        ) : (
          <div className={activeStage ? 'role-workspace-split' : undefined}>
            <section className="admin-carte" aria-labelledby="titre-stages-tuteur">
              <WorkspaceHeading id="titre-stages-tuteur" icon="users" title="Mes stagiaires" />
              {stages.length === 0 ? (
                <WorkspaceEmpty
                  icon="users"
                  title="Aucun stagiaire affecté"
                  detail="Les stagiaires confiés par votre entreprise apparaîtront ici."
                />
              ) : (
                <ul className="role-workspace-roster">
                  {stages.map((stage) => (
                    <li key={stage.id}>
                      <button
                        type="button"
                        className="role-workspace-roster-button"
                        aria-pressed={activeStage?.id === stage.id}
                        aria-controls="suivi-stage-tuteur"
                        onClick={() => {
                          setSelectedStageId(stage.id)
                          setNoteInput('')
                          setAppreciationInput('')
                          setEvaluation(null)
                          setErrorMsg(null)
                          setSuccessMsg(null)
                        }}
                      >
                        <WorkspaceIdentity
                          name={`${stage.student.first_name} ${stage.student.last_name}`}
                          detail={stage.offer.title}
                        />
                        <span className="admin-statut" data-status={stage.statut}>
                          {STAGE_STATUS_LABELS[stage.statut]}
                        </span>
                        <span className="workspace-roster-arrow"><Icon name="chevronRight" size={16} /></span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            {activeStage ? (
              <section
                id="suivi-stage-tuteur"
                className="admin-carte"
                aria-labelledby="titre-detail-tuteur"
              >
                <WorkspaceHeading
                  id="titre-detail-tuteur"
                  icon="clipboard"
                  title={`${activeStage.student.first_name} ${activeStage.student.last_name}`}
                  description={activeStage.offer.title}
                  actions={<span className="admin-statut" data-status={activeStage.statut}>{STAGE_STATUS_LABELS[activeStage.statut]}</span>}
                />
                <dl className="workspace-dossier-meta">
                  <div>
                    <dt><Icon name="building" size={15} /> Entreprise</dt>
                    <dd>{activeStage.company.nom}</dd>
                  </div>
                  <div>
                    <dt><Icon name="calendar" size={15} /> Début du stage</dt>
                    <dd><WorkspaceDate value={activeStage.date_debut} /></dd>
                  </div>
                </dl>

                <div className="role-workspace-report-list">
                  <div className="workspace-subheading">
                    <Icon name="file" size={17} />
                    <h3 className="admin-section-titre">Rapports déposés</h3>
                    <span className="role-workspace-tab-count">{reports.length}</span>
                  </div>

                  {reports.length === 0 ? (
                    <WorkspaceEmpty icon="file" title="Aucun rapport déposé" />
                  ) : (
                    <div className="candidate-list">
                      {reports.map((report) => (
                        <WorkspaceReportCard
                          key={report.id}
                          report={report}
                          downloadUrl={recruitmentService.reportDownloadUrl(report.id)}
                        >
                          <form
                            className="workspace-comment-form"
                            onSubmit={(event) => {
                              event.preventDefault()
                              void handleComment(report.id)
                            }}
                          >
                            <label className="sr-only" htmlFor={`tutor-report-comment-${report.id}`}>
                              Commentaire sur {report.titre || report.fichier_nom_original}
                            </label>
                            <input
                              id={`tutor-report-comment-${report.id}`}
                              type="text"
                              className="champ-input"
                              placeholder="Ajouter un commentaire sur ce rapport"
                              value={commentByReport[report.id] ?? ''}
                              onChange={(event) =>
                                setCommentByReport((prev) => ({ ...prev, [report.id]: event.target.value }))
                              }
                            />
                            <IconButton
                              type="submit"
                              icon="send"
                              label="Envoyer le commentaire"
                              disabled={isBusy || !(commentByReport[report.id] ?? '').trim()}
                            />
                          </form>
                        </WorkspaceReportCard>
                      ))}
                    </div>
                  )}
                </div>

                <div className="card-subpanel">
                  <div className="workspace-subheading">
                    <Icon name="clipboard" size={17} />
                    <h3 className="admin-section-titre">Fiche d’évaluation entreprise</h3>
                  </div>
                  {evaluation?.note_entreprise !== null && evaluation?.note_entreprise !== undefined ? (
                    <div className="stack-vertical">
                      <WorkspaceGrade
                        label="Note entreprise soumise"
                        note={evaluation.note_entreprise}
                        appreciation={evaluation.appreciation_entreprise}
                      />
                      {evaluation.note_academique !== null &&
                      evaluation.note_academique !== undefined ? (
                        <WorkspaceGrade
                          label="Note académique finale"
                          note={evaluation.note_academique}
                          appreciation={evaluation.appreciation_academique}
                        />
                      ) : null}
                    </div>
                  ) : activeStage.statut === 'termine' ? (
                    <WorkspaceGradeEditor
                      id="evaluation-tuteur"
                      note={noteInput}
                      appreciation={appreciationInput}
                      onNoteChange={setNoteInput}
                      onAppreciationChange={setAppreciationInput}
                      onSubmit={(event) => void handleSubmitEvaluation(event)}
                      disabled={isBusy}
                      submitLabel={isBusy ? 'Enregistrement…' : 'Enregistrer l’évaluation'}
                    />
                  ) : (
                    <WorkspaceEmpty
                      icon="lock"
                      title="Évaluation à venir"
                      detail="La fiche sera disponible après le dépôt du rapport final par le stagiaire."
                    />
                  )}
                </div>
              </section>
            ) : null}
          </div>
        )}
      </div>
    </AppShell>
  )
}
