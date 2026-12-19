import { useEffect, useRef, useState, type FormEvent } from 'react'
import {
  assistantService,
  type AssistantService,
} from '../../services/assistantService.ts'
import type { PaginatedResponse } from '../../types/admin.ts'
import type { RagDocument } from '../../types/assistant.ts'
import { ApiClientError } from '../../types/auth.ts'
import { AlertBanner } from '../ui/AlertBanner.tsx'
import { Icon } from '../ui/Icon.tsx'
import { IconButton } from '../ui/IconButton.tsx'
import { WorkspaceDialogHeading, WorkspaceEmpty, WorkspaceHeading, WorkspaceIdentity, WorkspaceResults } from './WorkspaceBlocks.tsx'

interface AdminAssistantPanelProps {
  readonly reloadTick: number
  readonly onSessionExpired: () => void
  readonly onForbidden: () => void
  readonly onMfaRequired: () => void
  readonly onSuccess: (message: string) => void
  readonly onError: (message: string) => void
  readonly service?: AssistantService
}

const ALL_ROLES: ReadonlyArray<{ readonly value: string; readonly label: string }> = [
  { value: 'etudiant', label: 'Étudiant' },
  { value: 'responsable_entreprise', label: 'Responsable entreprise' },
  { value: 'tuteur_entreprise', label: 'Tuteur entreprise' },
  { value: 'encadrant_academique', label: 'Encadrant académique' },
  { value: 'administrateur', label: 'Administrateur' },
]

const STATUS_LABELS: Readonly<Record<string, string>> = {
  en_attente: 'En attente',
  indexe: 'Indexé',
  echec: 'Échec',
  retire: 'Retiré',
}

export function AdminAssistantPanel({
  reloadTick,
  onSessionExpired,
  onForbidden,
  onMfaRequired,
  onSuccess,
  onError,
  service = assistantService,
}: AdminAssistantPanelProps) {
  const [page, setPage] = useState(1)
  const [localReload, setLocalReload] = useState(0)
  const [docs, setDocs] = useState<PaginatedResponse<RagDocument> | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [panelError, setPanelError] = useState<string | null>(null)
  const [isEditorOpen, setEditorOpen] = useState(false)

  const [titre, setTitre] = useState('')
  const [contenu, setContenu] = useState('')
  const [format, setFormat] = useState<'text' | 'markdown'>('text')
  const [selectedRoles, setSelectedRoles] = useState<string[]>([
    'etudiant',
    'encadrant_academique',
    'administrateur',
  ])
  const [attestation, setAttestation] = useState(false)
  const [isSubmitting, setIsSubmitting] = useState(false)

  const [withdrawTarget, setWithdrawTarget] = useState<RagDocument | null>(null)
  const [isWithdrawing, setIsWithdrawing] = useState(false)
  const dialogRef = useRef<HTMLDialogElement | null>(null)

  useEffect(() => {
    const controller = new AbortController()
    async function loadDocs() {
      setIsLoading(true)
      setPanelError(null)
      try {
        const res = await service.listDocuments(page, controller.signal)
        if (!controller.signal.aborted) setDocs(res)
      } catch (err) {
        if (controller.signal.aborted) return
        if (err instanceof ApiClientError) {
          if (err.status === 401) {
            onSessionExpired()
            return
          }
          if (err.status === 403) {
            if (err.code === 'MFA_REQUIRED') {
              onMfaRequired()
              return
            }
            onForbidden()
            return
          }
          setPanelError(err.message)
        } else {
          setPanelError('Impossible de charger la base documentaire RAG.')
        }
      } finally {
        if (!controller.signal.aborted) setIsLoading(false)
      }
    }
    void loadDocs()
    return () => controller.abort()
  }, [page, localReload, reloadTick, service, onSessionExpired, onForbidden, onMfaRequired])

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    if (withdrawTarget && !dialog.open) {
      dialog.showModal()
    } else if (!withdrawTarget && dialog.open) {
      dialog.close()
    }
  }, [withdrawTarget])

  function toggleRole(role: string) {
    setSelectedRoles((prev) =>
      prev.includes(role) ? prev.filter((item) => item !== role) : [...prev, role],
    )
  }

  async function handleAddDocument(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (isSubmitting) return
    if (titre.trim().length < 3 || contenu.trim().length < 10) {
      onError('Saisissez un titre (3 car. min) et un contenu réglementaire (10 car. min).')
      return
    }
    if (!attestation) {
      onError('Vous devez attester que la source ne contient aucune donnée personnelle.')
      return
    }
    setIsSubmitting(true)
    try {
      const created = await service.addDocument({
        titre,
        contenu,
        source_format: format,
        roles_autorises: selectedRoles,
        attestation_sans_donnees_personnelles: attestation,
      })
      setTitre('')
      setContenu('')
      setAttestation(false)
      onSuccess(
        `Document « ${created.titre} » indexé (${created.nombre_fragments} fragment(s)).`,
      )
      setLocalReload((prev) => prev + 1)
    } catch (err) {
      if (err instanceof ApiClientError) {
        if (err.status === 401) {
          onSessionExpired()
          return
        }
        if (err.status === 403 && err.code === 'MFA_REQUIRED') {
          onMfaRequired()
          return
        }
        onError(err.message)
      } else {
        onError('L’ingestion du document réglementaire a échoué.')
      }
    } finally {
      setIsSubmitting(false)
    }
  }

  async function confirmWithdraw() {
    if (!withdrawTarget || isWithdrawing) return
    setIsWithdrawing(true)
    try {
      const res = await service.withdrawDocument(withdrawTarget.id)
      onSuccess(`Document « ${res.titre} » retiré ; fragments désactivés et cache invalidé.`)
      setWithdrawTarget(null)
      setLocalReload((prev) => prev + 1)
    } catch (err) {
      onError(err instanceof ApiClientError ? err.message : 'Le retrait du document a échoué.')
      setWithdrawTarget(null)
    } finally {
      setIsWithdrawing(false)
    }
  }

  return (
    <div id="panneau-assistant" className="workspace-assistant-panel">
      <section className="admin-carte" aria-labelledby="titre-base-rag">
        <WorkspaceHeading
          id="titre-base-rag"
          icon="file"
          title="Base documentaire réglementaire"
          description="Les rôles autorisés déterminent quels documents l’assistant peut consulter."
          actions={(
            <IconButton
              icon={isEditorOpen ? 'close' : 'plus'}
              label={isEditorOpen ? 'Fermer le formulaire' : 'Ajouter un document'}
              aria-expanded={isEditorOpen}
              aria-controls="editeur-document-reglementaire"
              onClick={() => setEditorOpen((open) => !open)}
            />
          )}
        />

        <div id="editeur-document-reglementaire" className="workspace-document-editor" hidden={!isEditorOpen}>
          <div className="workspace-document-heading">
            <span className="workspace-icon"><Icon name="plus" size={18} /></span>
            <span><strong>Ajouter un document</strong><small>Texte ou Markdown · 512 Ko maximum</small></span>
          </div>
          <form className="workspace-document-form" onSubmit={(e) => void handleAddDocument(e)} noValidate>
            <div className="champ">
              <label className="champ-label" htmlFor="rag-doc-titre">
                Titre du document
              </label>
              <input
                id="rag-doc-titre"
                type="text"
                maxLength={200}
                className="champ-input"
                value={titre}
                disabled={isSubmitting}
                onChange={(e) => setTitre(e.target.value)}
              />
            </div>
            <div className="champ">
              <label className="champ-label" htmlFor="rag-doc-format">
                Format
              </label>
              <select
                id="rag-doc-format"
                className="champ-input"
                value={format}
                disabled={isSubmitting}
                onChange={(e) => setFormat(e.target.value === 'markdown' ? 'markdown' : 'text')}
              >
                <option value="text">Texte brut (.txt)</option>
                <option value="markdown">Markdown (.md)</option>
              </select>
            </div>
            <div className="champ workspace-document-content">
              <label className="champ-label" htmlFor="rag-doc-contenu">
                Contenu réglementaire
              </label>
              <textarea
                id="rag-doc-contenu"
                rows={4}
                className="champ-input"
                value={contenu}
                disabled={isSubmitting}
                onChange={(e) => setContenu(e.target.value)}
              />
            </div>
            <fieldset className="workspace-document-roles">
              <legend className="champ-label">Rôles autorisés à interroger ce document</legend>
              {ALL_ROLES.map((role) => (
                <label key={role.value} className="workspace-role-option">
                  <input
                    type="checkbox"
                    checked={selectedRoles.includes(role.value)}
                    onChange={() => toggleRole(role.value)}
                  />{' '}
                  {role.label}
                </label>
              ))}
            </fieldset>
            <label className="workspace-document-attestation">
              <input
                type="checkbox"
                checked={attestation}
                onChange={(e) => setAttestation(e.target.checked)}
              />{' '}
              <span>J’atteste que ce document est officiel et ne contient aucune donnée personnelle, aucun CV ni rapport étudiant (loi 09-08).</span>
            </label>
            <div className="workspace-form-actions">
              <button type="submit" className="bouton-valider-entreprise workspace-action" disabled={isSubmitting}>
                <Icon name="upload" size={16} />
                {isSubmitting ? 'Indexation…' : 'Ajouter et indexer'}
              </button>
            </div>
          </form>
        </div>

        {panelError ? <AlertBanner variant="error" message={panelError} /> : null}

        {isLoading && !docs ? (
          <AlertBanner variant="info" message="Chargement de la base documentaire…" />
        ) : docs && docs.results.length === 0 ? (
          <WorkspaceEmpty icon="file" title="Aucun document réglementaire" detail="Utilisez Ajouter un document pour indexer une ressource officielle." />
        ) : docs ? (
          <>
            <WorkspaceResults count={docs.count} label="documents réglementaires">
              <span>{docs.results.filter((document) => document.statut === 'indexe').length} indexés sur cette page</span>
            </WorkspaceResults>
            <div
              className="table-wrapper"
              role="region"
              aria-labelledby="titre-base-rag"
            >
              <table className="admin-table">
                <caption className="sr-only">Documents réglementaires de l’assistant RAG</caption>
                <thead>
                  <tr>
                    <th scope="col">Document</th>
                    <th scope="col">Statut</th>
                    <th scope="col">Fragments</th>
                    <th scope="col">Rôles autorisés</th>
                    <th scope="col">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {docs.results.map((doc) => (
                    <tr key={doc.id}>
                      <th scope="row" data-label="Document">
                        <WorkspaceIdentity icon="file" name={doc.titre} detail={`#${doc.id} · ${doc.source_format === 'markdown' ? 'Markdown' : 'Texte brut'}`} />
                      </th>
                      <td data-label="Statut">
                        <span className="admin-statut" data-status={doc.statut}>
                          {STATUS_LABELS[doc.statut] ?? doc.statut}
                        </span>
                      </td>
                      <td data-label="Fragments">{doc.nombre_fragments}</td>
                      <td data-label="Rôles autorisés">
                        {doc.roles_autorises.length > 0 ? (
                          <div className="workspace-chip-list">
                            {doc.roles_autorises.map((role) => (
                              <span key={role} className="workspace-chip">
                                {ALL_ROLES.find((option) => option.value === role)?.label ?? role}
                              </span>
                            ))}
                          </div>
                        ) : <span className="admin-cell-secondaire">Aucun (refus par défaut)</span>}
                      </td>
                      <td data-label="Action">
                        {doc.statut !== 'retire' ? (
                          <IconButton
                            icon="archive"
                            label={`Retirer ${doc.titre}`}
                            variant="danger"
                            disabled={isWithdrawing}
                            onClick={() => setWithdrawTarget(doc)}
                          />
                        ) : (
                          <span className="admin-cell-secondaire">Retiré</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="admin-pagination">
              <span className="admin-pagination-info">
                Page {page} · {docs.count} document(s)
              </span>
              <div className="admin-pagination-boutons">
                <IconButton
                  icon="chevronLeft"
                  label="Page précédente"
                  disabled={!docs.previous || isLoading}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                />
                <IconButton
                  icon="chevronRight"
                  label="Page suivante"
                  disabled={!docs.next || isLoading}
                  onClick={() => setPage((p) => p + 1)}
                />
              </div>
            </div>
          </>
        ) : null}
      </section>

      <dialog
        ref={dialogRef}
        className="admin-dialog"
        aria-labelledby="titre-retrait-rag"
        onClose={() => {
          const dialog = dialogRef.current
          if (dialog) dialog.returnValue = ''
          if (!isWithdrawing) setWithdrawTarget(null)
        }}
      >
        {withdrawTarget ? (
          <div className="admin-dialog-corps">
            <WorkspaceDialogHeading id="titre-retrait-rag" icon="alert" danger>
              Retirer « {withdrawTarget.titre} » ?
            </WorkspaceDialogHeading>
            <p className="admin-section-desc">
              Tous les fragments associés seront désactivés et les caches RAG immédiatement purgés.
            </p>
            <div className="admin-dialog-actions">
              <button
                type="button"
                className="bouton-secondaire-espace"
                autoFocus
                disabled={isWithdrawing}
                onClick={() => setWithdrawTarget(null)}
              >
                Annuler
              </button>
              <button
                type="button"
                className="bouton-fermer-offre"
                disabled={isWithdrawing}
                onClick={() => void confirmWithdraw()}
              >
                {isWithdrawing ? 'Retrait…' : 'Confirmer le retrait'}
              </button>
            </div>
          </div>
        ) : null}
      </dialog>
    </div>
  )
}
