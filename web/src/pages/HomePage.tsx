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
  const { status } = useAuth()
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
        <nav className="nav-actions" aria-label="Navigation principale">
          {isAuthenticated ? (
            <a
              className="bouton-entete"
              href="/espace-etudiant"
              onClick={(event) => {
                event.preventDefault()
                onNavigate('/espace-etudiant')
              }}
            >
              Mon espace étudiant
            </a>
          ) : (
            <>
              <a
                className="lien-entete"
                href="/register"
                onClick={(event) => {
                  event.preventDefault()
                  onNavigate('/register')
                }}
              >
                Créer un compte
              </a>
              <a
                className="bouton-entete"
                href="/login"
                onClick={(event) => {
                  event.preventDefault()
                  onNavigate('/login')
                }}
              >
                Se connecter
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
          <div className="actions-accueil">
            {isAuthenticated ? (
              <a
                className="bouton-principal bouton-lien"
                href="/espace-etudiant"
                onClick={(event) => {
                  event.preventDefault()
                  onNavigate('/espace-etudiant')
                }}
              >
                Accéder à mon espace étudiant
              </a>
            ) : (
              <>
                <a
                  className="bouton-principal bouton-lien"
                  href="/login"
                  onClick={(event) => {
                    event.preventDefault()
                    onNavigate('/login')
                  }}
                >
                  Se connecter
                </a>
                <a
                  className="bouton-secondaire bouton-lien"
                  href="/register"
                  onClick={(event) => {
                    event.preventDefault()
                    onNavigate('/register')
                  }}
                >
                  Inscription étudiant
                </a>
              </>
            )}
          </div>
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
