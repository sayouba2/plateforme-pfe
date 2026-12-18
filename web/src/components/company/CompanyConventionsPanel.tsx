import { useEffect, useRef, useState } from 'react'
import { recruitmentService, type RecruitmentService } from '../../services/recruitmentService.ts'
import type { PaginatedResponse } from '../../types/admin.ts'
import { ApiClientError } from '../../types/auth.ts'
import { CONVENTION_STATUS_LABELS, type AdminConvention, type ConventionStatus } from '../../types/internships.ts'
import { AlertBanner } from '../ui/AlertBanner.tsx'
import { FilterDisclosure } from '../ui/FilterDisclosure.tsx'
import { Icon } from '../ui/Icon.tsx'
import { IconButton } from '../ui/IconButton.tsx'
import { displayPersonName, personInitials } from './companyIdentity.ts'

const CONVENTION_FILTERS = [
  { status: '', label: 'Toutes', icon: 'file' },
  { status: 'generee', label: 'À approuver', icon: 'clipboard' },
  { status: 'approuvee', label: 'À la faculté', icon: 'building' },
  { status: 'validee', label: 'Validées', icon: 'check' },
  { status: 'rejetee', label: 'Rejetées', icon: 'close' },
] as const

const CONVENTION_BADGES: Readonly<Record<ConventionStatus, string>> = {
  generee: 'admin-statut--attente',
  approuvee: 'company-badge-neutral',
  validee: 'admin-statut--succes',
  rejetee: 'admin-statut--refus',
}

interface CompanyConventionsPanelProps {
  readonly reloadKey: number
  readonly onOpenApplications: () => void
  readonly service?: RecruitmentService
}

export function CompanyConventionsPanel({
  reloadKey,
  onOpenApplications,
  service = recruitmentService,
}: CompanyConventionsPanelProps) {
  const [page, setPage] = useState<PaginatedResponse<AdminConvention> | null>(null)
  const [pageNumber, setPageNumber] = useState(1)
  const [statusFilter, setStatusFilter] = useState<ConventionStatus | ''>('')
  const [reloadTick, setReloadTick] = useState(0)
  const [isLoading, setIsLoading] = useState(true)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const [successMessage, setSuccessMessage] = useState<string | null>(null)
  const [targetConvention, setTargetConvention] = useState<AdminConvention | null>(null)
  const [isApproving, setIsApproving] = useState(false)
  const dialogRef = useRef<HTMLDialogElement | null>(null)

  useEffect(() => {
    const controller = new AbortController()
    let active = true
    service.listCompanyConventions(pageNumber, controller.signal).then(
      (page) => {
        if (!active || controller.signal.aborted) return
        setPage(page)
        setErrorMessage(null)
        setIsLoading(false)
      },
      (err: unknown) => {
        if (!active || controller.signal.aborted) return
        setErrorMessage(
          err instanceof ApiClientError
            ? err.message
            : 'Impossible de charger les conventions de votre entreprise.',
        )
        setIsLoading(false)
      },
    )
    return () => {
      active = false
      controller.abort()
    }
  }, [pageNumber, reloadKey, reloadTick, service])

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    if (targetConvention && !dialog.open) dialog.showModal()
    else if (!targetConvention && dialog.open) dialog.close()
  }, [targetConvention])

  async function handleConfirmApprove() {
    if (!targetConvention || isApproving) return
    setIsApproving(true)
    setActionError(null)
    setSuccessMessage(null)
    try {
      const updated = await service.approveConvention(targetConvention.id)
      setPage((current) => {
        if (!current) return current
        const results = current.results.map((item) => (item.id === updated.id ? updated : item))
        return { ...current, results }
      })
      setSuccessMessage(
        `Convention #${updated.id} approuvée et transmise à l’administration de la faculté pour validation finale.`,
      )
      setTargetConvention(null)
    } catch (err) {
      setActionError(
        err instanceof ApiClientError ? err.message : 'L’approbation de la convention a échoué.',
      )
    } finally {
      setIsApproving(false)
    }
  }

  function changePage(nextPage: number) {
    setPage(null)
    setIsLoading(true)
    setErrorMessage(null)
    setSuccessMessage(null)
    setPageNumber(nextPage)
  }

  const conventions = page?.results ?? []
  const filtered = statusFilter ? conventions.filter((item) => item.statut === statusFilter) : conventions

  return (
    <section className="company-panel" aria-labelledby="titre-conventions-entreprise">
      <div className="company-panel-head">
        <div>
          <h2 id="titre-conventions-entreprise"><Icon name="file" size={20} /> Conventions de stage</h2>
          <p>Approuvez les conventions avant leur validation par la faculté.</p>
        </div>
        {page ? (
          <span className="company-panel-count">
            {page.count} convention{page.count === 1 ? '' : 's'}
          </span>
        ) : null}
      </div>

      {successMessage ? <AlertBanner variant="success" message={successMessage} /> : null}
      {errorMessage ? (
        <div className="company-retry">
          <AlertBanner variant="error" message={errorMessage} />
          <IconButton
            label="Réessayer le chargement des conventions"
            icon="refresh"
            onClick={() => {
              setErrorMessage(null)
              setIsLoading(true)
              setReloadTick((tick) => tick + 1)
            }}
          />
        </div>
      ) : null}

      {isLoading ? (
        <p className="company-empty" role="status">Chargement des conventions…</p>
      ) : null}

      {!isLoading && conventions.length > 0 ? (
        <FilterDisclosure label="Filtrer les conventions" activeCount={statusFilter ? 1 : 0}>
          <div className="company-convention-summary" role="group" aria-label="Filtrer les conventions de cette page">
            {CONVENTION_FILTERS.map(({ status, label, icon }) => (
              <button key={status} type="button" aria-pressed={statusFilter === status} onClick={() => setStatusFilter(status)}>
                <Icon name={icon} size={17} />
                <span>{label}</span>
                <strong>{status ? conventions.filter((item) => item.statut === status).length : conventions.length}</strong>
              </button>
            ))}
          </div>
        </FilterDisclosure>
      ) : null}

      {!isLoading && !errorMessage && conventions.length === 0 ? (
        <div className="company-empty">
          <span className="company-icon-tile"><Icon name="file" size={22} /></span>
          <strong>Aucune convention générée</strong>
          <p>Une convention est créée lorsque vous acceptez une candidature.</p>
          <button type="button" className="bouton-secondaire-espace" onClick={onOpenApplications}>
            Voir les candidatures
          </button>
        </div>
      ) : null}

      {!isLoading && conventions.length > 0 && filtered.length === 0 ? (
        <div className="company-empty">
          <strong>Aucune convention à cette étape sur la page</strong>
          <button type="button" className="bouton-secondaire-espace" onClick={() => setStatusFilter('')}>
            Afficher toutes les étapes
          </button>
        </div>
      ) : null}

      {!isLoading && filtered.length > 0 ? (
        <div
          className="table-wrapper company-table-wrap"
          role="region"
          aria-labelledby="titre-conventions-entreprise"
        >
          <table className="admin-table company-table">
            <thead>
              <tr>
                <th scope="col">Étudiant</th>
                <th scope="col">Offre</th>
                <th scope="col">Début</th>
                <th scope="col">Statut</th>
                <th scope="col">Action</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((conv) => (
                <tr key={conv.id}>
                  <th scope="row">
                    <div className="company-person-line">
                      <span className="company-avatar" aria-hidden="true">{personInitials(conv.student)}</span>
                      <div>
                        {displayPersonName(conv.student)}
                        <span className="company-row-meta">{conv.student.email}</span>
                      </div>
                    </div>
                  </th>
                  <td data-label="Offre">{conv.offer_title}</td>
                  <td data-label="Début"><time dateTime={conv.date_debut}>{conv.date_debut}</time></td>
                  <td data-label="Statut">
                    <span className={`admin-statut ${CONVENTION_BADGES[conv.statut]}`}>
                      {CONVENTION_STATUS_LABELS[conv.statut]}
                    </span>
                  </td>
                  <td data-label="Action">
                    {conv.statut === 'generee' ? (
                      <IconButton
                        icon="check"
                        label={`Approuver la convention de ${displayPersonName(conv.student)}`}
                        onClick={() => {
                          setActionError(null)
                          setTargetConvention(conv)
                        }}
                      />
                    ) : (
                      <span className="champ-aide">
                        {conv.statut === 'approuvee'
                          ? 'En attente de validation faculté'
                          : conv.statut === 'validee'
                            ? 'Stage actif'
                            : conv.motif_rejet || 'Rejetée'}
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}

      {page && (page.previous || page.next) ? (
        <div className="company-pagination">
          <span>Page {pageNumber}</span>
          <div>
            <IconButton
              icon="chevronLeft"
              label="Page précédente"
              disabled={!page.previous || isLoading}
              onClick={() => changePage(pageNumber - 1)}
            />
            <IconButton
              icon="chevronRight"
              label="Page suivante"
              disabled={!page.next || isLoading}
              onClick={() => changePage(pageNumber + 1)}
            />
          </div>
        </div>
      ) : null}

      <dialog
        ref={dialogRef}
        className="admin-dialog company-dialog"
        aria-labelledby="dialog-approve-conv-titre"
        onCancel={(event) => {
          if (isApproving) event.preventDefault()
        }}
        onClose={() => {
          if (dialogRef.current) dialogRef.current.returnValue = ''
          if (!isApproving) setTargetConvention(null)
        }}
      >
        <h2 id="dialog-approve-conv-titre" className="admin-dialog-titre">
          <span className="company-icon-tile"><Icon name="file" size={20} /></span>
          Approuver la convention de stage
        </h2>
        {targetConvention ? (
          <div className="admin-dialog-corps">
            {actionError ? <AlertBanner variant="error" message={actionError} /> : null}
            <div className="company-dialog-record">
              <span className="company-avatar" aria-hidden="true">{personInitials(targetConvention.student)}</span>
              <div>
                <strong>{displayPersonName(targetConvention.student)}</strong>
                <span className="company-row-meta">{targetConvention.offer_title}</span>
              </div>
            </div>
            <p>L’approbation transmet la convention n°{targetConvention.id} à la faculté pour validation.</p>
          </div>
        ) : null}
        <div className="admin-dialog-actions">
          <button
            type="button"
            className="bouton-secondaire-espace"
            disabled={isApproving}
            autoFocus
            onClick={() => setTargetConvention(null)}
          >
            Annuler
          </button>
          <button
            type="button"
            className="bouton-valider-entreprise"
            disabled={isApproving}
            onClick={() => void handleConfirmApprove()}
          >
            {isApproving ? 'Approbation…' : 'Confirmer l’approbation'}
          </button>
        </div>
      </dialog>
    </section>
  )
}
