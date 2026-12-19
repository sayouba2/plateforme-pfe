import { useEffect, useState, type FormEvent, type MouseEvent } from 'react'
import { AppShell } from '../components/layout/AppShell.tsx'
import { CompanyMark } from '../components/offers/CompanyMark.tsx'
import { AlertBanner } from '../components/ui/AlertBanner.tsx'
import { EmptyState } from '../components/ui/EmptyState.tsx'
import { FilterDisclosure } from '../components/ui/FilterDisclosure.tsx'
import { Icon } from '../components/ui/Icon.tsx'
import { IconButton } from '../components/ui/IconButton.tsx'
import { MARQUE, TITRE_SITE } from '../config/brand.ts'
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
  const { markSessionExpired } = useAuth()
  const [queryInput, setQueryInput] = useState('')
  const [locationInput, setLocationInput] = useState('')
  const [appliedSearch, setAppliedSearch] = useState<AppliedSearch>(EMPTY_SEARCH)
  const [fetchState, setFetchState] = useState<FetchState>({
    key: '',
    pageData: null,
    errorMessage: null,
  })

  const currentKey = searchKey(appliedSearch)
  const isLoading = fetchState.key !== currentKey
  const pageData = isLoading ? null : fetchState.pageData
  const errorMessage = isLoading ? null : fetchState.errorMessage

  useEffect(() => {
    document.title = `Catalogue des offres · ${MARQUE}`
    return () => {
      document.title = TITRE_SITE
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
            markSessionExpired()
            onNavigate('/connexion', { replace: true })
            return
          }
          setFetchState({ key, pageData: null, errorMessage: describeCatalogError(error) })
        },
      )

    return () => controller.abort()
  }, [appliedSearch, markSessionExpired, onNavigate])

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

  const totalPages = pageData ? Math.max(1, Math.ceil(pageData.count / PAGE_SIZE)) : 1
  const activeFilterCount = Number(Boolean(appliedSearch.q)) + Number(Boolean(appliedSearch.location))
  const hasFilters = Boolean(
    queryInput.trim() || locationInput.trim() || appliedSearch.q || appliedSearch.location,
  )

  return (
    <AppShell
      user={user}
      currentPath="/offres"
      title={user.role === 'administrateur' ? 'Catalogue des offres de stage' : 'Offres de stage'}
      subtitle="Parcourez les offres publiées par nos entreprises partenaires validées et filtrez par mots-clés ou lieu."
      onNavigate={onNavigate}
    >
      <FilterDisclosure label="Filtrer les offres" activeCount={activeFilterCount}>
      <search className="offer-search">
        <form
          className="catalogue-recherche"
          action="/offres"
          method="GET"
          aria-label="Rechercher des offres de stage"
          onSubmit={handleSearchSubmit}
        >
          <div className="champ">
            <label className="champ-label" htmlFor="catalogue-q">Mots-clés</label>
            <div className="field-with-icon">
              <Icon name="search" />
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
          </div>

          <div className="champ">
            <label className="champ-label" htmlFor="catalogue-location">Lieu</label>
            <div className="field-with-icon">
              <Icon name="pin" />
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
          </div>

          <div className="catalogue-recherche-actions">
            <button type="submit" className="bouton-auth-principal">Rechercher</button>
            {hasFilters && <IconButton icon="refresh" label="Effacer les filtres" onClick={handleReset} />}
          </div>
        </form>
      </search>
      </FilterDisclosure>

      {errorMessage && <AlertBanner variant="error" message={errorMessage} />}

      <section className="offer-results" aria-labelledby="offer-results-title">
        <header className="offer-results-heading">
          <h2 id="offer-results-title">Offres publiées</h2>
          <p className="catalogue-resume" role="status">
            {isLoading ? 'Chargement…' : pageData ? formatResultSummary(pageData.count, appliedSearch) : ''}
          </p>
        </header>
        {isLoading && (
          <div className="catalogue-grille" aria-hidden="true">
            {[1, 2, 3].map((item) => (
              <div className="catalogue-carte offer-card-skeleton" key={item}>
                <span /><span /><span />
              </div>
            ))}
          </div>
        )}

        {pageData && (pageData.results.length > 0 ? (
          <ul className="catalogue-grille">
            {pageData.results.map((offer) => {
              const detailPath = `/offres/${offer.id}`
              return (
                <li key={offer.id}>
                  <article className="catalogue-carte offer-result-card">
                    <div className="offer-card-company">
                      <CompanyMark name={offer.company_name} />
                      <div>
                        <p>{offer.company_name}</p>
                        {offer.company_sector && <small>{offer.company_sector}</small>}
                      </div>
                    </div>
                    <h3 className="catalogue-carte-titre">
                      <a href={detailPath} onClick={follow(detailPath)}>{offer.title}</a>
                    </h3>
                    <p className="offer-card-description">{offer.description}</p>
                    <dl className="offer-card-meta">
                      <div>
                        <dt><Icon name="pin" size={15} /><span className="sr-only">Lieu</span></dt>
                        <dd>{offer.location}</dd>
                      </div>
                      <div>
                        <dt><Icon name="calendar" size={15} /> Début</dt>
                        <dd><time dateTime={offer.start_date}>{offer.start_date}</time></dd>
                      </div>
                    </dl>
                    {offer.skills && <p className="offer-card-skills">{offer.skills}</p>}
                    <footer className="offer-card-footer">
                      <span>Jusqu’au <time dateTime={offer.application_deadline}>{offer.application_deadline}</time></span>
                      <a href={detailPath} onClick={follow(detailPath)}>
                        Voir l’offre <span className="sr-only">{offer.title}</span>
                        <Icon name="arrowRight" size={16} />
                      </a>
                    </footer>
                  </article>
                </li>
              )
            })}
          </ul>
        ) : (
          <EmptyState
            icon="search"
            title={hasFilters ? 'Aucune offre correspondante' : 'Aucune offre publiée'}
            action={hasFilters && (
              <button type="button" className="bouton-secondaire-espace" onClick={handleReset}>
                Effacer les filtres
              </button>
            )}
          >
            {hasFilters ? 'Essayez un autre mot-clé ou un autre lieu.' : 'Les prochaines offres apparaîtront ici.'}
          </EmptyState>
        ))}

        {pageData && (pageData.previous || pageData.next) && (
          <nav className="catalogue-pagination" aria-label="Pagination du catalogue">
            <IconButton
              icon="chevronLeft"
              label="Page précédente"
              disabled={!pageData.previous}
              onClick={() => setAppliedSearch((current) => ({ ...current, page: current.page - 1 }))}
            />
            <span className="catalogue-page-indicateur">Page {appliedSearch.page} sur {totalPages}</span>
            <IconButton
              icon="chevronRight"
              label="Page suivante"
              disabled={!pageData.next}
              onClick={() => setAppliedSearch((current) => ({ ...current, page: current.page + 1 }))}
            />
          </nav>
        )}
      </section>
    </AppShell>
  )
}
