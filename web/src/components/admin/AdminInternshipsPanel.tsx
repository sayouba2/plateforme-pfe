import { useEffect, useRef, useState } from 'react'
import { AlertBanner } from '../ui/AlertBanner.tsx'
import {
  internshipsService,
  type InternshipsService,
} from '../../services/internshipsService.ts'
import type { PaginatedResponse } from '../../types/admin.ts'
import { ApiClientError } from '../../types/auth.ts'
import type {
  AdminApplication,
  AdminConvention,
  AdminStage,
  PersonSummary,
} from '../../types/internships.ts'

interface AdminInternshipsPanelProps {
  readonly reloadTick: number
  readonly onSessionExpired: () => void
  readonly onForbidden: () => void
  readonly onMfaRequired: () => void
  readonly onSuccess: (message: string) => void
  readonly onError: (message: string) => void
  readonly service?: InternshipsService
}

type SubView = 'conventions' | 'stages' | 'candidatures'

type DialogAction =
  | { readonly kind: 'validate'; readonly convention: AdminConvention }
  | { readonly kind: 'reject'; readonly convention: AdminConvention }
  | { readonly kind: 'assign'; readonly stage: AdminStage; readonly supervisor: PersonSummary }

const CONVENTION_LABELS: Readonly<Record<string, string>> = {
  generee: 'Générée',
  approuvee: 'Approuvée (entreprise)',
  validee: 'Validée',
  rejetee: 'Rejetée',
}

const STAGE_LABELS: Readonly<Record<string, string>> = {
  en_cours: 'En cours',
  termine: 'Terminé',
  evalue: 'Évalué',
}

const APPLICATION_LABELS: Readonly<Record<string, string>> = {
  soumise: 'Soumise',
  acceptee: 'Acceptée',
  refusee: 'Refusée',
  retiree: 'Retirée',
}

function fullPersonName(person: PersonSummary | null): string {
  if (!person) return 'Non affecté'
  return `${person.first_name} ${person.last_name}`.trim() || person.email
}

function PaginationBar({
  page,
  total,
  hasPrev,
  hasNext,
  disabled,
  label,
  onPrev,
  onNext,
}: {
  readonly page: number
  readonly total: number
  readonly hasPrev: boolean
  readonly hasNext: boolean
  readonly disabled: boolean
  readonly label: string
  readonly onPrev: () => void
  readonly onNext: () => void
}) {
  return (
    <div className="admin-pagination">
      <span className="admin-pagination-info">
        Page {page} · {total} {label}
      </span>
      <div className="admin-pagination-boutons">
        <button
          type="button"
          className="bouton-secondaire-espace"
          disabled={!hasPrev || disabled}
          onClick={onPrev}
        >
          Précédent
        </button>
        <button
          type="button"
          className="bouton-secondaire-espace"
          disabled={!hasNext || disabled}
          onClick={onNext}
        >
          Suivant
        </button>
      </div>
    </div>
  )
}

export function AdminInternshipsPanel({
  reloadTick,
  onSessionExpired,
  onForbidden,
  onMfaRequired,
  onSuccess,
  onError,
  service = internshipsService,
}: AdminInternshipsPanelProps) {
  const [subView, setSubView] = useState<SubView>('conventions')
  const [localReload, setLocalReload] = useState(0)

  const [convStatus, setConvStatus] = useState('')
  const [convPage, setConvPage] = useState(1)
  const [conventions, setConventions] = useState<PaginatedResponse<AdminConvention> | null>(null)

  const [stageStatus, setStageStatus] = useState('')
  const [stagePage, setStagePage] = useState(1)
  const [stages, setStages] = useState<PaginatedResponse<AdminStage> | null>(null)
  const [supervisors, setSupervisors] = useState<readonly PersonSummary[]>([])
  const [selectedSupByStage, setSelectedSupByStage] = useState<Record<number, number>>({})

  const [appStatus, setAppStatus] = useState('')
  const [appPage, setAppPage] = useState(1)
  const [applications, setApplications] = useState<PaginatedResponse<AdminApplication> | null>(null)

  const [isLoading, setIsLoading] = useState(false)
  const [panelError, setPanelError] = useState<string | null>(null)

  const [dialogAction, setDialogAction] = useState<DialogAction | null>(null)
  const [rejectReason, setRejectReason] = useState('')
  const [isActing, setIsActing] = useState(false)
  const dialogRef = useRef<HTMLDialogElement | null>(null)

  useEffect(() => {
    const controller = new AbortController()

    async function loadData() {
      setIsLoading(true)
      setPanelError(null)
      try {
        if (subView === 'conventions') {
          const res = await service.listAdminConventions(
            { ...(convStatus ? { statut: convStatus } : {}), page: convPage },
            controller.signal,
          )
          if (!controller.signal.aborted) setConventions(res)
        } else if (subView === 'stages') {
          const [stagesRes, supsRes] = await Promise.all([
            service.listAdminStages(
              { ...(stageStatus ? { statut: stageStatus } : {}), page: stagePage },
              controller.signal,
            ),
            service.listActiveSupervisors(controller.signal),
          ])
          if (!controller.signal.aborted) {
            setStages(stagesRes)
            setSupervisors(supsRes.results)
          }
        } else {
          const res = await service.listAdminApplications(
            { ...(appStatus ? { statut: appStatus } : {}), page: appPage },
            controller.signal,
          )
          if (!controller.signal.aborted) setApplications(res)
        }
      } catch (error) {
        if (controller.signal.aborted) return
        if (error instanceof ApiClientError) {
          if (error.status === 401) {
            onSessionExpired()
            return
          }
          if (error.status === 403) {
            if (error.code === 'MFA_REQUIRED') {
              onMfaRequired()
              return
            }
            onForbidden()
            return
          }
          setPanelError(error.message)
        } else {
          setPanelError('Impossible de charger les dossiers administratifs.')
        }
      } finally {
        if (!controller.signal.aborted) setIsLoading(false)
      }
    }

    void loadData()
    return () => controller.abort()
  }, [
    subView,
    convStatus,
    convPage,
    stageStatus,
    stagePage,
    appStatus,
    appPage,
    localReload,
    reloadTick,
    service,
    onSessionExpired,
    onForbidden,
    onMfaRequired,
  ])

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    if (dialogAction && !dialog.open) {
      dialog.showModal()
    } else if (!dialogAction && dialog.open) {
      dialog.close()
    }
  }, [dialogAction])

  function closeDialog() {
    if (isActing) return
    const dialog = dialogRef.current
    if (dialog) {
      dialog.returnValue = ''
      if (dialog.open) dialog.close()
    }
    setDialogAction(null)
    setRejectReason('')
  }

  async function confirmDialogAction() {
    if (!dialogAction || isActing) return
    setIsActing(true)
    try {
      if (dialogAction.kind === 'validate') {
        const res = await service.validateConvention(dialogAction.convention.id)
        onSuccess(
          `Convention #${res.id} validée. Le stage #${res.stage_id ?? ''} est maintenant en cours.`,
        )
      } else if (dialogAction.kind === 'reject') {
        const res = await service.rejectConvention(dialogAction.convention.id, rejectReason)
        onSuccess(`Convention #${res.id} rejetée.`)
      } else {
        const res = await service.assignSupervisor(
          dialogAction.stage.id,
          dialogAction.supervisor.id,
        )
        onSuccess(
          `Encadrant ${fullPersonName(res.encadrant_academique)} affecté au stage #${res.id}.`,
        )
      }
      setDialogAction(null)
      setRejectReason('')
      setLocalReload((prev) => prev + 1)
    } catch (error) {
      if (error instanceof ApiClientError) {
        if (error.status === 401) {
          onSessionExpired()
          return
        }
        if (error.status === 403 && error.code === 'MFA_REQUIRED') {
          onMfaRequired()
          return
        }
        onError(error.message)
      } else {
        onError('L’opération administrative a échoué.')
      }
      setDialogAction(null)
    } finally {
      setIsActing(false)
    }
  }

  return (
    <section
      id="panneau-dossiers"
      role="tabpanel"
      aria-labelledby="onglet-dossiers"
      className="admin-carte"
    >
      <div className="admin-section-entete">
        <div>
          <h2 id="titre-dossiers" className="admin-section-titre">
            Conventions, stages et suivi administratif (F41, F42, ADM-07)
          </h2>
          <p className="admin-section-desc">
            Validez ou rejetez les conventions approuvées, affectez les encadrants académiques
            actifs et consultez les dossiers avec traçabilité complète.
          </p>
        </div>
      </div>

      <div className="admin-onglets" role="tablist" aria-label="Sous-sections dossiers">
        <button
          type="button"
          role="tab"
          aria-selected={subView === 'conventions'}
          className={`admin-onglet ${subView === 'conventions' ? 'admin-onglet--actif' : ''}`}
          onClick={() => setSubView('conventions')}
        >
          Conventions (F41)
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={subView === 'stages'}
          className={`admin-onglet ${subView === 'stages' ? 'admin-onglet--actif' : ''}`}
          onClick={() => setSubView('stages')}
        >
          Stages &amp; Affectations (F42)
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={subView === 'candidatures'}
          className={`admin-onglet ${subView === 'candidatures' ? 'admin-onglet--actif' : ''}`}
          onClick={() => setSubView('candidatures')}
        >
          Candidatures (lecture seule)
        </button>
      </div>

      {panelError ? <AlertBanner variant="error" message={panelError} /> : null}

      {subView === 'conventions' ? (
        <>
          <div className="admin-filtres">
            <div className="champ">
              <label className="champ-label" htmlFor="filtre-statut-conv">
                Statut de convention
              </label>
              <select
                id="filtre-statut-conv"
                className="champ-input"
                value={convStatus}
                onChange={(e) => {
                  setConvStatus(e.target.value)
                  setConvPage(1)
                }}
              >
                <option value="">Tous les statuts</option>
                <option value="approuvee">Approuvée (en attente admin)</option>
                <option value="generee">Générée</option>
                <option value="validee">Validée</option>
                <option value="rejetee">Rejetée</option>
              </select>
            </div>
          </div>

          {isLoading && !conventions ? (
            <AlertBanner variant="info" message="Chargement des conventions…" />
          ) : conventions && conventions.results.length === 0 ? (
            <AlertBanner variant="info" message="Aucune convention enregistrée." />
          ) : conventions ? (
            <>
              <div
                className="table-wrapper"
                tabIndex={0}
                role="region"
                aria-labelledby="titre-dossiers"
              >
                <table className="admin-table">
                  <caption className="sr-only">Liste administrative des conventions de stage</caption>
                  <thead>
                    <tr>
                      <th scope="col">Convention</th>
                      <th scope="col">Étudiant</th>
                      <th scope="col">Entreprise / Offre</th>
                      <th scope="col">Statut</th>
                      <th scope="col">Décision (F41)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {conventions.results.map((conv) => (
                      <tr key={conv.id}>
                        <th scope="row">
                          #{conv.id} · Début {conv.date_debut}
                        </th>
                        <td data-label="Étudiant">
                          <div className="admin-cell-primaire">{fullPersonName(conv.student)}</div>
                          <div className="admin-cell-secondaire">{conv.student.email}</div>
                        </td>
                        <td data-label="Entreprise / Offre">
                          <div className="admin-cell-primaire">{conv.company_name}</div>
                          <div className="admin-cell-secondaire">{conv.offer_title}</div>
                        </td>
                        <td data-label="Statut">
                          <span className="admin-statut">
                            {CONVENTION_LABELS[conv.statut] ?? conv.statut}
                          </span>
                        </td>
                        <td data-label="Décision (F41)">
                          {conv.statut === 'approuvee' ? (
                            <div className="admin-pagination-boutons">
                              <button
                                type="button"
                                className="bouton-valider-entreprise"
                                disabled={isActing}
                                onClick={() =>
                                  setDialogAction({ kind: 'validate', convention: conv })
                                }
                              >
                                Valider
                              </button>
                              <button
                                type="button"
                                className="bouton-secondaire-espace"
                                disabled={isActing}
                                onClick={() =>
                                  setDialogAction({ kind: 'reject', convention: conv })
                                }
                              >
                                Rejeter
                              </button>
                            </div>
                          ) : (
                            <span className="admin-cell-secondaire">
                              {conv.stage_id ? `Stage #${conv.stage_id}` : 'Aucune action requise'}
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <PaginationBar
                page={convPage}
                total={conventions.count}
                hasPrev={Boolean(conventions.previous)}
                hasNext={Boolean(conventions.next)}
                disabled={isLoading}
                label="convention(s)"
                onPrev={() => setConvPage((p) => Math.max(1, p - 1))}
                onNext={() => setConvPage((p) => p + 1)}
              />
            </>
          ) : null}
        </>
      ) : subView === 'stages' ? (
        <>
          <div className="admin-filtres">
            <div className="champ">
              <label className="champ-label" htmlFor="filtre-statut-stage">
                Statut du stage
              </label>
              <select
                id="filtre-statut-stage"
                className="champ-input"
                value={stageStatus}
                onChange={(e) => {
                  setStageStatus(e.target.value)
                  setStagePage(1)
                }}
              >
                <option value="">Tous les statuts</option>
                <option value="en_cours">En cours</option>
                <option value="termine">Terminé</option>
                <option value="evalue">Évalué</option>
              </select>
            </div>
          </div>

          {isLoading && !stages ? (
            <AlertBanner variant="info" message="Chargement des stages…" />
          ) : stages && stages.results.length === 0 ? (
            <AlertBanner variant="info" message="Aucun stage enregistré pour le moment." />
          ) : stages ? (
            <>
              <div
                className="table-wrapper"
                tabIndex={0}
                role="region"
                aria-labelledby="titre-dossiers"
              >
                <table className="admin-table">
                  <caption className="sr-only">
                    Liste des stages et affectation des encadrants
                  </caption>
                  <thead>
                    <tr>
                      <th scope="col">Stage</th>
                      <th scope="col">Étudiant</th>
                      <th scope="col">Entreprise / Offre</th>
                      <th scope="col">Encadrant actuel</th>
                      <th scope="col">Affecter / Réaffecter (F42)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {stages.results.map((stage) => {
                      const selectedId =
                        selectedSupByStage[stage.id] ?? stage.encadrant_academique?.id ?? 0
                      const selectedSup = supervisors.find((sup) => sup.id === selectedId) ?? null
                      return (
                        <tr key={stage.id}>
                          <th scope="row">
                            #{stage.id} · {STAGE_LABELS[stage.statut] ?? stage.statut}
                          </th>
                          <td data-label="Étudiant">
                            <div className="admin-cell-primaire">
                              {fullPersonName(stage.student)}
                            </div>
                            <div className="admin-cell-secondaire">{stage.student.email}</div>
                          </td>
                          <td data-label="Entreprise / Offre">
                            <div className="admin-cell-primaire">{stage.company_name}</div>
                            <div className="admin-cell-secondaire">{stage.offer_title}</div>
                          </td>
                          <td data-label="Encadrant actuel">
                            {fullPersonName(stage.encadrant_academique)}
                          </td>
                          <td data-label="Affecter / Réaffecter (F42)">
                            <div className="admin-pagination-boutons">
                              <select
                                aria-label={`Encadrant pour le stage #${stage.id}`}
                                className="champ-input"
                                value={selectedId || ''}
                                onChange={(e) => {
                                  const val = Number(e.target.value)
                                  setSelectedSupByStage((prev) => ({ ...prev, [stage.id]: val }))
                                }}
                              >
                                <option value="">Choisir un encadrant actif…</option>
                                {supervisors.map((sup) => (
                                  <option key={sup.id} value={sup.id}>
                                    {fullPersonName(sup)} ({sup.email})
                                  </option>
                                ))}
                              </select>
                              <button
                                type="button"
                                className="bouton-valider-entreprise"
                                disabled={!selectedSup || isActing}
                                onClick={() => {
                                  if (!selectedSup) return
                                  setDialogAction({
                                    kind: 'assign',
                                    stage,
                                    supervisor: selectedSup,
                                  })
                                }}
                              >
                                {stage.encadrant_academique ? 'Réaffecter' : 'Affecter'}
                              </button>
                            </div>
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
              <PaginationBar
                page={stagePage}
                total={stages.count}
                hasPrev={Boolean(stages.previous)}
                hasNext={Boolean(stages.next)}
                disabled={isLoading}
                label="stage(s)"
                onPrev={() => setStagePage((p) => Math.max(1, p - 1))}
                onNext={() => setStagePage((p) => p + 1)}
              />
            </>
          ) : null}
        </>
      ) : (
        <>
          <div className="admin-filtres">
            <div className="champ">
              <label className="champ-label" htmlFor="filtre-statut-cand">
                Statut de candidature
              </label>
              <select
                id="filtre-statut-cand"
                className="champ-input"
                value={appStatus}
                onChange={(e) => {
                  setAppStatus(e.target.value)
                  setAppPage(1)
                }}
              >
                <option value="">Tous les statuts</option>
                <option value="soumise">Soumise</option>
                <option value="acceptee">Acceptée</option>
                <option value="refusee">Refusée</option>
                <option value="retiree">Retirée</option>
              </select>
            </div>
          </div>

          {isLoading && !applications ? (
            <AlertBanner variant="info" message="Chargement des candidatures…" />
          ) : applications && applications.results.length === 0 ? (
            <AlertBanner variant="info" message="Aucune candidature enregistrée." />
          ) : applications ? (
            <>
              <div
                className="table-wrapper"
                tabIndex={0}
                role="region"
                aria-labelledby="titre-dossiers"
              >
                <table className="admin-table">
                  <caption className="sr-only">
                    Consultation administrative des candidatures en lecture seule
                  </caption>
                  <thead>
                    <tr>
                      <th scope="col">Candidature</th>
                      <th scope="col">Étudiant</th>
                      <th scope="col">Entreprise / Offre</th>
                      <th scope="col">Statut</th>
                      <th scope="col">CV (API contrôlée)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {applications.results.map((app) => (
                      <tr key={app.id}>
                        <th scope="row">#{app.id}</th>
                        <td data-label="Étudiant">
                          <div className="admin-cell-primaire">{fullPersonName(app.student)}</div>
                          <div className="admin-cell-secondaire">{app.student.email}</div>
                        </td>
                        <td data-label="Entreprise / Offre">
                          <div className="admin-cell-primaire">{app.company_name}</div>
                          <div className="admin-cell-secondaire">{app.offer_title}</div>
                        </td>
                        <td data-label="Statut">{APPLICATION_LABELS[app.statut] ?? app.statut}</td>
                        <td data-label="CV (API contrôlée)">
                          <a
                            className="lien-texte"
                            href={service.cvDownloadUrl(app.id)}
                            target="_blank"
                            rel="noopener noreferrer"
                          >
                            Télécharger {app.cv_nom_original}
                          </a>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <PaginationBar
                page={appPage}
                total={applications.count}
                hasPrev={Boolean(applications.previous)}
                hasNext={Boolean(applications.next)}
                disabled={isLoading}
                label="candidature(s)"
                onPrev={() => setAppPage((p) => Math.max(1, p - 1))}
                onNext={() => setAppPage((p) => p + 1)}
              />
            </>
          ) : null}
        </>
      )}

      <dialog
        ref={dialogRef}
        className="admin-dialog"
        aria-labelledby="titre-modale-dossiers"
        onClose={() => {
          const dialog = dialogRef.current
          if (dialog) dialog.returnValue = ''
          if (!isActing) {
            setDialogAction(null)
            setRejectReason('')
          }
        }}
      >
        {dialogAction ? (
          <div className="admin-dialog-corps">
            <h1 id="titre-modale-dossiers" className="admin-dialog-titre">
              {dialogAction.kind === 'validate'
                ? `Valider la convention #${dialogAction.convention.id} ?`
                : dialogAction.kind === 'reject'
                  ? `Rejeter la convention #${dialogAction.convention.id} ?`
                  : `Confirmer l’affectation sur le stage #${dialogAction.stage.id} ?`}
            </h1>
            <p className="admin-section-desc">
              {dialogAction.kind === 'validate'
                ? `Étudiant : ${fullPersonName(dialogAction.convention.student)} · Entreprise : ${dialogAction.convention.company_name}. Cette validation créera le stage au statut « en cours ».`
                : dialogAction.kind === 'reject'
                  ? `Étudiant : ${fullPersonName(dialogAction.convention.student)} · Entreprise : ${dialogAction.convention.company_name}. Une convention rejetée ne démarre pas de stage.`
                  : `Stage #${dialogAction.stage.id} (${fullPersonName(dialogAction.stage.student)}) → Encadrant académique : ${fullPersonName(dialogAction.supervisor)} (${dialogAction.supervisor.email}).`}
            </p>
            {dialogAction.kind === 'reject' ? (
              <div className="champ">
                <label className="champ-label" htmlFor="motif-rejet-convention">
                  Motif du rejet (facultatif, 500 car. max)
                </label>
                <input
                  id="motif-rejet-convention"
                  type="text"
                  maxLength={500}
                  className="champ-input"
                  value={rejectReason}
                  onChange={(e) => setRejectReason(e.target.value)}
                />
              </div>
            ) : null}
            <div className="admin-dialog-actions">
              <button
                type="button"
                className="bouton-secondaire-espace"
                autoFocus
                disabled={isActing}
                onClick={closeDialog}
              >
                Annuler
              </button>
              <button
                type="button"
                className="bouton-valider-entreprise"
                disabled={isActing}
                onClick={() => void confirmDialogAction()}
              >
                {isActing ? 'Traitement…' : 'Confirmer'}
              </button>
            </div>
          </div>
        ) : null}
      </dialog>
    </section>
  )
}
