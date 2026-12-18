import { useEffect, useRef, useState, type FormEvent } from 'react'
import { AlertBanner } from '../ui/AlertBanner.tsx'
import { adminService, type AdminService } from '../../services/adminService.ts'
import type {
  AdminUserAccount,
  AdminUserFilters,
  PaginatedResponse,
} from '../../types/admin.ts'
import { ApiClientError } from '../../types/auth.ts'

interface AdminUsersPanelProps {
  readonly currentAdminId: number
  readonly reloadTick: number
  readonly onSessionExpired: () => void
  readonly onForbidden: () => void
  readonly onMfaRequired: () => void
  readonly onSuccess: (message: string) => void
  readonly onError: (message: string) => void
  readonly service?: AdminService
}

type UserActionKind = 'deactivate' | 'reset'

interface UserActionTarget {
  readonly kind: UserActionKind
  readonly account: AdminUserAccount
}

const ROLE_LABELS: Readonly<Record<string, string>> = {
  etudiant: 'Étudiant',
  responsable_entreprise: 'Responsable entreprise',
  tuteur_entreprise: 'Tuteur entreprise',
  encadrant_academique: 'Encadrant académique',
  administrateur: 'Administrateur',
}

export function AdminUsersPanel({
  currentAdminId,
  reloadTick,
  onSessionExpired,
  onForbidden,
  onMfaRequired,
  onSuccess,
  onError,
  service = adminService,
}: AdminUsersPanelProps) {
  const [roleFilter, setRoleFilter] = useState('')
  const [activeFilter, setActiveFilter] = useState<'' | 'true' | 'false'>('')
  const [searchQuery, setSearchQuery] = useState('')
  const [appliedFilters, setAppliedFilters] = useState<AdminUserFilters>({ page: 1 })
  const [localReload, setLocalReload] = useState(0)

  const [data, setData] = useState<PaginatedResponse<AdminUserAccount> | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [panelError, setPanelError] = useState<string | null>(null)

  const [targetAction, setTargetAction] = useState<UserActionTarget | null>(null)
  const [isActing, setIsActing] = useState(false)
  const dialogRef = useRef<HTMLDialogElement | null>(null)

  useEffect(() => {
    const controller = new AbortController()
    async function loadUsers() {
      setIsLoading(true)
      setPanelError(null)
      try {
        const res = await service.listUsers(appliedFilters, controller.signal)
        if (controller.signal.aborted) return
        setData(res)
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
          setPanelError('Impossible de charger la liste des utilisateurs.')
        }
      } finally {
        if (!controller.signal.aborted) setIsLoading(false)
      }
    }
    void loadUsers()
    return () => controller.abort()
  }, [
    appliedFilters,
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
    if (targetAction && !dialog.open) {
      dialog.showModal()
    } else if (!targetAction && dialog.open) {
      dialog.close()
    }
  }, [targetAction])

  function handleFilterSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setAppliedFilters({
      page: 1,
      ...(roleFilter ? { role: roleFilter } : {}),
      ...(activeFilter ? { is_active: activeFilter } : {}),
      ...(searchQuery.trim() ? { q: searchQuery.trim() } : {}),
    })
  }

  function handleResetFilters() {
    setRoleFilter('')
    setActiveFilter('')
    setSearchQuery('')
    setAppliedFilters({ page: 1 })
  }

  async function handleConfirmAction() {
    if (!targetAction || isActing) return
    setIsActing(true)
    const { kind, account } = targetAction
    try {
      if (kind === 'deactivate') {
        await service.deactivateUser(account.id)
        onSuccess(
          `Le compte ${account.email} (#${account.id}) a été désactivé et ses sessions révoquées.`,
        )
        setLocalReload((prev) => prev + 1)
      } else {
        const result = await service.initiateUserPasswordReset(account.id)
        onSuccess(`${result.detail} (${account.email})`)
      }
      setTargetAction(null)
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
      setTargetAction(null)
    } finally {
      setIsActing(false)
    }
  }

  const currentPage = appliedFilters.page ?? 1

  return (
    <section
      id="panneau-utilisateurs"
      role="tabpanel"
      aria-labelledby="onglet-utilisateurs"
      className="admin-carte"
    >
      <div className="admin-section-entete">
        <div>
          <h2 id="titre-utilisateurs" className="admin-section-titre">
            Gestion des utilisateurs
          </h2>
          <p className="admin-section-desc">
            Désactivez un compte en conservant l’historique ou déclenchez l’envoi d’un lien de
            réinitialisation vers son adresse enregistrée.
          </p>
        </div>
      </div>

      <form className="admin-filtres" onSubmit={handleFilterSubmit} noValidate>
        <div className="champ">
          <label className="champ-label" htmlFor="filtre-user-q">
            Recherche (nom ou e-mail)
          </label>
          <input
            id="filtre-user-q"
            type="search"
            className="champ-input"
            placeholder="Ex. salma@uca.ac.ma"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            maxLength={100}
          />
        </div>

        <div className="champ">
          <label className="champ-label" htmlFor="filtre-user-role">
            Rôle
          </label>
          <select
            id="filtre-user-role"
            className="champ-input"
            value={roleFilter}
            onChange={(e) => setRoleFilter(e.target.value)}
          >
            <option value="">Tous les rôles</option>
            {Object.entries(ROLE_LABELS).map(([val, label]) => (
              <option key={val} value={val}>
                {label}
              </option>
            ))}
          </select>
        </div>

        <div className="champ">
          <label className="champ-label" htmlFor="filtre-user-etat">
            État
          </label>
          <select
            id="filtre-user-etat"
            className="champ-input"
            value={activeFilter}
            onChange={(e) => setActiveFilter(e.target.value as '' | 'true' | 'false')}
          >
            <option value="">Tous les états</option>
            <option value="true">Actif</option>
            <option value="false">Inactif</option>
          </select>
        </div>

        <div className="admin-filtres-actions">
          <button type="submit" className="bouton-valider-entreprise" disabled={isLoading}>
            Filtrer
          </button>
          <button
            type="button"
            className="bouton-secondaire-espace"
            onClick={handleResetFilters}
            disabled={isLoading}
          >
            Réinitialiser
          </button>
        </div>
      </form>

      {panelError ? <AlertBanner variant="error" message={panelError} /> : null}

      {isLoading && !data ? (
        <AlertBanner variant="info" message="Chargement des comptes utilisateurs…" />
      ) : data && data.results.length === 0 ? (
        <AlertBanner variant="info" message="Aucun utilisateur ne correspond à ces critères." />
      ) : data ? (
        <>
          <div className="table-wrapper" tabIndex={0} role="region" aria-labelledby="titre-utilisateurs">
            <table className="admin-table">
              <caption className="sr-only">Liste paginée des comptes utilisateurs métier</caption>
              <thead>
                <tr>
                  <th scope="col">Utilisateur</th>
                  <th scope="col">Rôle</th>
                  <th scope="col">Statut</th>
                  <th scope="col">MFA</th>
                  <th scope="col">Actions</th>
                </tr>
              </thead>
              <tbody>
                {data.results.map((account) => {
                  const isSelf = account.id === currentAdminId
                  const fullName = `${account.first_name} ${account.last_name}`.trim() || '—'
                  return (
                    <tr key={account.id}>
                      <th scope="row" data-label="Utilisateur">
                        <div className="admin-cell-primaire">
                          {fullName} (#{account.id})
                        </div>
                        <div className="admin-cell-secondaire">{account.email}</div>
                      </th>
                      <td data-label="Rôle">{ROLE_LABELS[account.role] ?? account.role}</td>
                      <td data-label="Statut">
                        <span
                          className={`admin-statut ${
                            account.is_active ? 'admin-statut--succes' : 'admin-statut--refus'
                          }`}
                        >
                          {account.is_active ? 'Actif' : 'Inactif'}
                        </span>
                      </td>
                      <td data-label="MFA">{account.mfa_actif ? 'Actif' : '—'}</td>
                      <td data-label="Actions">
                        <div className="admin-entete-actions">
                          <button
                            type="button"
                            className="bouton-secondaire-espace"
                            disabled={!account.is_active || isActing}
                            onClick={() => setTargetAction({ kind: 'reset', account })}
                          >
                            Réinitialiser MDP
                          </button>
                          <button
                            type="button"
                            className="bouton-fermer-offre"
                            disabled={!account.is_active || isSelf || isActing}
                            onClick={() => setTargetAction({ kind: 'deactivate', account })}
                          >
                            {isSelf ? 'Votre compte' : 'Désactiver'}
                          </button>
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>

          <div className="admin-pagination">
            <span className="admin-pagination-info">
              Page {currentPage} · {data.count} compte(s)
            </span>
            <div className="admin-pagination-boutons">
              <button
                type="button"
                className="bouton-secondaire-espace"
                disabled={!data.previous || isLoading}
                onClick={() =>
                  setAppliedFilters((prev) => ({ ...prev, page: Math.max(1, (prev.page ?? 1) - 1) }))
                }
              >
                Précédent
              </button>
              <button
                type="button"
                className="bouton-secondaire-espace"
                disabled={!data.next || isLoading}
                onClick={() =>
                  setAppliedFilters((prev) => ({ ...prev, page: (prev.page ?? 1) + 1 }))
                }
              >
                Suivant
              </button>
            </div>
          </div>
        </>
      ) : null}

      <dialog
        ref={dialogRef}
        className="admin-dialog"
        aria-labelledby="dialog-user-action-titre"
        onClose={() => {
          if (!isActing) setTargetAction(null)
        }}
      >
        <h2 id="dialog-user-action-titre" className="admin-dialog-titre">
          {targetAction?.kind === 'deactivate'
            ? 'Confirmer la désactivation du compte'
            : 'Confirmer l’envoi d’un lien de réinitialisation'}
        </h2>
        {targetAction ? (
          <div className="admin-dialog-corps">
            <dl className="profil-grille admin-dialog-resume">
              <div className="profil-item">
                <dt>Compte ciblé</dt>
                <dd>
                  {`${targetAction.account.first_name} ${targetAction.account.last_name}`.trim()} (#
                  {targetAction.account.id})
                </dd>
              </div>
              <div className="profil-item">
                <dt>Adresse enregistrée</dt>
                <dd>{targetAction.account.email}</dd>
              </div>
              <div className="profil-item">
                <dt>Rôle</dt>
                <dd>{ROLE_LABELS[targetAction.account.role] ?? targetAction.account.role}</dd>
              </div>
            </dl>
            <p className="admin-dialog-note">
              {targetAction.kind === 'deactivate'
                ? 'Toutes les sessions web et mobiles de cet utilisateur seront révoquées immédiatement. L’historique des dossiers est conservé.'
                : 'Le lien temporaire (30 min, usage unique) sera envoyé uniquement à l’adresse enregistrée ci-dessus. Il ne sera ni affiché ni journalisé.'}
            </p>
          </div>
        ) : null}
        <div className="admin-dialog-actions">
          <button
            type="button"
            className="bouton-secondaire-espace"
            onClick={() => setTargetAction(null)}
            disabled={isActing}
            autoFocus
          >
            Annuler
          </button>
          <button
            type="button"
            className={
              targetAction?.kind === 'deactivate'
                ? 'bouton-fermer-offre'
                : 'bouton-valider-entreprise'
            }
            onClick={() => void handleConfirmAction()}
            disabled={isActing || !targetAction}
          >
            {isActing
              ? 'Traitement…'
              : targetAction?.kind === 'deactivate'
                ? 'Confirmer la désactivation'
                : 'Envoyer le lien de réinitialisation'}
          </button>
        </div>
      </dialog>
    </section>
  )
}
