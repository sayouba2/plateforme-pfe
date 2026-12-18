import { useState } from 'react'
import { AlertBanner } from '../components/ui/AlertBanner.tsx'
import { useAuth } from '../context/useAuth.ts'
import { ApiClientError, type AuthenticatedUser } from '../types/auth.ts'

interface StudentSpacePageProps {
  readonly user: AuthenticatedUser
  readonly onRefresh: () => void
  readonly onNavigate: (path: string, options?: { readonly replace?: boolean }) => void
}

export function StudentSpacePage({ user, onRefresh, onNavigate }: StudentSpacePageProps) {
  const { logout } = useAuth()
  const [isLoggingOut, setIsLoggingOut] = useState(false)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)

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
            Retrouvez les informations de votre compte étudiant.
          </p>

          {errorMessage ? <AlertBanner variant="error" message={errorMessage} /> : null}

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
            <a
              className="bouton-auth-principal"
              href="/offres"
              onClick={(event) => {
                event.preventDefault()
                onNavigate('/offres')
              }}
            >
              Consulter les offres de stage
            </a>
            <button
              type="button"
              className="bouton-secondaire-espace"
              onClick={onRefresh}
              disabled={isLoggingOut}
            >
              Actualiser le profil
            </button>
          </div>
        </section>
      </main>
    </div>
  )
}
