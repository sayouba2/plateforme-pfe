import { useEffect, useRef, useState } from 'react'
import { evaluateRouteAccess } from '../auth/routeGuard.ts'
import { AdminAssistantPanel } from '../components/admin/AdminAssistantPanel.tsx'
import { AdminInternshipsPanel } from '../components/admin/AdminInternshipsPanel.tsx'
import { AdminUsersPanel } from '../components/admin/AdminUsersPanel.tsx'
import { adminSections, type AdminSectionId } from '../components/admin/adminSections.ts'
import {
  WorkspaceDialogHeading,
  WorkspaceEmpty,
  WorkspaceHeading,
  WorkspaceIdentity,
  WorkspaceResults,
} from '../components/admin/WorkspaceBlocks.tsx'
import { WorkspaceOverview } from '../components/admin/WorkspaceOverview.tsx'
import { AppShell } from '../components/layout/AppShell.tsx'
import { AuthLayout } from '../components/layout/AuthLayout.tsx'
import { AlertBanner } from '../components/ui/AlertBanner.tsx'
import { Icon } from '../components/ui/Icon.tsx'
import { IconButton } from '../components/ui/IconButton.tsx'
import { useAuth } from '../context/useAuth.ts'
import { adminService } from '../services/adminService.ts'
import type { PaginatedResponse, PendingCompanyAccount } from '../types/admin.ts'
import {
  ApiClientError,
  COMPANY_LEGAL_FORM_LABELS,
  type AuthenticatedUser,
} from '../types/auth.ts'
import './RoleWorkspace.css'

interface AdminSpacePageProps {
  readonly onNavigate: (path: string, options?: { readonly replace?: boolean }) => void
  readonly initialSection?: AdminSectionId
}

type AdminAccessState = 'loading' | 'verified' | 'forbidden' | 'unavailable'

const ADMIN_SECTION_DESCRIPTIONS: Readonly<Record<Exclude<AdminSectionId, 'overview'>, string>> = {
  entreprises: 'Vérifier les nouvelles demandes de compte entreprise.',
  dossiers: 'Examiner les conventions, les stages et les candidatures.',
  utilisateurs: 'Consulter les comptes et gérer les accès.',
  assistant: 'Gérer les documents réglementaires de l’assistant.',
}

function formatDateTime(isoValue: string): string {
  const parsed = new Date(isoValue)
  if (Number.isNaN(parsed.getTime())) {
    return isoValue
  }
  return new Intl.DateTimeFormat('fr-FR', {
    dateStyle: 'short',
    timeStyle: 'medium',
  }).format(parsed)
}

function VerifierAccesAdmin() {
  return (
    <AuthLayout titre="Vérification">
      <AlertBanner variant="info" message="Vérification de l’accès administrateur…" />
    </AuthLayout>
  )
}

export function AdminSpacePage({ onNavigate, initialSection = 'overview' }: AdminSpacePageProps) {
  const { status, user } = useAuth()
  const decision = evaluateRouteAccess(status, user)
  const redirectTarget = decision.action === 'redirect' ? decision.to : null

  useEffect(() => {
    if (redirectTarget) {
      onNavigate(redirectTarget, { replace: true })
    }
  }, [redirectTarget, onNavigate])

  if (decision.action === 'loading') {
    return <VerifierAccesAdmin />
  }

  if (decision.action === 'redirect' || !user) {
    return null
  }

  return <AdminDashboard key={user.id} user={user} activeTab={initialSection} onNavigate={onNavigate} />
}

interface AdminDashboardProps {
  readonly user: AuthenticatedUser
  readonly activeTab: AdminSectionId
  readonly onNavigate: (path: string, options?: { readonly replace?: boolean }) => void
}

function AdminDashboard({ user, activeTab, onNavigate }: AdminDashboardProps) {
  const { logout, markSessionExpired } = useAuth()
  const [accessState, setAccessState] = useState<AdminAccessState>('loading')
  const [isLoggingOut, setIsLoggingOut] = useState(false)
  const [globalError, setGlobalError] = useState<string | null>(null)
  const [successMessage, setSuccessMessage] = useState<string | null>(null)

  const [pendingPage, setPendingPage] = useState(1)
  const [pendingReload, setPendingReload] = useState(0)
  const [pendingData, setPendingData] =
    useState<PaginatedResponse<PendingCompanyAccount> | null>(null)
  const [isLoadingPending, setIsLoadingPending] = useState(true)
  const [pendingError, setPendingError] = useState<string | null>(null)

  const [targetAccount, setTargetAccount] = useState<PendingCompanyAccount | null>(null)
  const [isValidating, setIsValidating] = useState(false)
  const confirmDialogRef = useRef<HTMLDialogElement | null>(null)

  const [dossiersReload, setDossiersReload] = useState(0)
  const [assistantReload, setAssistantReload] = useState(0)
  const [usersReload, setUsersReload] = useState(0)
  useEffect(() => {
    const controller = new AbortController()

    async function fetchPendingAccounts() {
      setIsLoadingPending(true)
      setPendingError(null)
      try {
        const response = await adminService.listPendingCompanyAccounts(
          pendingPage,
          controller.signal,
        )
        if (controller.signal.aborted) return
        setPendingData(response)
        setAccessState('verified')
      } catch (error) {
        if (controller.signal.aborted) return
        if (error instanceof ApiClientError) {
          if (error.status === 401) {
            markSessionExpired()
            onNavigate('/connexion', { replace: true })
            return
          }
          if (error.status === 403) {
            if (error.code === 'MFA_REQUIRED') {
              onNavigate('/mfa', { replace: true })
              return
            }
            setAccessState('forbidden')
            return
          }
          setPendingError(error.message)
          setAccessState((prev) => (prev === 'loading' ? 'unavailable' : prev))
        } else {
          setPendingError('Impossible de charger les comptes entreprise en attente.')
          setAccessState((prev) => (prev === 'loading' ? 'unavailable' : prev))
        }
      } finally {
        if (!controller.signal.aborted) {
          setIsLoadingPending(false)
        }
      }
    }

    void fetchPendingAccounts()
    return () => controller.abort()
  }, [pendingPage, pendingReload, markSessionExpired, onNavigate])

  useEffect(() => {
    const dialog = confirmDialogRef.current
    if (!dialog) {
      return
    }
    if (targetAccount && !dialog.open) {
      dialog.showModal()
    } else if (!targetAccount && dialog.open) {
      dialog.close()
    }
  }, [targetAccount])

  function handleDialogClose() {
    const dialog = confirmDialogRef.current
    if (dialog) {
      dialog.returnValue = ''
    }
    if (!isValidating) {
      setTargetAccount(null)
    }
  }

  function handleCancelValidation() {
    if (isValidating) {
      return
    }
    const dialog = confirmDialogRef.current
    if (dialog && dialog.open) {
      dialog.close()
    }
    setTargetAccount(null)
  }

  async function handleConfirmValidation() {
    if (!targetAccount || isValidating) {
      return
    }
    setIsValidating(true)
    setGlobalError(null)
    setSuccessMessage(null)

    const currentTarget = targetAccount
    try {
      const validated = await adminService.validateCompanyAccount(currentTarget.id)
      const companyName = validated.entreprise?.nom ?? 'l’entreprise'
      setSuccessMessage(
        `Le compte responsable de ${companyName} (${validated.email}) a été validé et activé.`,
      )
      setTargetAccount(null)
      setPendingReload((prev) => prev + 1)
    } catch (error) {
      if (error instanceof ApiClientError) {
        if (error.status === 401) {
          markSessionExpired()
          onNavigate('/connexion', { replace: true })
          return
        }
        if (error.status === 403 && error.code === 'MFA_REQUIRED') {
          onNavigate('/mfa', { replace: true })
          return
        }
        if (error.status === 403 && error.code === 'ROLE_FORBIDDEN') {
          setAccessState('forbidden')
          return
        }
        setGlobalError(error.message)
      } else {
        setGlobalError('La validation du compte entreprise a échoué.')
      }
      setTargetAccount(null)
    } finally {
      setIsValidating(false)
    }
  }

  async function handleLogout() {
    if (isLoggingOut) {
      return
    }
    setIsLoggingOut(true)
    setGlobalError(null)
    try {
      await logout()
      onNavigate('/connexion', { replace: true })
    } catch (error) {
      if (error instanceof ApiClientError) {
        setGlobalError(error.message)
      } else {
        setGlobalError('La déconnexion a échoué. Réessayez dans un instant.')
      }
    } finally {
      setIsLoggingOut(false)
    }
  }

  if (accessState === 'loading') {
    return <VerifierAccesAdmin />
  }

  if (accessState === 'forbidden') {
    return (
      <AuthLayout
        titre="Accès restreint"
        sousTitre="Votre compte est connecté mais ne dispose pas du rôle administrateur requis pour accéder à cet espace."
      >
        <AlertBanner
          variant="error"
          message="Accès refusé : cette section est réservée au rôle administrateur."
        />
        {globalError ? <AlertBanner variant="error" message={globalError} /> : null}
        <div className="auth-actions-centre admin-refus-actions">
          {user.role === 'etudiant' ? (
            <button
              type="button"
              className="bouton-secondaire-espace"
              onClick={() => onNavigate('/espace-etudiant', { replace: true })}
            >
              Retour à l’espace étudiant
            </button>
          ) : null}
          <button
            type="button"
            className="bouton-auth-principal"
            onClick={handleLogout}
            disabled={isLoggingOut}
          >
            {isLoggingOut ? 'Déconnexion…' : 'Se déconnecter'}
          </button>
        </div>
      </AuthLayout>
    )
  }

  if (accessState === 'unavailable') {
    return (
      <AuthLayout titre="Espace administration indisponible">
        <AlertBanner
          variant="error"
          message={pendingError ?? 'Impossible de vérifier votre accès administrateur.'}
        />
        <div className="auth-actions-centre">
          <button
            type="button"
            className="bouton-auth-principal"
            onClick={() => {
              setAccessState('loading')
              setPendingReload((prev) => prev + 1)
            }}
          >
            Réessayer
          </button>
        </div>
      </AuthLayout>
    )
  }

  const activeSection = adminSections.find((section) => section.id === activeTab) ?? adminSections[0]

  return (
    <AppShell
      user={user}
      currentPath={activeSection.path}
      title={activeTab === 'overview' ? 'Administration des stages' : activeSection.label}
      subtitle="Gérez les comptes entreprise, les dossiers de stage et les accès à la plateforme."
      onNavigate={onNavigate}
      sections={adminSections}
      activeSection={activeTab}
      onSectionChange={(id) => {
        const section = adminSections.find((item) => item.id === id)
        if (section) onNavigate(section.path)
      }}
      headerActions={
        <IconButton
          icon="refresh"
          label="Actualiser"
          onClick={() => {
            if (activeTab === 'overview' || activeTab === 'entreprises') {
              setPendingReload((prev) => prev + 1)
            } else if (activeTab === 'dossiers') {
              setDossiersReload((prev) => prev + 1)
            } else if (activeTab === 'utilisateurs') {
              setUsersReload((prev) => prev + 1)
            } else {
              setAssistantReload((prev) => prev + 1)
            }
          }}
          disabled={isLoadingPending || isLoggingOut}
        />
      }
    >
      <div className="role-workspace">
        {successMessage ? <AlertBanner variant="success" message={successMessage} /> : null}
        {globalError ? <AlertBanner variant="error" message={globalError} /> : null}

        {(activeTab === 'overview' || activeTab === 'entreprises') && pendingData ? (
          <WorkspaceOverview
            label="Comptes entreprise en attente"
            metrics={[
              { label: 'Comptes en attente', value: pendingData.count, icon: 'building' },
              {
                label: 'Prêts à valider',
                value: pendingData.results.filter((account) => account.pret_pour_validation).length,
                detail: 'Sur la page affichée',
                icon: 'check',
                total: pendingData.results.length,
              },
              {
                label: 'E-mails à confirmer',
                value: pendingData.results.filter((account) => !account.email_verifie).length,
                detail: 'Sur la page affichée',
                icon: 'mail',
                total: pendingData.results.length,
              },
            ]}
          />
        ) : null}

        {activeTab === 'overview' ? (
          <section id="panneau-overview" className="admin-carte" aria-labelledby="titre-overview">
            <WorkspaceHeading id="titre-overview" icon="dashboard" title="Vue d’ensemble" />
            {pendingError ? <AlertBanner variant="error" message={pendingError} /> : null}
            <div className="workspace-overview-links">
              {adminSections.map((section) => section.id === 'overview' ? null : (
                <button key={section.id} type="button" className="workspace-overview-link" onClick={() => onNavigate(section.path)}>
                  <span className="workspace-icon"><Icon name={section.icon} size={20} /></span>
                  <span className="workspace-overview-link-copy">
                    <strong>{section.label}</strong>
                    <span>{ADMIN_SECTION_DESCRIPTIONS[section.id]}</span>
                  </span>
                  <Icon name="arrowRight" size={17} />
                </button>
              ))}
            </div>
          </section>
        ) : activeTab === 'entreprises' ? (
          <section
            id="panneau-entreprises"
            aria-labelledby="titre-entreprises"
            className="admin-carte"
          >
            <WorkspaceHeading
              id="titre-entreprises"
              icon="building"
              title="Validation des comptes entreprise"
              description="Vérifiez les informations juridiques et la confirmation de l’adresse e-mail avant d’activer un compte."
            />

            {pendingError ? <AlertBanner variant="error" message={pendingError} /> : null}

            {isLoadingPending && !pendingData ? (
              <AlertBanner variant="info" message="Chargement des comptes en attente…" />
            ) : pendingData && pendingData.results.length === 0 ? (
              <WorkspaceEmpty icon="check" title="Aucun compte en attente" detail="Les demandes de validation apparaîtront ici." />
            ) : pendingData ? (
              <>
                <WorkspaceResults count={pendingData.count} label="comptes à traiter" />
                <div
                  className="table-wrapper"
                  role="region"
                  aria-labelledby="titre-entreprises"
                >
                  <table className="admin-table">
                    <caption className="sr-only">
                      Liste des comptes responsables entreprise en attente de validation
                      administrative
                    </caption>
                    <thead>
                      <tr>
                        <th scope="col">Entreprise</th>
                        <th scope="col">Informations juridiques</th>
                        <th scope="col">Responsable</th>
                        <th scope="col">Adresse e-mail</th>
                        <th scope="col">E-mail confirmé</th>
                        <th scope="col">Demandé le</th>
                        <th scope="col">Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {pendingData.results.map((account) => {
                        const managerName =
                          `${account.first_name} ${account.last_name}`.trim() || '—'
                        const company = account.entreprise
                        const companyTitle = company?.nom ?? 'Non renseignée'
                        const companyMeta = [company?.secteur, company?.ville]
                          .filter(Boolean)
                          .join(' · ')
                        const legalFormLabel = company?.forme_juridique
                          ? (COMPANY_LEGAL_FORM_LABELS[company.forme_juridique] ??
                            company.forme_juridique)
                          : ''
                        const hasLegalInfo = Boolean(
                          legalFormLabel ||
                            company?.ice ||
                            company?.identifiant_fiscal ||
                            company?.registre_commerce,
                        )
                        return (
                          <tr key={account.id}>
                            <th scope="row" data-label="Entreprise">
                              <WorkspaceIdentity name={companyTitle} detail={companyMeta} icon="building" />
                            </th>
                            <td data-label="Informations juridiques">
                              {hasLegalInfo ? (
                                <div className="admin-juridique-liste">
                                  {legalFormLabel ? (
                                    <div className="admin-cell-primaire">{legalFormLabel}</div>
                                  ) : null}
                                  {company?.ice ? (
                                    <div className="admin-cell-secondaire">
                                      ICE : {company.ice}{' '}
                                      {company.ice_cle_valide === true ? (
                                        <span className="admin-statut admin-statut--succes">
                                          Clé mod 97 valide
                                        </span>
                                      ) : company.ice_cle_valide === false ? (
                                        <span className="admin-statut admin-statut--attente">
                                          Clé à vérifier
                                        </span>
                                      ) : null}
                                    </div>
                                  ) : null}
                                  {company?.identifiant_fiscal ? (
                                    <div className="admin-cell-secondaire">
                                      IF / IFU : {company.identifiant_fiscal}
                                    </div>
                                  ) : null}
                                  {company?.registre_commerce ? (
                                    <div className="admin-cell-secondaire">
                                      RC : {company.registre_commerce}
                                    </div>
                                  ) : null}
                                </div>
                              ) : (
                                <span className="admin-cell-secondaire">Non renseignées</span>
                              )}
                            </td>
                            <td data-label="Responsable">{managerName}</td>
                            <td data-label="Adresse e-mail">{account.email}</td>
                            <td data-label="E-mail confirmé">
                              <span
                                className={`admin-statut ${
                                  account.email_verifie
                                    ? 'admin-statut--succes'
                                    : 'admin-statut--attente'
                                }`}
                              >
                                {account.email_verifie ? 'Confirmé' : 'En attente'}
                              </span>
                            </td>
                            <td data-label="Demandé le">
                              <time dateTime={account.date_joined}>{formatDateTime(account.date_joined)}</time>
                            </td>
                            <td data-label="Action">
                              <IconButton
                                icon="check"
                                label={account.pret_pour_validation ? `Valider ${companyTitle}` : 'E-mail non confirmé'}
                                disabled={!account.pret_pour_validation || isValidating}
                                onClick={() => {
                                  setGlobalError(null)
                                  setSuccessMessage(null)
                                  setTargetAccount(account)
                                }}
                              />
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>

                <div className="admin-pagination">
                  <span className="admin-pagination-info">
                    Page {pendingPage} · {pendingData.count} compte(s) en attente
                  </span>
                  <div className="admin-pagination-boutons">
                    <IconButton
                      icon="chevronLeft"
                      label="Page précédente"
                      disabled={!pendingData.previous || isLoadingPending}
                      onClick={() => setPendingPage((prev) => Math.max(1, prev - 1))}
                    />
                    <IconButton
                      icon="chevronRight"
                      label="Page suivante"
                      disabled={!pendingData.next || isLoadingPending}
                      onClick={() => setPendingPage((prev) => prev + 1)}
                    />
                  </div>
                </div>
              </>
            ) : null}
          </section>
        ) : activeTab === 'dossiers' ? (
          <AdminInternshipsPanel
            reloadTick={dossiersReload}
            onSessionExpired={() => {
              markSessionExpired()
              onNavigate('/connexion', { replace: true })
            }}
            onForbidden={() => setAccessState('forbidden')}
            onMfaRequired={() => onNavigate('/mfa', { replace: true })}
            onSuccess={(msg) => {
              setGlobalError(null)
              setSuccessMessage(msg)
            }}
            onError={(msg) => {
              setSuccessMessage(null)
              setGlobalError(msg)
            }}
          />
        ) : activeTab === 'utilisateurs' ? (
          <AdminUsersPanel
            currentAdminId={user.id}
            reloadTick={usersReload}
            onSessionExpired={() => {
              markSessionExpired()
              onNavigate('/connexion', { replace: true })
            }}
            onForbidden={() => setAccessState('forbidden')}
            onMfaRequired={() => onNavigate('/mfa', { replace: true })}
            onSuccess={(msg) => {
              setGlobalError(null)
              setSuccessMessage(msg)
            }}
            onError={(msg) => {
              setSuccessMessage(null)
              setGlobalError(msg)
            }}
          />
        ) : activeTab === 'assistant' ? (
          <AdminAssistantPanel
            reloadTick={assistantReload}
            onSessionExpired={() => {
              markSessionExpired()
              onNavigate('/connexion', { replace: true })
            }}
            onForbidden={() => setAccessState('forbidden')}
            onMfaRequired={() => onNavigate('/mfa', { replace: true })}
            onSuccess={(msg) => {
              setGlobalError(null)
              setSuccessMessage(msg)
            }}
            onError={(msg) => {
              setSuccessMessage(null)
              setGlobalError(msg)
            }}
          />
        ) : null}

        <dialog
          ref={confirmDialogRef}
          className="admin-dialog"
          aria-labelledby="dialog-validation-titre"
          onClose={handleDialogClose}
        >
          <WorkspaceDialogHeading id="dialog-validation-titre" icon="building">
            Valider le compte entreprise
          </WorkspaceDialogHeading>
          {targetAccount ? (
            <div className="admin-dialog-corps">
              <p>
                Vous êtes sur le point d’activer définitivement l’accès de ce compte responsable
                entreprise :
              </p>
              <dl className="profil-grille admin-dialog-resume">
                <div className="profil-item">
                  <dt>Entreprise</dt>
                  <dd>{targetAccount.entreprise?.nom ?? '—'}</dd>
                </div>
                <div className="profil-item">
                  <dt>Secteur / Ville</dt>
                  <dd>
                    {[targetAccount.entreprise?.secteur, targetAccount.entreprise?.ville]
                      .filter(Boolean)
                      .join(' · ') || '—'}
                  </dd>
                </div>
                <div className="profil-item">
                  <dt>Forme juridique</dt>
                  <dd>
                    {targetAccount.entreprise?.forme_juridique
                      ? (COMPANY_LEGAL_FORM_LABELS[targetAccount.entreprise.forme_juridique] ??
                        targetAccount.entreprise.forme_juridique)
                      : '—'}
                  </dd>
                </div>
                <div className="profil-item">
                  <dt>ICE</dt>
                  <dd>
                    {targetAccount.entreprise?.ice ? (
                      <>
                        {targetAccount.entreprise.ice}{' '}
                        {targetAccount.entreprise.ice_cle_valide === true ? (
                          <span className="admin-statut admin-statut--succes">
                            Clé mod 97 valide
                          </span>
                        ) : targetAccount.entreprise.ice_cle_valide === false ? (
                          <span className="admin-statut admin-statut--attente">
                            Clé à vérifier
                          </span>
                        ) : null}
                      </>
                    ) : (
                      '—'
                    )}
                  </dd>
                </div>
                <div className="profil-item">
                  <dt>Identifiant fiscal (IF / IFU)</dt>
                  <dd>{targetAccount.entreprise?.identifiant_fiscal || '—'}</dd>
                </div>
                <div className="profil-item">
                  <dt>Registre de commerce (RC / RCE)</dt>
                  <dd>{targetAccount.entreprise?.registre_commerce || '—'}</dd>
                </div>
                <div className="profil-item">
                  <dt>Adresse du siège</dt>
                  <dd>{targetAccount.entreprise?.adresse || '—'}</dd>
                </div>
                <div className="profil-item">
                  <dt>Responsable</dt>
                  <dd>
                    {`${targetAccount.first_name} ${targetAccount.last_name}`.trim()} (#
                    {targetAccount.id})
                  </dd>
                </div>
                <div className="profil-item">
                  <dt>Adresse e-mail</dt>
                  <dd>{targetAccount.email}</dd>
                </div>
              </dl>
              <p className="admin-liens-officiels">
                Vérification officielle (portails externes) :{' '}
                <a
                  className="lien-texte"
                  href="https://www.ice.gov.ma/"
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Portail ICE
                </a>
                {' · '}
                <a
                  className="lien-texte"
                  href="https://www.directinfo.ma/"
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  DirectInfo (OMPIC)
                </a>
              </p>
              <p className="admin-dialog-note">
                Cette décision est journalisée de manière immuable avec votre identifiant
                administrateur.
              </p>
            </div>
          ) : null}
          <div className="admin-dialog-actions">
            <button
              type="button"
              className="bouton-secondaire-espace"
              onClick={handleCancelValidation}
              disabled={isValidating}
              autoFocus
            >
              Annuler
            </button>
            <button
              type="button"
              className="bouton-valider-entreprise"
              onClick={handleConfirmValidation}
              disabled={isValidating || !targetAccount}
            >
              {isValidating ? 'Validation en cours…' : 'Confirmer la validation'}
            </button>
          </div>
        </dialog>
      </div>
    </AppShell>
  )
}
