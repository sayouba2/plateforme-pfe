import { homePathFor } from '../auth/routeGuard.ts'
import { ThemeControl } from '../components/ui/ThemeControl.tsx'
import { useAuth } from '../context/useAuth.ts'
import { ROLE_LABELS } from '../types/auth.ts'

const etapes = [
  {
    titre: 'Offres et candidatures',
    description:
      'Explorez les offres de stage, déposez votre CV et suivez vos candidatures.',
  },
  {
    titre: 'Conventions et affectations',
    description:
      'L’entreprise approuve la convention, puis la faculté la valide et affecte un encadrant.',
  },
  {
    titre: 'Suivi et évaluation',
    description:
      'Déposez vos rapports, retrouvez les retours de vos encadrants et consultez votre évaluation.',
  },
]

interface HomePageProps {
  readonly onNavigate: (path: string) => void
}

export function HomePage({ onNavigate }: HomePageProps) {
  const { status, user } = useAuth()
  const spacePath = user ? homePathFor(user.role) : '/espace-etudiant'
  const isAuthenticated = status === 'authenticated' && user !== null
  const isCompany = user?.role === 'responsable_entreprise'
  const offersPath = isCompany ? '/espace-entreprise/offres' : '/offres'

  return (
    <div className="page">
      <header className="entete">
        <a
          className="marque"
          href="/"
          aria-label="Plateforme Stages PFE, accueil"
          onClick={(event) => {
            event.preventDefault()
            onNavigate('/')
          }}
        >
          <span className="monogramme" aria-hidden="true">
            P
          </span>
          <span className="app-brand-texte">
            <strong>Stages PFE</strong>
            <small>FST Marrakech</small>
          </span>
        </a>
        <div className="accueil-entete-actions">
          <nav className="liens-entete" aria-label="Navigation d’accueil">
            {isAuthenticated ? (
              <>
                <a
                  href={offersPath}
                  onClick={(event) => {
                    event.preventDefault()
                    onNavigate(offersPath)
                  }}
                >
                  {isCompany ? 'Mes offres' : 'Catalogue des offres'}
                </a>
                <a
                  className="bouton"
                  href={spacePath}
                  onClick={(event) => {
                    event.preventDefault()
                    onNavigate(spacePath)
                  }}
                >
                  Accéder à mon espace ({ROLE_LABELS[user.role]})
                </a>
              </>
            ) : (
              <>
                <a
                  href="/connexion"
                  onClick={(event) => {
                    event.preventDefault()
                    onNavigate('/connexion')
                  }}
                >
                  Se connecter
                </a>
                <a
                  href="/inscription-entreprise"
                  onClick={(event) => {
                    event.preventDefault()
                    onNavigate('/inscription-entreprise')
                  }}
                >
                  Espace entreprise
                </a>
                <a
                  className="bouton"
                  href="/inscription"
                  onClick={(event) => {
                    event.preventDefault()
                    onNavigate('/inscription')
                  }}
                >
                  Inscription étudiant
                </a>
              </>
            )}
          </nav>
          <ThemeControl />
        </div>
      </header>

      <main id="accueil" className="accueil-contenu">
        <section className="introduction" aria-labelledby="titre">
          <h1 id="titre">Votre stage PFE, de la candidature à l’évaluation</h1>
          <p className="description">
            Trouvez une offre, suivez votre convention et consultez les retours sur vos rapports.
            La plateforme réunit les étudiants, les entreprises partenaires et la faculté.
          </p>
          <div className="hero-actions">
            {isAuthenticated ? (
              <a
                className="bouton"
                href={spacePath}
                onClick={(event) => {
                  event.preventDefault()
                  onNavigate(spacePath)
                }}
              >
                Ouvrir mon espace
              </a>
            ) : (
              <>
                <a
                  className="bouton"
                  href="/connexion"
                  onClick={(event) => {
                    event.preventDefault()
                    onNavigate('/connexion')
                  }}
                >
                  Se connecter
                </a>
                <a
                  className="bouton-secondaire-espace"
                  href="/inscription-entreprise"
                  onClick={(event) => {
                    event.preventDefault()
                    onNavigate('/inscription-entreprise')
                  }}
                >
                  Inscrire une entreprise partenaire
                </a>
              </>
            )}
          </div>
        </section>

        <section className="parcours-carte" aria-labelledby="parcours">
          <h2 id="parcours" className="titre-parcours">Parcours du stage</h2>
          <ol className="etapes">
            {etapes.map((etape) => (
              <li key={etape.titre}>
                <h3>{etape.titre}</h3>
                <p>{etape.description}</p>
              </li>
            ))}
          </ol>
        </section>
      </main>
      <footer className="accueil-pied">Faculté des Sciences et Techniques de Marrakech</footer>
    </div>
  )
}
