import { useState } from 'react'
import { AlertBanner } from '../components/ui/AlertBanner.tsx'
import { useAuth } from '../context/useAuth.ts'
import { ApiClientError } from '../types/auth.ts'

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
      onNavigate('/connexion', { replace: true })
    } catch (error) {
      if (error instanceof ApiClientError) {
        setErrorMessage(error.message)
      } else {
        setErrorMessage('La déconnexion a échoué. Réessayez dans un instant.')
      }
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
      setStatusMessage('Profil actualisé depuis GET /api/v1/me.')
    } catch (error) {
      if (error instanceof ApiClientError && error.status === 401) {
        onNavigate('/connexion', { replace: true })
      } else {
        setErrorMessage('Impossible de vérifier la session pour le moment.')
      }
    } finally {
      setIsRefreshing(false)
    }
  }

  return (
    <div className="espace-ecran">
      <main className="espace-centreur">
        <section className="espace-carte" aria-labelledby="espace-titre">
          <div className="espace-barre-haut">
            <span className="badge-session" role="status">
              <span className="badge-point" aria-hidden="true" />
              Connecté
            </span>
            <button
              type="button"
              className="bouton-secondaire-espace"
              onClick={handleLogout}
              disabled={isLoggingOut}
            >
              {isLoggingOut ? 'Déconnexion…' : 'Se déconnecter'}
            </button>
          </div>

          <h1 id="espace-titre" className="espace-titre">
            Bienvenue, {fullName}.
          </h1>
          <p className="espace-sous-titre">
            Votre session Django est active. Cet espace vérifie votre authentification via
            GET /api/v1/me.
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
              <dt>Identifiant</dt>
              <dd>#{user.id}</dd>
            </div>
          </dl>

          <div className="espace-actions">
            <button
              type="button"
              className="bouton-secondaire-espace"
              onClick={handleVerifySession}
              disabled={isRefreshing || isLoggingOut}
            >
              {isRefreshing ? 'Vérification…' : 'Actualiser le profil (/me)'}
            </button>
            <button
              type="button"
              className="bouton-auth-principal"
              onClick={handleLogout}
              disabled={isLoggingOut}
            >
              {isLoggingOut ? 'Déconnexion…' : 'Se déconnecter'}
            </button>
          </div>
        </section>
      </main>
    </div>
  )
}
