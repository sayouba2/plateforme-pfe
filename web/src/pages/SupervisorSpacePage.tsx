import { useEffect, useState } from 'react'
import { evaluateRouteAccess, homePathFor } from '../auth/routeGuard.ts'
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
  const [stageDetail, setStageDetail] = useState<SupervisorStageDetail | null>(null)
  const [isLoadingDetail, setIsLoadingDetail] = useState(false)
  const [detailError, setDetailError] = useState<string | null>(null)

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
  }, [accessState, stagesPage, stageService, markSessionExpired, onNavigate])

  useEffect(() => {
    if (accessState !== 'verified' || selectedStageId === null) return
    const stageId = selectedStageId
    const controller = new AbortController()
    async function loadDetail() {
      setIsLoadingDetail(true)
      setDetailError(null)
      try {
        const res = await stageService.getSupervisorStage(stageId, controller.signal)
        if (!controller.signal.aborted) setStageDetail(res)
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
            return
          }
          setDetailError(err.message)
        } else {
          setDetailError('Impossible de charger le détail du stage.')
        }
      } finally {
        if (!controller.signal.aborted) setIsLoadingDetail(false)
      }
    }
    void loadDetail()
    return () => controller.abort()
  }, [accessState, selectedStageId, stageService, markSessionExpired, onNavigate])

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
                            onClick={() => setSelectedStageId(stage.id)}
                          >
                            Détail du stage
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
                Détail du stage #{selectedStageId}
              </h2>
              <button
                type="button"
                className="bouton-secondaire-espace"
                onClick={() => {
                  setSelectedStageId(null)
                  setStageDetail(null)
                  setDetailError(null)
                }}
              >
                Fermer le détail
              </button>
            </div>
            {detailError ? <AlertBanner variant="error" message={detailError} /> : null}
            {isLoadingDetail ? (
              <AlertBanner variant="info" message="Chargement du détail du stage…" />
            ) : stageDetail ? (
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
                  <dt>Offre / Mission</dt>
                  <dd>
                    {stageDetail.offer.title} — {stageDetail.offer.location} (début{' '}
                    {stageDetail.date_debut})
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
                  <dt>Convention</dt>
                  <dd>
                    #{stageDetail.convention_id} ·{' '}
                    {CONVENTION_STATUS_LABELS[stageDetail.convention_statut] ??
                      stageDetail.convention_statut}
                  </dd>
                </div>
                <div>
                  <dt>Statut du stage</dt>
                  <dd>{STAGE_STATUS_LABELS[stageDetail.statut] ?? stageDetail.statut}</dd>
                </div>
              </dl>
            ) : null}
          </section>
        ) : null}
      </main>
    </div>
  )
}
