import { useEffect, useRef, useState, type FormEvent } from 'react'
import { AlertBanner } from '../ui/AlertBanner.tsx'
import { FilterDisclosure } from '../ui/FilterDisclosure.tsx'
import { Icon } from '../ui/Icon.tsx'
import { IconButton } from '../ui/IconButton.tsx'
import { AdminCreateAccountDialog, type ProvisionableRole } from './AdminCreateAccountDialog.tsx'
import { WorkspaceDialogHeading, WorkspaceEmpty, WorkspaceHeading, WorkspaceIdentity, WorkspaceResults } from './WorkspaceBlocks.tsx'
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

type UserActionKind = 'deactivate' | 'reactivate' | 'reset'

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

const CREATED_ROLE_TITLES: Readonly<Record<ProvisionableRole, string>> = {
  encadrant_academique: 'Encadrant académique',
  etudiant: 'Étudiant',
  responsable_entreprise: 'Compte entreprise (validé)',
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
  const [isCreateOpen, setIsCreateOpen] = useState(false)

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

  function handleAccountCreated(created: AdminUserAccount, role: ProvisionableRole) {
    setIsCreateOpen(false)
    const label = CREATED_ROLE_TITLES[role]
    onSuccess(
      `${label} ${created.first_name} ${created.last_name} (${created.email}) créé. Un lien d’activation sécurisé (24 h) a été envoyé par e-mail.`,
    )
    setLocalReload((prev) => prev + 1)
  }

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
      } else if (kind === 'reactivate') {
        await service.reactivateUser(account.id)
        onSuccess(`Le compte ${account.email} (#${account.id}) a été réactivé.`)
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
  const activeFilterCount =
    Number(Boolean(appliedFilters.q)) +
    Number(Boolean(appliedFilters.role)) +
    Number(Boolean(appliedFilters.is_active))

  return (
    <section
      id="panneau-utilisateurs"
      aria-labelledby="titre-utilisateurs"
      className="admin-carte"
    >
      <WorkspaceHeading
        id="titre-utilisateurs"
        icon="users"
        title="Gestion des utilisateurs"
        description="Consultez les accès, créez un compte, désactivez ou réactivez un utilisateur et envoyez un lien de réinitialisation."
        actions={
          <IconButton
            icon="userPlus"
            label="Créer un compte utilisateur"
            onClick={() => setIsCreateOpen(true)}
          />
        }
      />

      <FilterDisclosure label="Filtrer les utilisateurs" activeCount={activeFilterCount}>
        <form className="admin-filtres workspace-user-filters" onSubmit={handleFilterSubmit} noValidate>
          <div className="champ workspace-search-field">
            <label className="champ-label" htmlFor="filtre-user-q">
              Recherche (nom ou e-mail)
            </label>
            <div className="workspace-search-input">
              <Icon name="search" size={17} />
              <input
                id="filtre-user-q"
                type="search"
                className="champ-input"
                placeholder="Nom ou adresse e-mail"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                maxLength={100}
              />
            </div>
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
            <IconButton
              icon="refresh"
              label="Réinitialiser les filtres"
              onClick={handleResetFilters}
              disabled={isLoading}
            />
          </div>
        </form>
      </FilterDisclosure>

      {panelError ? <AlertBanner variant="error" message={panelError} /> : null}

      {isLoading && !data ? (
        <AlertBanner variant="info" message="Chargement des comptes utilisateurs…" />
      ) : data && data.results.length === 0 ? (
        <WorkspaceEmpty
          icon="search"
          title="Aucun utilisateur trouvé"
          detail="Modifiez les critères de recherche pour afficher d’autres comptes."
          action={<button type="button" className="bouton-secondaire-espace" onClick={handleResetFilters}>Réinitialiser les filtres</button>}
        />
      ) : data ? (
        <>
          <WorkspaceResults count={data.count} label="comptes trouvés">
            <span>{data.results.filter((account) => account.mfa_actif).length} avec MFA sur cette page</span>
          </WorkspaceResults>
          <div className="table-wrapper" role="region" aria-labelledby="titre-utilisateurs">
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
                        <WorkspaceIdentity name={fullName} detail={<>{account.email} · #{account.id}</>} />
                      </th>
                      <td data-label="Rôle"><span className="workspace-chip">{ROLE_LABELS[account.role] ?? account.role}</span></td>
                      <td data-label="Statut">
                        <span
                          className={`admin-statut ${
                            account.is_active ? 'admin-statut--succes' : 'admin-statut--refus'
                          }`}
                        >
                          {account.is_active ? 'Actif' : 'Inactif'}
                        </span>
                      </td>
                      <td data-label="MFA">
                        <span className="workspace-table-label">
                          <Icon name={account.mfa_actif ? 'shield' : 'lock'} size={15} />
                          {account.mfa_actif ? 'Activé' : 'Inactif'}
                        </span>
                      </td>
                      <td data-label="Actions">
                        <div className="admin-entete-actions">
                          {account.is_active ? (
                            <>
                              <IconButton
                                icon="key"
                                label={`Réinitialiser le mot de passe de ${fullName}`}
                                disabled={isActing}
                                onClick={() => setTargetAction({ kind: 'reset', account })}
                              />
                              <IconButton
                                icon="userMinus"
                                label={isSelf ? 'Votre compte' : `Désactiver ${fullName}`}
                                variant="danger"
                                disabled={isSelf || isActing}
                                onClick={() => setTargetAction({ kind: 'deactivate', account })}
                              />
                            </>
                          ) : (
                            <IconButton
                              icon="check"
                              label={`Réactiver ${fullName}`}
                              disabled={isActing}
                              onClick={() => setTargetAction({ kind: 'reactivate', account })}
                            />
                          )}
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
              <IconButton
                icon="chevronLeft"
                label="Page précédente"
                disabled={!data.previous || isLoading}
                onClick={() =>
                  setAppliedFilters((prev) => ({ ...prev, page: Math.max(1, (prev.page ?? 1) - 1) }))
                }
              />
              <IconButton
                icon="chevronRight"
                label="Page suivante"
                disabled={!data.next || isLoading}
                onClick={() =>
                  setAppliedFilters((prev) => ({ ...prev, page: (prev.page ?? 1) + 1 }))
                }
              />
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
        <WorkspaceDialogHeading
          id="dialog-user-action-titre"
          icon={
            targetAction?.kind === 'deactivate'
              ? 'alert'
              : targetAction?.kind === 'reactivate'
                ? 'check'
                : 'mail'
          }
          danger={targetAction?.kind === 'deactivate'}
        >
          {targetAction?.kind === 'deactivate'
            ? 'Confirmer la désactivation du compte'
            : targetAction?.kind === 'reactivate'
              ? 'Confirmer la réactivation du compte'
              : 'Confirmer l’envoi d’un lien de réinitialisation'}
        </WorkspaceDialogHeading>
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
                : targetAction.kind === 'reactivate'
                  ? 'Le compte retrouvera son accès selon son rôle. Les entreprises en attente de validation ou les adresses non confirmées ne peuvent pas être réactivées depuis cette action.'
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
                : targetAction?.kind === 'reactivate'
                  ? 'Confirmer la réactivation'
                  : 'Envoyer le lien de réinitialisation'}
          </button>
        </div>
      </dialog>

      <AdminCreateAccountDialog
        open={isCreateOpen}
        service={service}
        onClose={() => setIsCreateOpen(false)}
        onCreated={handleAccountCreated}
        onSessionExpired={onSessionExpired}
        onMfaRequired={onMfaRequired}
      />
    </section>
  )
}
