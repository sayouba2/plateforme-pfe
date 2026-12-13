import type { ReactNode } from 'react'

interface AuthLayoutProps {
  readonly surtitre: string
  readonly titre: string
  readonly description: string
  readonly onNavigate: (path: string) => void
  readonly headerAction?: {
    readonly label: string
    readonly path: string
  }
  readonly children: ReactNode
}

export function AuthLayout({
  surtitre,
  titre,
  description,
  onNavigate,
  headerAction,
  children,
}: AuthLayoutProps) {
  return (
    <div className="page">
      <header className="entete">
        <a
          className="marque"
          href="/"
          aria-label="Plateforme PFE, retour à l’accueil"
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
        {headerAction ? (
          <a
            className="lien-entete"
            href={headerAction.path}
            onClick={(event) => {
              event.preventDefault()
              onNavigate(headerAction.path)
            }}
          >
            {headerAction.label}
          </a>
        ) : null}
      </header>

      <main className="auth-principal">
        <section className="auth-grille" aria-labelledby="auth-titre">
          <div className="auth-presentation">
            <p className="surtitre">{surtitre}</p>
            <h1 id="auth-titre" className="auth-titre">
              {titre}
            </h1>
            <p className="auth-description">{description}</p>
            <ul className="auth-points">
              <li>Espace réservé aux étudiants de la FST Marrakech (@uca.ac.ma)</li>
              <li>Session sécurisée avec jeton d’accès court conservé en mémoire</li>
              <li>Protection des accès selon votre rôle vérifié côté serveur</li>
            </ul>
          </div>

          <div className="auth-carte">{children}</div>
        </section>
      </main>

      <footer>FST Marrakech · Stages et projets de fin d’études</footer>
    </div>
  )
}
