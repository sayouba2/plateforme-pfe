import { useEffect, useState, type FormEvent, type MouseEvent } from 'react'
import { homePathFor } from '../auth/routeGuard.ts'
import { AlertBanner } from '../components/ui/AlertBanner.tsx'
import { useAuth } from '../context/useAuth.ts'
import {
  CATALOG_MAX_QUERY_LENGTH,
  catalogOfferService,
} from '../services/catalogOfferService.ts'
import { ApiClientError, type AuthenticatedUser } from '../types/auth.ts'
import type { CatalogOfferPage } from '../types/offer.ts'
import { describeCatalogError } from './catalogOfferErrors.ts'

const PAGE_SIZE = 20

interface OffersCatalogPageProps {
  readonly user: AuthenticatedUser
  readonly onNavigate: (path: string, options?: { readonly replace?: boolean }) => void
}

interface AppliedSearch {
  readonly q: string
  readonly location: string
  readonly page: number
}

const EMPTY_SEARCH: AppliedSearch = { q: '', location: '', page: 1 }

function formatResultSummary(count: number, search: AppliedSearch): string {
  const hasFilter = Boolean(search.q || search.location)
  if (count === 0) {
    return hasFilter
      ? 'Aucune offre publiée ne correspond à votre recherche.'
      : 'Aucune offre de stage publiée pour le moment.'
  }
  const label = count === 1 ? '1 offre publiée' : `${count} offres publiées`
  if (search.q && search.location) {
    return `${label} pour « ${search.q} » à « ${search.location} ».`
  }
  if (search.q) {
    return `${label} pour « ${search.q} ».`
  }
  if (search.location) {
    return `${label} pour le lieu « ${search.location} ».`
  }
  return `${label} disponible${count > 1 ? 's' : ''}.`
}

interface FetchState {
  readonly key: string
  readonly pageData: CatalogOfferPage | null
  readonly errorMessage: string | null
}

function searchKey(search: AppliedSearch): string {
  return `${search.q}\u0000${search.location}\u0000${search.page}`
}

export function OffersCatalogPage({ user, onNavigate }: OffersCatalogPageProps) {
  const { logout } = useAuth()
  const [queryInput, setQueryInput] = useState('')
  const [locationInput, setLocationInput] = useState('')
  const [appliedSearch, setAppliedSearch] = useState<AppliedSearch>(EMPTY_SEARCH)
  const [fetchState, setFetchState] = useState<FetchState>({
    key: '',
    pageData: null,
    errorMessage: null,
  })
  const [logoutError, setLogoutError] = useState<string | null>(null)
  const [isLoggingOut, setIsLoggingOut] = useState(false)

  const currentKey = searchKey(appliedSearch)
  const isLoading = fetchState.key !== currentKey
  const pageData = isLoading ? null : fetchState.pageData
  const errorMessage = logoutError ?? (isLoading ? null : fetchState.errorMessage)

  useEffect(() => {
    document.title = 'Catalogue des offres · Plateforme PFE'
    return () => {
      document.title = 'Plateforme PFE · Stages et projets de fin d’études'
    }
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    const key = searchKey(appliedSearch)

    catalogOfferService
      .list(
        {
          q: appliedSearch.q,
          location: appliedSearch.location,
          page: appliedSearch.page,
        },
        controller.signal,
      )
      .then(
        (result) => {
          if (controller.signal.aborted) return
          setFetchState({ key, pageData: result, errorMessage: null })
        },
        (error: unknown) => {
          if (controller.signal.aborted) return
          if (error instanceof ApiClientError && error.status === 401) {
            onNavigate('/connexion', { replace: true })
            return
          }
          setFetchState({ key, pageData: null, errorMessage: describeCatalogError(error) })
        },
      )

    return () => controller.abort()
  }, [appliedSearch, onNavigate])

  function follow(path: string) {
    return (event: MouseEvent) => {
      event.preventDefault()
      onNavigate(path)
    }
  }

  function handleSearchSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setAppliedSearch({
      q: queryInput.trim().slice(0, CATALOG_MAX_QUERY_LENGTH),
      location: locationInput.trim().slice(0, CATALOG_MAX_QUERY_LENGTH),
      page: 1,
    })
  }

  function handleReset() {
    setQueryInput('')
    setLocationInput('')
    setAppliedSearch(EMPTY_SEARCH)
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

  const spacePath = homePathFor(user.role)
  const totalPages = pageData ? Math.max(1, Math.ceil(pageData.count / PAGE_SIZE)) : 1
  const hasFilters = Boolean(
    queryInput.trim() || locationInput.trim() || appliedSearch.q || appliedSearch.location,
  )

  return (
    <div className="espace-ecran admin-ecran">
      <div className="admin-conteneur">
        <header className="admin-entete">
          <div>
            <nav className="catalogue-fil-ariane" aria-label="Navigation principale">
              <a className="lien-texte" href="/" onClick={follow('/')}>
                Accueil
              </a>
              <span aria-hidden="true">·</span>
              <a className="lien-texte" href={spacePath} onClick={follow(spacePath)}>
                Mon espace
              </a>
            </nav>
            <h1 className="espace-titre admin-titre">Catalogue des offres de stage</h1>
            <p className="espace-sous-titre admin-sous-titre">
              Consultez les offres publiées par des entreprises validées et filtrez par mots-clés ou
              par lieu.
            </p>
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
          <search>
            <form
              className="catalogue-recherche"
              action="/offres"
              method="GET"
              aria-label="Rechercher des offres de stage"
              onSubmit={handleSearchSubmit}
            >
              <div className="champ">
                <label className="champ-label" htmlFor="catalogue-q">
                  Mots-clés
                </label>
                <input
                  id="catalogue-q"
                  name="q"
                  type="search"
                  className="champ-input"
                  maxLength={CATALOG_MAX_QUERY_LENGTH}
                  enterKeyHint="search"
                  autoCorrect="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  placeholder="Ex. Django, cybersécurité, data…"
                  value={queryInput}
                  onChange={(event) => setQueryInput(event.target.value)}
                />
              </div>

              <div className="champ">
                <label className="champ-label" htmlFor="catalogue-location">
                  Lieu
                </label>
                <input
                  id="catalogue-location"
                  name="location"
                  type="text"
                  className="champ-input"
                  maxLength={CATALOG_MAX_QUERY_LENGTH}
                  enterKeyHint="search"
                  autoCorrect="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  placeholder="Ex. Marrakech"
                  value={locationInput}
                  onChange={(event) => setLocationInput(event.target.value)}
                />
              </div>

              <div className="catalogue-recherche-actions">
                <button type="submit" className="bouton-auth-principal">
                  Rechercher
                </button>
                {hasFilters ? (
                  <button
                    type="button"
                    className="bouton-secondaire-espace"
                    onClick={handleReset}
                  >
                    Réinitialiser
                  </button>
                ) : null}
              </div>
            </form>
          </search>

          {errorMessage ? <AlertBanner variant="error" message={errorMessage} /> : null}

          {isLoading ? (
            <p className="catalogue-chargement">Chargement des offres publiées…</p>
          ) : null}

          {!isLoading && pageData ? (
            <>
              <p className="catalogue-resume" role="status" aria-live="polite">
                {formatResultSummary(pageData.count, appliedSearch)}
              </p>

              {pageData.results.length > 0 ? (
                <ul className="catalogue-grille">
                  {pageData.results.map((offer) => {
                    const detailPath = `/offres/${offer.id}`
                    return (
                      <li key={offer.id}>
                        <article className="catalogue-carte">
                          <div className="catalogue-carte-entete">
                            <h2 className="catalogue-carte-titre">
                              <a
                                className="lien-texte"
                                href={detailPath}
                                onClick={follow(detailPath)}
                              >
                                {offer.title}
                              </a>
                            </h2>
                            <p className="catalogue-carte-entreprise">
                              {offer.company_name}
                              {offer.company_sector ? ` · ${offer.company_sector}` : ''}
                            </p>
                          </div>

                          <dl className="catalogue-carte-meta">
                            <div>
                              <dt>Lieu</dt>
                              <dd>{offer.location}</dd>
                            </div>
                            <div>
                              <dt>Début</dt>
                              <dd>{offer.start_date}</dd>
                            </div>
                            <div>
                              <dt>Date limite</dt>
                              <dd>{offer.application_deadline}</dd>
                            </div>
                          </dl>

                          {offer.skills ? (
                            <p className="catalogue-carte-competences">
                              <strong>Compétences :</strong> {offer.skills}
                            </p>
                          ) : null}

                          <div className="catalogue-carte-actions">
                            <a
                              className="bouton-secondaire-espace catalogue-lien-detail"
                              href={detailPath}
                              onClick={follow(detailPath)}
                            >
                              Voir le détail
                              <span className="sr-only"> de {offer.title}</span>
                            </a>
                          </div>
                        </article>
                      </li>
                    )
                  })}
                </ul>
              ) : null}

              {pageData.previous || pageData.next ? (
                <nav className="catalogue-pagination" aria-label="Pagination du catalogue">
                  <button
                    type="button"
                    className="bouton-secondaire-espace"
                    disabled={!pageData.previous}
                    onClick={() =>
                      setAppliedSearch((current) => ({ ...current, page: current.page - 1 }))
                    }
                  >
                    Précédent
                  </button>
                  <span className="catalogue-page-indicateur">
                    Page {appliedSearch.page} sur {totalPages}
                  </span>
                  <button
                    type="button"
                    className="bouton-secondaire-espace"
                    disabled={!pageData.next}
                    onClick={() =>
                      setAppliedSearch((current) => ({ ...current, page: current.page + 1 }))
                    }
                  >
                    Suivant
                  </button>
                </nav>
              ) : null}
            </>
          ) : null}
        </main>
      </div>
    </div>
  )
}
