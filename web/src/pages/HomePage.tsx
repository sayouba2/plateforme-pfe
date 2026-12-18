import { homePathFor } from '../auth/routeGuard.ts'
import { useAuth } from '../context/useAuth.ts'

const etapes = [
  {
    numero: '01',
    titre: 'Trouver son stage',
    description: 'Des offres aux candidatures, préparez votre prochaine expérience.',
  },
  {
    numero: '02',
    titre: 'Préparer sa convention',
    description: 'Un parcours partagé avec votre entreprise et votre établissement.',
  },
  {
    numero: '03',
    titre: 'Avancer ensemble',
    description: 'Gardez le lien avec vos encadrants tout au long de votre stage.',
  },
]

interface HomePageProps {
  readonly onNavigate: (path: string) => void
}

export function HomePage({ onNavigate }: HomePageProps) {
  const { status, user } = useAuth()
  const spacePath = user ? homePathFor(user.role) : '/espace-etudiant'
  const isAuthenticated = status === 'authenticated'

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
        <nav className="liens-entete" aria-label="Compte">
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
                {user?.role === 'administrateur'
                  ? 'Espace administration'
                  : user?.role === 'responsable_entreprise'
                    ? 'Espace entreprise'
                    : 'Espace étudiant'}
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
                Inscrire une entreprise
              </a>
              <a
                className="bouton"
                href="/inscription"
                onClick={(event) => {
                  event.preventDefault()
                  onNavigate('/inscription')
                }}
              >
                S’inscrire
              </a>
            </>
          )}
        </nav>
      </header>
      <main id="accueil">
        <section className="introduction" aria-labelledby="titre">
          <p className="surtitre">Stages · Projets de fin d’études</p>
          <h1 id="titre">
            Votre stage,
            <br />
            <span>un parcours accompagné.</span>
          </h1>
          <p className="description">
            Un espace commun pour les étudiants, les entreprises et les encadrants. De la première
            candidature à l’évaluation finale.
          </p>
          <p className="information">Votre espace de gestion des stages est en préparation.</p>
        </section>
        <section aria-labelledby="parcours">
          <h2 id="parcours" className="titre-parcours">
            Chaque étape compte.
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
      <footer>FST Marrakech · Stages et projets de fin d’études</footer>
    </div>
  )
}
