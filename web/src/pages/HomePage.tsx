import { homePathFor } from '../auth/routeGuard.ts'
import { useAuth } from '../context/useAuth.ts'
import { ROLE_LABELS } from '../types/auth.ts'

const etapes = [
  {
    numero: '01',
    titre: 'Offres & Recrutement',
    description:
      'Les entreprises validées publient leurs offres, analysent les candidatures avec assistance IA et pilotent chaque étape jusqu’à l’acceptation.',
  },
  {
    numero: '02',
    titre: 'Conventions & Affectation',
    description:
      'Chaque candidature acceptée génère une convention approuvée par l’entreprise, validée par la faculté et associée à un encadrant et un tuteur.',
  },
  {
    numero: '03',
    titre: 'Suivi & Évaluation',
    description:
      'Dépôt sécurisé des rapports d’avancement et final, commentaires des encadrants, évaluation croisée et assistant réglementaire.',
  },
]

interface HomePageProps {
  readonly onNavigate: (path: string) => void
}

export function HomePage({ onNavigate }: HomePageProps) {
  const { status, user } = useAuth()
  const spacePath = user ? homePathFor(user.role) : '/espace-etudiant'
  const isAuthenticated = status === 'authenticated' && user !== null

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
            <strong>Plateforme Stages PFE</strong>
            <small>FST Marrakech</small>
          </span>
        </a>
        <nav className="liens-entete" aria-label="Navigation d’accueil">
          {isAuthenticated ? (
            <>
              <a
                href="/offres"
                onClick={(event) => {
                  event.preventDefault()
                  onNavigate('/offres')
                }}
              >
                Catalogue des offres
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
      </header>

      <main id="accueil">
        <section className="introduction" aria-labelledby="titre">
          <p className="surtitre">Faculté des Sciences et Techniques · Marrakech</p>
          <h1 id="titre">
            Pilotez vos stages PFE,
            <br />
            <span>de la candidature à la soutenance.</span>
          </h1>
          <p className="description">
            La plateforme officielle qui relie étudiants, entreprises partenaires, tuteurs,
            encadrants académiques et administration dans un parcours unifié, tracé et sécurisé.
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

        <section aria-labelledby="parcours">
          <h2 id="parcours" className="titre-parcours">
            Un cycle complet, transparent pour chaque acteur.
          </h2>
          <ol className="etapes">
            {etapes.map((etape) => (
              <li key={etape.numero}>
                <span className="numero" aria-hidden="true">
                  {etape.numero}
                </span>
                <h3>{etape.titre}</h3>
                <p>{etape.description}</p>
              </li>
            ))}
          </ol>
        </section>
      </main>
      <footer>FST Marrakech · Plateforme officielle de gestion des stages et PFE</footer>
    </div>
  )
}
