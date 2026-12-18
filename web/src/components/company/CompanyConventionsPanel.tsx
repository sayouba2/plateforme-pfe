import { useEffect, useRef, useState } from 'react'
import { recruitmentService, type RecruitmentService } from '../../services/recruitmentService.ts'
import { ApiClientError } from '../../types/auth.ts'
import { CONVENTION_STATUS_LABELS, type AdminConvention } from '../../types/internships.ts'
import { AlertBanner } from '../ui/AlertBanner.tsx'

interface CompanyConventionsPanelProps {
  readonly reloadKey: number
  readonly service?: RecruitmentService
}

export function CompanyConventionsPanel({
  reloadKey,
  service = recruitmentService,
}: CompanyConventionsPanelProps) {
  const [conventions, setConventions] = useState<readonly AdminConvention[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [successMessage, setSuccessMessage] = useState<string | null>(null)
  const [targetConvention, setTargetConvention] = useState<AdminConvention | null>(null)
  const [isApproving, setIsApproving] = useState(false)
  const dialogRef = useRef<HTMLDialogElement | null>(null)

  useEffect(() => {
    const controller = new AbortController()
    let active = true
    service.listCompanyConventions(1, controller.signal).then(
      (page) => {
        if (!active || controller.signal.aborted) return
        setConventions(page.results)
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
  }, [reloadKey, service])

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    if (targetConvention && !dialog.open) dialog.showModal()
    else if (!targetConvention && dialog.open) dialog.close()
  }, [targetConvention])

  async function handleConfirmApprove() {
    if (!targetConvention || isApproving) return
    setIsApproving(true)
    setErrorMessage(null)
    setSuccessMessage(null)
    try {
      const updated = await service.approveConvention(targetConvention.id)
      setConventions((prev) => prev.map((c) => (c.id === updated.id ? updated : c)))
      setSuccessMessage(
        `Convention #${updated.id} approuvée et transmise à l’administration de la faculté pour validation finale.`,
      )
      setTargetConvention(null)
    } catch (err) {
      setErrorMessage(
        err instanceof ApiClientError ? err.message : 'L’approbation de la convention a échoué.',
      )
      setTargetConvention(null)
    } finally {
      setIsApproving(false)
    }
  }

  return (
    <section className="admin-carte" aria-labelledby="titre-conventions-entreprise">
      <div>
        <h2 id="titre-conventions-entreprise" className="admin-section-titre">
          Conventions de stage
        </h2>
        <p className="admin-section-desc">
          Approuvez les conventions générées après acceptation d’un candidat afin qu’elles soient
          validées par l’administration de la faculté.
        </p>
      </div>

      {successMessage ? <AlertBanner variant="success" message={successMessage} /> : null}
      {errorMessage ? <AlertBanner variant="error" message={errorMessage} /> : null}

      {isLoading ? (
        <AlertBanner variant="info" message="Chargement des conventions…" />
      ) : conventions.length === 0 ? (
        <AlertBanner
          variant="info"
          message="Aucune convention générée pour le moment. Acceptez une candidature pour générer une convention."
        />
      ) : (
        <div
          className="table-wrapper"
          tabIndex={0}
          role="region"
          aria-labelledby="titre-conventions-entreprise"
        >
          <table className="admin-table">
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
              {conventions.map((conv) => (
                <tr key={conv.id}>
                  <th scope="row">
                    {conv.student.first_name} {conv.student.last_name}
                    <div className="champ-aide">{conv.student.email}</div>
                  </th>
                  <td data-label="Offre">{conv.offer_title}</td>
                  <td data-label="Début">{conv.date_debut}</td>
                  <td data-label="Statut">
                    <span
                      className={`admin-statut ${
                        conv.statut === 'validee'
                          ? 'admin-statut--succes'
                          : conv.statut === 'rejetee'
                            ? 'admin-statut--refus'
                            : 'admin-statut--attente'
                      }`}
                    >
                      {CONVENTION_STATUS_LABELS[conv.statut]}
                    </span>
                  </td>
                  <td data-label="Action">
                    {conv.statut === 'generee' ? (
                      <button
                        type="button"
                        className="bouton-valider-entreprise"
                        onClick={() => setTargetConvention(conv)}
                      >
                        Approuver la convention
                      </button>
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
      )}

      <dialog
        ref={dialogRef}
        className="admin-dialog"
        aria-labelledby="dialog-approve-conv-titre"
        onClose={() => {
          if (dialogRef.current) dialogRef.current.returnValue = ''
          if (!isApproving) setTargetConvention(null)
        }}
      >
        <h2 id="dialog-approve-conv-titre" className="admin-dialog-titre">
          Approuver la convention de stage
        </h2>
        {targetConvention ? (
          <div className="admin-dialog-corps">
            <p>
              Confirmez-vous l’approbation de la convention #{targetConvention.id} pour{' '}
              <strong>
                {targetConvention.student.first_name} {targetConvention.student.last_name}
              </strong>{' '}
              (offre « {targetConvention.offer_title} ») ?
            </p>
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
