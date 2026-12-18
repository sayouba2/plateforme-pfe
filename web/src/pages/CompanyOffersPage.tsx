import { useEffect, useState, type MouseEvent } from 'react'
import { AlertBanner } from '../components/ui/AlertBanner.tsx'
import { useAuth } from '../context/useAuth.ts'
import { offerService } from '../services/offerService.ts'
import { OFFER_STATUS_LABELS, type OfferPage } from '../types/offer.ts'
import { describeOfferError } from './offerErrors.ts'

interface CompanyOffersPageProps {
  readonly onNavigate: (path: string, options?: { readonly replace?: boolean }) => void
}

export function CompanyOffersPage({ onNavigate }: CompanyOffersPageProps) {
  const { logout } = useAuth()
  const [pageNumber, setPageNumber] = useState(1)
  const [page, setPage] = useState<OfferPage | null>(null)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)

  useEffect(() => {
    const controller = new AbortController()
    offerService.list(pageNumber, controller.signal).then(
      (result) => {
        if (controller.signal.aborted) return
        setPage(result)
        setErrorMessage(null)
      },
      (error: unknown) => {
        if (!controller.signal.aborted) setErrorMessage(describeOfferError(error))
      },
    )
    return () => controller.abort()
  }, [pageNumber])

  function follow(path: string) {
    return (event: MouseEvent) => {
      event.preventDefault()
      onNavigate(path)
    }
  }

  async function handleLogout() {
    try {
      await logout()
      onNavigate('/connexion', { replace: true })
    } catch (error) {
      setErrorMessage(describeOfferError(error))
    }
  }

  const newOfferPath = '/espace-entreprise/offres/nouvelle'

  return (
    <div className="espace-ecran">
      <main className="espace-centreur">
        <section className="espace-carte" aria-labelledby="offres-titre">
          <div className="espace-barre-haut">
            <nav className="catalogue-fil-ariane" aria-label="Navigation entreprise">
              <a className="lien-texte" href="/" onClick={follow('/')}>
                Accueil
              </a>
              <span aria-hidden="true">·</span>
              <a className="lien-texte" href="/offres" onClick={follow('/offres')}>
                Catalogue des offres
              </a>
            </nav>
            <button type="button" className="bouton-secondaire-espace" onClick={handleLogout}>
              Se déconnecter
            </button>
          </div>
          <h1 id="offres-titre" className="espace-titre">
            Mes offres de stage
          </h1>

          {errorMessage ? <AlertBanner variant="error" message={errorMessage} /> : null}
          {!page && !errorMessage ? <AlertBanner variant="info" message="Chargement…" /> : null}

          {page ? (
            <>
              <div className="espace-actions">
                <a
                  className="bouton-auth-principal"
                  href={newOfferPath}
                  onClick={follow(newOfferPath)}
                >
                  Nouvelle offre
                </a>
              </div>
              {page.results.length === 0 ? (
                <p className="espace-sous-titre">Aucune offre pour le moment.</p>
              ) : (
                <ul className="offres-liste">
                  {page.results.map((offer) => {
                    const path = `/espace-entreprise/offres/${offer.id}`
                    const badgeClass =
                      offer.status === 'PUBLISHED'
                        ? 'admin-statut--succes'
                        : offer.status === 'CLOSED'
                          ? 'admin-statut--refus'
                          : 'admin-statut--attente'
                    return (
                      <li key={offer.id}>
                        <a className="lien-texte" href={path} onClick={follow(path)}>
                          {offer.title}
                        </a>
                        <span className="offres-liste-meta">
                          <span>{offer.location}</span>
                          <span className={`admin-statut ${badgeClass}`}>
                            {OFFER_STATUS_LABELS[offer.status]}
                          </span>
                        </span>
                      </li>
                    )
                  })}
                </ul>
              )}
              {page.previous || page.next ? (
                <div className="espace-actions">
                  <button
                    type="button"
                    className="bouton-secondaire-espace"
                    disabled={!page.previous}
                    onClick={() => setPageNumber((current) => current - 1)}
                  >
                    Précédent
                  </button>
                  <button
                    type="button"
                    className="bouton-secondaire-espace"
                    disabled={!page.next}
                    onClick={() => setPageNumber((current) => current + 1)}
                  >
                    Suivant
                  </button>
                </div>
              ) : null}
            </>
          ) : null}
        </section>
      </main>
    </div>
  )
}
