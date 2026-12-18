import { useEffect, useState } from 'react'
import { evaluateRouteAccess, homePathFor } from '../auth/routeGuard.ts'
import { AuthLayout } from '../components/layout/AuthLayout.tsx'
import { AlertBanner } from '../components/ui/AlertBanner.tsx'
import { useAuth } from '../context/useAuth.ts'
import { accountService, type AccountService } from '../services/accountService.ts'
import { ApiClientError, type AuthenticatedUser } from '../types/auth.ts'

interface SupervisorSpacePageProps {
  readonly onNavigate: (path: string, options?: { readonly replace?: boolean }) => void
  readonly service?: AccountService
}

type SupervisorState = 'loading' | 'verified' | 'forbidden' | 'error'

export function SupervisorSpacePage({
  onNavigate,
  service = accountService,
}: SupervisorSpacePageProps) {
  const { status, user, logout, markSessionExpired } = useAuth()
  const decision = evaluateRouteAccess(status, user)
  const redirectTarget = decision.action === 'redirect' ? decision.to : null

  const [accessState, setAccessState] = useState<SupervisorState>('loading')
  const [supervisor, setSupervisor] = useState<AuthenticatedUser | null>(null)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [isLoggingOut, setIsLoggingOut] = useState(false)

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

        <section className="admin-carte">
          <h2 className="admin-section-titre">Accès rapides</h2>
          <p className="admin-section-desc">
            Consultez les offres de stage publiées en lecture seule ou mettez à jour votre profil
            et votre mot de passe.
          </p>
          <div className="espace-actions">
            <button
              type="button"
              className="bouton-auth-principal"
              onClick={() => onNavigate('/offres')}
            >
              Parcourir les offres publiées
            </button>
            <button
              type="button"
              className="bouton-secondaire-espace"
              onClick={() => onNavigate('/profil')}
            >
              Gérer mon profil
            </button>
          </div>
        </section>
      </main>
    </div>
  )
}
