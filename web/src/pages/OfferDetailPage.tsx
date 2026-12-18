import { useEffect, useState, type MouseEvent } from 'react'
import { CatalogOfferDetailContent } from '../components/offers/catalogOfferContent.ts'
import { AlertBanner } from '../components/ui/AlertBanner.tsx'
import { useAuth } from '../context/useAuth.ts'
import { catalogOfferService } from '../services/catalogOfferService.ts'
import { ApiClientError } from '../types/auth.ts'
import type { CatalogOffer } from '../types/offer.ts'
import { describeCatalogError } from './catalogOfferErrors.ts'

interface OfferDetailPageProps {
  readonly offerId: number
  readonly onNavigate: (path: string, options?: { readonly replace?: boolean }) => void
}

interface DetailFetchState {
  readonly offerId: number | null
  readonly offer: CatalogOffer | null
  readonly errorMessage: string | null
}

export function OfferDetailPage({ offerId, onNavigate }: OfferDetailPageProps) {
  const { logout } = useAuth()
  const [detailState, setDetailState] = useState<DetailFetchState>({
    offerId: null,
    offer: null,
    errorMessage: null,
  })
  const [logoutError, setLogoutError] = useState<string | null>(null)
  const [isLoggingOut, setIsLoggingOut] = useState(false)

  const isLoading = detailState.offerId !== offerId
  const offer = isLoading ? null : detailState.offer
  const errorMessage = logoutError ?? (isLoading ? null : detailState.errorMessage)

  useEffect(() => {
    const controller = new AbortController()

    catalogOfferService.get(offerId, controller.signal).then(
      (result) => {
        if (controller.signal.aborted) return
        setDetailState({ offerId, offer: result, errorMessage: null })
        document.title = `${result.title} · Plateforme PFE`
      },
      (error: unknown) => {
        if (controller.signal.aborted) return
        if (error instanceof ApiClientError && error.status === 401) {
          onNavigate('/connexion', { replace: true })
          return
        }
        setDetailState({ offerId, offer: null, errorMessage: describeCatalogError(error) })
        document.title = 'Offre introuvable · Plateforme PFE'
      },
    )

    return () => {
      controller.abort()
      document.title = 'Plateforme PFE · Stages et projets de fin d’études'
    }
  }, [offerId, onNavigate])

  function follow(path: string) {
    return (event: MouseEvent) => {
      event.preventDefault()
      onNavigate(path)
    }
  }

  async function handleLogout() {
    if (isLoggingOut) return
    setIsLoggingOut(true)
    try {
      await logout()
      onNavigate('/connexion', { replace: true })
    } catch (error) {
      setLogoutError(describeCatalogError(error))
    } finally {
      setIsLoggingOut(false)
    }
  }

  return (
    <div className="espace-ecran admin-ecran">
      <div className="admin-conteneur">
        <header className="admin-entete">
          <div>
            <nav className="catalogue-fil-ariane" aria-label="Retour au catalogue">
              <a className="lien-texte" href="/offres" onClick={follow('/offres')}>
                ← Retour au catalogue des offres
              </a>
            </nav>
            <h1 className="espace-titre admin-titre">
              {offer ? offer.title : isLoading ? 'Chargement de l’offre…' : 'Offre indisponible'}
            </h1>
            {offer ? (
              <p className="espace-sous-titre admin-sous-titre">
                {offer.company_name} · {offer.location}
              </p>
            ) : null}
          </div>
          <div className="admin-entete-actions">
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

        <main className="admin-carte">
          {errorMessage ? (
            <>
              <AlertBanner variant="error" message={errorMessage} />
              <div className="catalogue-carte-actions">
                <a
                  className="bouton-secondaire-espace catalogue-lien-detail"
                  href="/offres"
                  onClick={follow('/offres')}
                >
                  Revenir au catalogue des offres
                </a>
              </div>
            </>
          ) : null}

          {isLoading ? <p className="catalogue-chargement">Chargement du détail…</p> : null}

          {!isLoading && offer ? <CatalogOfferDetailContent offer={offer} /> : null}
        </main>
      </div>
    </div>
  )
}
