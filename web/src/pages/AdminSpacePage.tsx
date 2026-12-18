import { useEffect, useRef, useState, type FormEvent } from 'react'
import { evaluateRouteAccess } from '../auth/routeGuard.ts'
import { AdminAssistantPanel } from '../components/admin/AdminAssistantPanel.tsx'
import { AdminInternshipsPanel } from '../components/admin/AdminInternshipsPanel.tsx'
import { AdminUsersPanel } from '../components/admin/AdminUsersPanel.tsx'
import { AuthLayout } from '../components/layout/AuthLayout.tsx'
import { AlertBanner } from '../components/ui/AlertBanner.tsx'
import { useAuth } from '../context/useAuth.ts'
import { adminService } from '../services/adminService.ts'
import type {
  AuditEvent,
  AuditLogFilters,
  PaginatedResponse,
  PendingCompanyAccount,
} from '../types/admin.ts'
import {
  ApiClientError,
  COMPANY_LEGAL_FORM_LABELS,
  type AuthenticatedUser,
} from '../types/auth.ts'

interface AdminSpacePageProps {
  readonly onNavigate: (path: string, options?: { readonly replace?: boolean }) => void
}

type AdminTab = 'entreprises' | 'dossiers' | 'utilisateurs' | 'assistant' | 'audit'
type AdminAccessState = 'loading' | 'verified' | 'forbidden' | 'unavailable'

interface AuditFilterFormState {
  readonly action: string
  readonly resultat: string
  readonly acteurId: string
  readonly dateDebut: string
  readonly dateFin: string
}

const INITIAL_AUDIT_FORM: AuditFilterFormState = {
  action: '',
  resultat: '',
  acteurId: '',
  dateDebut: '',
  dateFin: '',
}

const AUDIT_ACTION_OPTIONS: ReadonlyArray<{ readonly value: string; readonly label: string }> = [
  { value: '', label: 'Toutes les actions' },
  { value: 'validation_entreprise', label: 'Validation d’un compte entreprise' },
  { value: 'consultation_entreprises_attente', label: 'Consultation des entreprises en attente' },
  { value: 'consultation_journal_audit', label: 'Consultation du journal d’audit' },
  { value: 'auth_connexion', label: 'Connexion' },
  { value: 'auth_echec', label: 'Échec de connexion' },
  { value: 'auth_deconnexion', label: 'Déconnexion' },
  { value: 'modification_profil', label: 'Modification du profil' },
  { value: 'changement_mot_de_passe', label: 'Changement de mot de passe' },
  { value: 'mfa_activation', label: 'Activation MFA' },
  { value: 'mfa_verification', label: 'Vérification MFA' },
  { value: 'consultation_utilisateurs', label: 'Consultation des utilisateurs' },
  { value: 'consultation_dossiers', label: 'Consultation administrative des dossiers' },
  { value: 'validation_convention', label: 'Décision sur une convention' },
  { value: 'affectation_encadrant', label: 'Affectation d’un encadrant' },
  { value: 'desactivation_compte', label: 'Désactivation d’un compte' },
  { value: 'reinitialisation_mot_de_passe', label: 'Réinitialisation de mot de passe' },
  { value: 'telechargement_document', label: 'Téléchargement d’un document' },
  { value: 'evaluation_stage', label: 'Évaluation d’un stage' },
  { value: 'gestion_base_rag', label: 'Gestion de la base documentaire RAG' },
]

const AUDIT_RESULT_LABELS: Readonly<Record<AuditEvent['resultat'], string>> = {
  succes: 'Succès',
  refus: 'Refus',
  echec: 'Échec',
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

function formatActionLabel(action: string): string {
  const match = AUDIT_ACTION_OPTIONS.find((item) => item.value === action)
  return match ? match.label : action
}

function formatAuditDetails(details: Readonly<Record<string, unknown>>): string {
  const entries = Object.entries(details)
  if (entries.length === 0) {
    return '—'
  }
  return entries.map(([key, value]) => `${key}: ${String(value)}`).join(' · ')
}

function buildAuditFilters(form: AuditFilterFormState, page: number): AuditLogFilters {
  const trimmedActor = form.acteurId.trim()
  return {
    page,
    ...(form.action ? { action: form.action } : {}),
    ...(form.resultat ? { resultat: form.resultat } : {}),
    ...(trimmedActor ? { acteur_id: trimmedActor } : {}),
    ...(form.dateDebut ? { date_debut: `${form.dateDebut}T00:00:00Z` } : {}),
    ...(form.dateFin ? { date_fin: `${form.dateFin}T23:59:59Z` } : {}),
  }
}

function VerifierAccesAdmin() {
  return (
    <AuthLayout titre="Vérification">
      <AlertBanner variant="info" message="Vérification de l’accès administrateur…" />
    </AuthLayout>
  )
}

export function AdminSpacePage({ onNavigate }: AdminSpacePageProps) {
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

  return <AdminDashboard key={user.id} user={user} onNavigate={onNavigate} />
}

interface AdminDashboardProps {
  readonly user: AuthenticatedUser
  readonly onNavigate: (path: string, options?: { readonly replace?: boolean }) => void
}

function AdminDashboard({ user, onNavigate }: AdminDashboardProps) {
  const { logout, markSessionExpired } = useAuth()
  const [accessState, setAccessState] = useState<AdminAccessState>('loading')
  const [activeTab, setActiveTab] = useState<AdminTab>('entreprises')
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

  const [auditForm, setAuditForm] = useState<AuditFilterFormState>(INITIAL_AUDIT_FORM)
  const [appliedAuditFilters, setAppliedAuditFilters] = useState<AuditLogFilters>({ page: 1 })
  const [auditReload, setAuditReload] = useState(0)
  const [dossiersReload, setDossiersReload] = useState(0)
  const [assistantReload, setAssistantReload] = useState(0)
  const [usersReload, setUsersReload] = useState(0)
  const [auditData, setAuditData] = useState<PaginatedResponse<AuditEvent> | null>(null)
  const [isLoadingAudit, setIsLoadingAudit] = useState(false)
  const [auditError, setAuditError] = useState<string | null>(null)

  const fullName = `${user.first_name} ${user.last_name}`.trim() || user.email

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
    if (accessState !== 'verified' || activeTab !== 'audit') {
      return
    }
    const controller = new AbortController()

    async function fetchAuditLogs() {
      setIsLoadingAudit(true)
      setAuditError(null)
      try {
        const response = await adminService.listAuditLogs(appliedAuditFilters, controller.signal)
        if (controller.signal.aborted) return
        setAuditData(response)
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
          setAuditError(error.message)
        } else {
          setAuditError('Impossible de charger le journal d’audit.')
        }
      } finally {
        if (!controller.signal.aborted) {
          setIsLoadingAudit(false)
        }
      }
    }

    void fetchAuditLogs()
    return () => controller.abort()
  }, [accessState, activeTab, appliedAuditFilters, auditReload, markSessionExpired, onNavigate])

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

  function handleAuditFilterSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (auditForm.dateDebut && auditForm.dateFin && auditForm.dateDebut > auditForm.dateFin) {
      setAuditError('La date de début doit précéder ou égaler la date de fin.')
      return
    }
    if (auditForm.acteurId.trim() && !/^\d+$/.test(auditForm.acteurId.trim())) {
      setAuditError('L’identifiant acteur doit être un entier positif.')
      return
    }
    setAuditError(null)
    setAppliedAuditFilters(buildAuditFilters(auditForm, 1))
    setAuditReload((prev) => prev + 1)
  }

  function handleResetAuditFilters() {
    setAuditForm(INITIAL_AUDIT_FORM)
    setAuditError(null)
    setAppliedAuditFilters({ page: 1 })
    setAuditReload((prev) => prev + 1)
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

  const currentAuditPage = appliedAuditFilters.page ?? 1

  return (
    <div className="espace-ecran admin-ecran">
      <main className="admin-conteneur">
        <header className="admin-entete">
          <div>
            <span className="badge-session" role="status">
              <span className="badge-point" aria-hidden="true" />
              Administrateur
            </span>
            <h1 className="espace-titre admin-titre">Espace d’administration</h1>
            <p className="espace-sous-titre admin-sous-titre">
              Connecté en tant que {fullName} ({user.email})
            </p>
          </div>
          <div className="admin-entete-actions">
            <button
              type="button"
              className="bouton-secondaire-espace"
              onClick={() => onNavigate('/profil')}
              disabled={isLoggingOut}
            >
              Mon profil / MFA
            </button>
            <button
              type="button"
              className="bouton-secondaire-espace"
              onClick={() => {
                if (activeTab === 'entreprises') {
                  setPendingReload((prev) => prev + 1)
                } else if (activeTab === 'dossiers') {
                  setDossiersReload((prev) => prev + 1)
                } else if (activeTab === 'utilisateurs') {
                  setUsersReload((prev) => prev + 1)
                } else if (activeTab === 'assistant') {
                  setAssistantReload((prev) => prev + 1)
                } else {
                  setAuditReload((prev) => prev + 1)
                }
              }}
              disabled={isLoadingPending || isLoadingAudit || isLoggingOut}
            >
              Actualiser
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

        <nav className="admin-onglets" aria-label="Sections d’administration" role="tablist">
          <button
            type="button"
            role="tab"
            id="onglet-entreprises"
            aria-selected={activeTab === 'entreprises'}
            aria-controls="panneau-entreprises"
            className={`admin-onglet ${activeTab === 'entreprises' ? 'admin-onglet--actif' : ''}`}
            onClick={() => setActiveTab('entreprises')}
          >
            Comptes entreprise en attente ({pendingData?.count ?? 0})
          </button>
          <button
            type="button"
            role="tab"
            id="onglet-dossiers"
            aria-selected={activeTab === 'dossiers'}
            aria-controls="panneau-dossiers"
            className={`admin-onglet ${activeTab === 'dossiers' ? 'admin-onglet--actif' : ''}`}
            onClick={() => setActiveTab('dossiers')}
          >
            Conventions &amp; Stages
          </button>
          <button
            type="button"
            role="tab"
            id="onglet-utilisateurs"
            aria-selected={activeTab === 'utilisateurs'}
            aria-controls="panneau-utilisateurs"
            className={`admin-onglet ${activeTab === 'utilisateurs' ? 'admin-onglet--actif' : ''}`}
            onClick={() => setActiveTab('utilisateurs')}
          >
            Utilisateurs (F43)
          </button>
          <button
            type="button"
            role="tab"
            id="onglet-assistant"
            aria-selected={activeTab === 'assistant'}
            aria-controls="panneau-assistant"
            className={`admin-onglet ${activeTab === 'assistant' ? 'admin-onglet--actif' : ''}`}
            onClick={() => setActiveTab('assistant')}
          >
            Assistant RAG (F44)
          </button>
          <button
            type="button"
            role="tab"
            id="onglet-audit"
            aria-selected={activeTab === 'audit'}
            aria-controls="panneau-audit"
            className={`admin-onglet ${activeTab === 'audit' ? 'admin-onglet--actif' : ''}`}
            onClick={() => setActiveTab('audit')}
          >
            Journal d’audit (lecture seule)
          </button>
        </nav>

        {successMessage ? <AlertBanner variant="success" message={successMessage} /> : null}
        {globalError ? <AlertBanner variant="error" message={globalError} /> : null}

        {activeTab === 'entreprises' ? (
          <section
            id="panneau-entreprises"
            role="tabpanel"
            aria-labelledby="onglet-entreprises"
            className="admin-carte"
          >
            <div className="admin-section-entete">
              <div>
                <h2 id="titre-entreprises" className="admin-section-titre">
                  Validation des comptes entreprise (F40)
                </h2>
                <p className="admin-section-desc">
                  Un compte responsable entreprise n’est activable qu’après confirmation de son
                  adresse e-mail et contrôle administratif explicite (règle R3).
                </p>
              </div>
            </div>

            {pendingError ? <AlertBanner variant="error" message={pendingError} /> : null}

            {isLoadingPending && !pendingData ? (
              <AlertBanner variant="info" message="Chargement des comptes en attente…" />
            ) : pendingData && pendingData.results.length === 0 ? (
              <AlertBanner
                variant="info"
                message="Aucun compte entreprise n’est actuellement en attente de validation."
              />
            ) : pendingData ? (
              <>
                <div
                  className="table-wrapper"
                  tabIndex={0}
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
                              <div className="admin-cell-primaire">{companyTitle}</div>
                              {companyMeta ? (
                                <div className="admin-cell-secondaire">{companyMeta}</div>
                              ) : null}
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
                            <td data-label="Demandé le">{formatDateTime(account.date_joined)}</td>
                            <td data-label="Action">
                              <button
                                type="button"
                                className="bouton-valider-entreprise"
                                disabled={!account.pret_pour_validation || isValidating}
                                onClick={() => {
                                  setGlobalError(null)
                                  setSuccessMessage(null)
                                  setTargetAccount(account)
                                }}
                              >
                                {account.pret_pour_validation ? 'Valider' : 'E-mail non confirmé'}
                              </button>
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
                    <button
                      type="button"
                      className="bouton-secondaire-espace"
                      disabled={!pendingData.previous || isLoadingPending}
                      onClick={() => setPendingPage((prev) => Math.max(1, prev - 1))}
                    >
                      Précédent
                    </button>
                    <button
                      type="button"
                      className="bouton-secondaire-espace"
                      disabled={!pendingData.next || isLoadingPending}
                      onClick={() => setPendingPage((prev) => prev + 1)}
                    >
                      Suivant
                    </button>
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
        ) : (
          <section
            id="panneau-audit"
            role="tabpanel"
            aria-labelledby="onglet-audit"
            className="admin-carte"
          >
            <div className="admin-section-entete">
              <div>
                <h2 id="titre-audit" className="admin-section-titre">
                  Journal d’audit immuable (F45)
                </h2>
                <p className="admin-section-desc">
                  Consultation en lecture seule des actions sensibles et tentatives refusées (règle
                  R9). Aucune modification ni suppression n’est autorisée.
                </p>
              </div>
            </div>

            <form className="admin-filtres" onSubmit={handleAuditFilterSubmit} noValidate>
              <div className="champ">
                <label className="champ-label" htmlFor="filtre-action">
                  Action
                </label>
                <select
                  id="filtre-action"
                  className="champ-input"
                  value={auditForm.action}
                  onChange={(event) =>
                    setAuditForm((prev) => ({ ...prev, action: event.target.value }))
                  }
                >
                  {AUDIT_ACTION_OPTIONS.map((option) => (
                    <option key={option.value || 'all'} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="champ">
                <label className="champ-label" htmlFor="filtre-resultat">
                  Résultat
                </label>
                <select
                  id="filtre-resultat"
                  className="champ-input"
                  value={auditForm.resultat}
                  onChange={(event) =>
                    setAuditForm((prev) => ({ ...prev, resultat: event.target.value }))
                  }
                >
                  <option value="">Tous les résultats</option>
                  <option value="succes">Succès</option>
                  <option value="refus">Refus</option>
                  <option value="echec">Échec</option>
                </select>
              </div>

              <div className="champ">
                <label className="champ-label" htmlFor="filtre-acteur">
                  Identifiant acteur
                </label>
                <input
                  id="filtre-acteur"
                  type="text"
                  inputMode="numeric"
                  className="champ-input"
                  placeholder="Ex. 12"
                  value={auditForm.acteurId}
                  onChange={(event) =>
                    setAuditForm((prev) => ({ ...prev, acteurId: event.target.value }))
                  }
                />
              </div>

              <div className="champ">
                <label className="champ-label" htmlFor="filtre-date-debut">
                  Date de début
                </label>
                <input
                  id="filtre-date-debut"
                  type="date"
                  className="champ-input"
                  value={auditForm.dateDebut}
                  onChange={(event) =>
                    setAuditForm((prev) => ({ ...prev, dateDebut: event.target.value }))
                  }
                />
              </div>

              <div className="champ">
                <label className="champ-label" htmlFor="filtre-date-fin">
                  Date de fin
                </label>
                <input
                  id="filtre-date-fin"
                  type="date"
                  className="champ-input"
                  value={auditForm.dateFin}
                  onChange={(event) =>
                    setAuditForm((prev) => ({ ...prev, dateFin: event.target.value }))
                  }
                />
              </div>

              <div className="admin-filtres-actions">
                <button
                  type="submit"
                  className="bouton-valider-entreprise"
                  disabled={isLoadingAudit}
                >
                  Filtrer
                </button>
                <button
                  type="button"
                  className="bouton-secondaire-espace"
                  onClick={handleResetAuditFilters}
                  disabled={isLoadingAudit}
                >
                  Réinitialiser
                </button>
              </div>
            </form>

            {auditError ? <AlertBanner variant="error" message={auditError} /> : null}

            {isLoadingAudit && !auditData ? (
              <AlertBanner variant="info" message="Chargement du journal d’audit…" />
            ) : auditData && auditData.results.length === 0 ? (
              <AlertBanner
                variant="info"
                message="Aucun événement d’audit ne correspond aux critères sélectionnés."
              />
            ) : auditData ? (
              <>
                <div
                  className="table-wrapper"
                  tabIndex={0}
                  role="region"
                  aria-labelledby="titre-audit"
                >
                  <table className="admin-table">
                    <caption className="sr-only">
                      Journal d’audit en lecture seule des actions sensibles
                    </caption>
                    <thead>
                      <tr>
                        <th scope="col">ID</th>
                        <th scope="col">Horodate</th>
                        <th scope="col">Acteur</th>
                        <th scope="col">Action</th>
                        <th scope="col">Résultat</th>
                        <th scope="col">Cible</th>
                        <th scope="col">Détails</th>
                      </tr>
                    </thead>
                    <tbody>
                      {auditData.results.map((event) => {
                        const actorDisplay =
                          event.acteur_id !== null
                            ? `#${event.acteur_id} (${event.acteur_role || 'rôle inconnu'})`
                            : 'Anonyme'
                        const targetDisplay = event.cible_id
                          ? `${event.cible_type} #${event.cible_id}`
                          : event.cible_type || '—'
                        return (
                          <tr key={event.id}>
                            <th scope="row" data-label="ID">
                              #{event.id}
                            </th>
                            <td data-label="Horodate">{formatDateTime(event.horodate)}</td>
                            <td data-label="Acteur">{actorDisplay}</td>
                            <td data-label="Action">
                              <div className="admin-cell-primaire">
                                {formatActionLabel(event.action)}
                              </div>
                              <div className="admin-cell-secondaire">{event.action}</div>
                            </td>
                            <td data-label="Résultat">
                              <span
                                className={`admin-statut ${
                                  event.resultat === 'succes'
                                    ? 'admin-statut--succes'
                                    : 'admin-statut--refus'
                                }`}
                              >
                                {AUDIT_RESULT_LABELS[event.resultat]}
                              </span>
                            </td>
                            <td data-label="Cible">{targetDisplay}</td>
                            <td data-label="Détails" className="admin-cell-details">
                              {formatAuditDetails(event.details)}
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>

                <div className="admin-pagination">
                  <span className="admin-pagination-info">
                    Page {currentAuditPage} · {auditData.count} événement(s)
                  </span>
                  <div className="admin-pagination-boutons">
                    <button
                      type="button"
                      className="bouton-secondaire-espace"
                      disabled={!auditData.previous || isLoadingAudit}
                      onClick={() =>
                        setAppliedAuditFilters((prev) => ({
                          ...prev,
                          page: Math.max(1, (prev.page ?? 1) - 1),
                        }))
                      }
                    >
                      Précédent
                    </button>
                    <button
                      type="button"
                      className="bouton-secondaire-espace"
                      disabled={!auditData.next || isLoadingAudit}
                      onClick={() =>
                        setAppliedAuditFilters((prev) => ({
                          ...prev,
                          page: (prev.page ?? 1) + 1,
                        }))
                      }
                    >
                      Suivant
                    </button>
                  </div>
                </div>
              </>
            ) : null}
          </section>
        )}

        <dialog
          ref={confirmDialogRef}
          className="admin-dialog"
          aria-labelledby="dialog-validation-titre"
          onClose={handleDialogClose}
        >
          <h2 id="dialog-validation-titre" className="admin-dialog-titre">
            Confirmer la validation du compte entreprise
          </h2>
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
      </main>
    </div>
  )
}
