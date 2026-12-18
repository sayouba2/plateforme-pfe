import { useEffect, useState, type FormEvent } from 'react'
import { evaluateRouteAccess } from '../auth/routeGuard.ts'
import { AppShell } from '../components/layout/AppShell.tsx'
import { AuthLayout } from '../components/layout/AuthLayout.tsx'
import { AlertBanner } from '../components/ui/AlertBanner.tsx'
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

interface TutorSpacePageProps {
  readonly onNavigate: (path: string, options?: { readonly replace?: boolean }) => void
}

export function TutorSpacePage({ onNavigate }: TutorSpacePageProps) {
  const { status, user, markSessionExpired } = useAuth()
  const decision = evaluateRouteAccess(status, user)
  const redirectTarget = decision.action === 'redirect' ? decision.to : null

  const [tutor, setTutor] = useState<AuthenticatedUser | null>(null)
  const [accessState, setAccessState] = useState<'loading' | 'ready' | 'forbidden' | 'error'>(
    'loading',
  )
  const [stages, setStages] = useState<readonly SupervisorStageDetail[]>([])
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
        if (page.results[0]) setSelectedStageId(page.results[0].id)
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
  }, [decision.action, user, markSessionExpired, onNavigate])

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
      () => {
        if (!active || controller.signal.aborted) return
        setReports([])
      },
    )
    return () => {
      active = false
      controller.abort()
    }
  }, [selectedStageId])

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
    return (
      <AuthLayout titre="Accès non autorisé">
        <AlertBanner
          variant="error"
          message="Cet espace est réservé aux tuteurs entreprise actifs."
        />
      </AuthLayout>
    )
  }

  const activeStage = stages.find((s) => s.id === selectedStageId) ?? stages[0] ?? null

  return (
    <AppShell
      user={tutor ?? user}
      currentPath="/espace-tuteur"
      title="Suivi de mes stagiaires"
      subtitle="Consultez les rapports PDF de vos stagiaires, partagez vos retours et complétez la fiche d’évaluation entreprise."
      onNavigate={onNavigate}
    >
      {successMsg ? <AlertBanner variant="success" message={successMsg} /> : null}
      {errorMsg ? <AlertBanner variant="error" message={errorMsg} /> : null}

      <section className="admin-carte" aria-labelledby="titre-stages-tuteur">
        <h2 id="titre-stages-tuteur" className="admin-section-titre">
          Mes stagiaires affectés ({stages.length})
        </h2>
        {stages.length === 0 ? (
          <AlertBanner
            variant="info"
            message="Aucun stagiaire ne vous est encore affecté par votre entreprise."
          />
        ) : (
          <div className="candidate-list">
            {stages.map((st) => (
              <div
                key={st.id}
                className={`candidate-card ${activeStage?.id === st.id ? 'candidate-card--selected' : ''}`}
              >
                <div className="candidate-card-head">
                  <div>
                    <div className="candidate-title-row">
                      <h3 className="candidate-name">
                        {st.student.first_name} {st.student.last_name}
                      </h3>
                      <span className="admin-statut admin-statut--succes">
                        {STAGE_STATUS_LABELS[st.statut]}
                      </span>
                    </div>
                    <p className="candidate-sub">
                      {st.offer.title} · {st.company.nom} · Début : {st.date_debut}
                    </p>
                  </div>
                  <button
                    type="button"
                    className="bouton-secondaire-espace"
                    onClick={() => setSelectedStageId(st.id)}
                  >
                    {activeStage?.id === st.id ? 'Sélectionné' : 'Ouvrir le suivi'}
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {activeStage ? (
        <section className="admin-carte" aria-labelledby="titre-detail-tuteur">
          <h2 id="titre-detail-tuteur" className="admin-section-titre">
            Rapports &amp; évaluation — {activeStage.student.first_name}{' '}
            {activeStage.student.last_name}
          </h2>

          {reports.length === 0 ? (
            <AlertBanner variant="info" message="Aucun rapport déposé par le stagiaire." />
          ) : (
            <div className="candidate-list">
              {reports.map((rep) => (
                <article key={rep.id} className="candidate-card">
                  <div className="candidate-card-head">
                    <div>
                      <h4>{rep.titre || rep.fichier_nom_original}</h4>
                      <p className="candidate-sub">
                        {rep.type_rapport === 'final' ? 'Rapport final' : 'Rapport d’avancement'} ·{' '}
                        {rep.fichier_nom_original}
                      </p>
                    </div>
                    <a
                      className="bouton-secondaire-espace"
                      href={recruitmentService.reportDownloadUrl(rep.id)}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      Télécharger le PDF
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

                  <div className="inline-assign">
                    <input
                      type="text"
                      className="champ-input"
                      placeholder="Ajouter un commentaire sur ce rapport…"
                      value={commentByReport[rep.id] ?? ''}
                      onChange={(e) =>
                        setCommentByReport((prev) => ({ ...prev, [rep.id]: e.target.value }))
                      }
                    />
                    <button
                      type="button"
                      className="bouton-secondaire-espace"
                      disabled={isBusy || !(commentByReport[rep.id] ?? '').trim()}
                      onClick={() => void handleComment(rep.id)}
                    >
                      Commenter
                    </button>
                  </div>
                </article>
              ))}
            </div>
          )}

          <div className="card-subpanel">
            <h3 className="admin-section-titre">Fiche d’évaluation entreprise</h3>
            {evaluation?.note_entreprise !== null && evaluation?.note_entreprise !== undefined ? (
              <p>
                Note entreprise soumise : <strong>{evaluation.note_entreprise} / 20</strong> —{' '}
                {evaluation.appreciation_entreprise || 'Aucune appréciation complémentaire.'}
              </p>
            ) : activeStage.statut === 'termine' ? (
              <form className="formulaire" onSubmit={(e) => void handleSubmitEvaluation(e)}>
                <div className="champ">
                  <label className="champ-label" htmlFor="tutor-note">
                    Note entreprise sur 20
                  </label>
                  <input
                    id="tutor-note"
                    type="number"
                    min="0"
                    max="20"
                    step="0.25"
                    required
                    className="champ-input"
                    value={noteInput}
                    onChange={(e) => setNoteInput(e.target.value)}
                  />
                </div>
                <div className="champ">
                  <label className="champ-label" htmlFor="tutor-appreciation">
                    Appréciation globale
                  </label>
                  <textarea
                    id="tutor-appreciation"
                    className="champ-input champ-zone"
                    rows={3}
                    maxLength={2000}
                    value={appreciationInput}
                    onChange={(e) => setAppreciationInput(e.target.value)}
                  />
                </div>
                <button type="submit" className="bouton-auth-principal app-header-cta" disabled={isBusy}>
                  Enregistrer la fiche d’évaluation
                </button>
              </form>
            ) : (
              <AlertBanner
                variant="info"
                message="La fiche d’évaluation entreprise sera ouverte dès le dépôt du rapport final par le stagiaire."
              />
            )}
          </div>
        </section>
      ) : null}
    </AppShell>
  )
}
