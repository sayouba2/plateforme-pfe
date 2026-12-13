import { useState } from 'react'
import { AlertBanner } from '../components/ui/AlertBanner.tsx'
import { useAuth } from '../context/useAuth.ts'

interface StudentSpacePageProps {
  readonly onNavigate: (path: string, options?: { readonly replace?: boolean }) => void
}

export function StudentSpacePage({ onNavigate }: StudentSpacePageProps) {
  const { user, logout, refreshUser } = useAuth()
  const [isLoggingOut, setIsLoggingOut] = useState(false)
  const [isRefreshing, setIsRefreshing] = useState(false)
  const [statusMessage, setStatusMessage] = useState<string | null>(null)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)

  if (!user) {
    return null
  }

  const fullName = `${user.first_name} ${user.last_name}`.trim()

  async function handleLogout() {
    if (isLoggingOut) {
      return
    }
    setIsLoggingOut(true)
    setErrorMessage(null)
    try {
      await logout()
      onNavigate('/login', { replace: true })
    } finally {
      setIsLoggingOut(false)
    }
  }

  async function handleVerifySession() {
    if (isRefreshing) {
      return
    }
    setIsRefreshing(true)
    setErrorMessage(null)
    setStatusMessage(null)
    try {
      await refreshUser()
      setStatusMessage('Profil actualisé avec succès depuis GET /api/v1/me.')
    } catch {
      setErrorMessage('Votre session n’est plus valide. Redirection vers la connexion.')
      onNavigate('/login', { replace: true })
    } finally {
      setIsRefreshing(false)
    }
  }

  return (
    <div className="page">
      <header className="entete">
        <a
          className="marque"
          href="/"
          aria-label="Plateforme PFE, accueil"
          onClick={(event) => {
            event.preventDefault()
            onNavigate('/')
          }}
        >
          <span className="monogramme" aria-hidden="true">
            P
          </span>
          Plateforme PFE
        </a>

        <div className="nav-actions">
          <span className="badge-session" role="status">
            <span className="badge-point" aria-hidden="true" />
            Connecté
          </span>
          <button
            type="button"
            className="bouton-secondaire bouton-compact"
            onClick={handleLogout}
            disabled={isLoggingOut}
          >
            {isLoggingOut ? 'Déconnexion…' : 'Se déconnecter'}
          </button>
        </div>
      </header>

      <main className="espace-principal">
        <section className="espace-carte" aria-labelledby="espace-titre">
          <p className="surtitre">Espace étudiant · Vérification de session</p>
          <h1 id="espace-titre" className="espace-titre">
            Bienvenue, {fullName}.
          </h1>
          <p className="espace-sous-titre">
            Vous êtes connecté(e) avec un jeton d’accès conservé uniquement en mémoire.
          </p>

          {errorMessage ? <AlertBanner variant="error" message={errorMessage} /> : null}
          {statusMessage ? <AlertBanner variant="success" message={statusMessage} /> : null}

          <dl className="profil-grille">
            <div className="profil-item">
              <dt>Nom complet</dt>
              <dd>{fullName}</dd>
            </div>
            <div className="profil-item">
              <dt>Adresse e-mail</dt>
              <dd>{user.email}</dd>
            </div>
            <div className="profil-item">
              <dt>Rôle</dt>
              <dd>{user.role}</dd>
            </div>
            <div className="profil-item">
              <dt>Statut du compte</dt>
              <dd>{user.status}</dd>
            </div>
          </dl>

          <div className="actions-accueil">
            <button
              type="button"
              className="bouton-secondaire"
              onClick={handleVerifySession}
              disabled={isRefreshing || isLoggingOut}
            >
              {isRefreshing ? 'Vérification…' : 'Actualiser mon profil (/me)'}
            </button>
            <button
              type="button"
              className="bouton-principal"
              onClick={handleLogout}
              disabled={isLoggingOut}
            >
              {isLoggingOut ? 'Déconnexion…' : 'Se déconnecter'}
            </button>
          </div>
        </section>
      </main>

      <footer>FST Marrakech · Stages et projets de fin d’études</footer>
    </div>
  )
}
