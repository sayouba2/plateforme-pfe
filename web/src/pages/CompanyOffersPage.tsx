import { useEffect, useState, type MouseEvent } from 'react'
import { CompanyApplicationsPanel } from '../components/company/CompanyApplicationsPanel.tsx'
import { CompanyConventionsPanel } from '../components/company/CompanyConventionsPanel.tsx'
import { COMPANY_SECTIONS, type CompanySectionId } from '../components/company/companySections.ts'
import { CompanyTutorsPanel } from '../components/company/CompanyTutorsPanel.tsx'
import { AppShell } from '../components/layout/AppShell.tsx'
import { AlertBanner } from '../components/ui/AlertBanner.tsx'
import { FilterDisclosure } from '../components/ui/FilterDisclosure.tsx'
import { Icon } from '../components/ui/Icon.tsx'
import { IconButton } from '../components/ui/IconButton.tsx'
import { useAuth } from '../context/useAuth.ts'
import { offerService } from '../services/offerService.ts'
import { ApiClientError } from '../types/auth.ts'
import { OFFER_STATUS_LABELS, type OfferPage, type OfferStatus } from '../types/offer.ts'
import { describeOfferError } from './offerErrors.ts'
import '../components/company/company-workspace.css'

const SECTION_SUBTITLES: Readonly<Record<CompanySectionId, string>> = {
  overview: 'Suivez l’activité de recrutement de votre entreprise.',
  offres: 'Préparez les offres de stage et suivez les candidatures associées.',
  candidatures: 'Examinez les dossiers reçus et suivez leur progression.',
  conventions: 'Suivez les conventions de votre entreprise.',
  tuteurs: 'Gérez les tuteurs et leurs affectations.',
}

const OFFER_BADGES: Readonly<Record<OfferStatus, string>> = {
  DRAFT: 'admin-statut--attente',
  PUBLISHED: 'admin-statut--succes',
  CLOSED: 'company-badge-neutral',
}

const OFFER_STATES = ['PUBLISHED', 'DRAFT', 'CLOSED'] as const

const DATE_FORMAT = new Intl.DateTimeFormat('fr-FR', {
  dateStyle: 'medium',
  timeZone: 'UTC',
})

function formatOfferDeadline(isoDate: string): string {
  const date = new Date(isoDate)
  return Number.isNaN(date.getTime()) ? isoDate : DATE_FORMAT.format(date)
}

interface CompanyOffersPageProps {
  readonly onNavigate: (path: string, options?: { readonly replace?: boolean }) => void
  readonly initialSection?: CompanySectionId
}

export function CompanyOffersPage({ onNavigate, initialSection = 'overview' }: CompanyOffersPageProps) {
  const { user, markSessionExpired } = useAuth()
  const [pageNumber, setPageNumber] = useState(1)
  const [page, setPage] = useState<OfferPage | null>(null)
  const [reloadTick, setReloadTick] = useState(0)
  const [offerSearch, setOfferSearch] = useState('')
  const [offerStatus, setOfferStatus] = useState<OfferStatus | ''>('')
  const [selectedOfferId, setSelectedOfferId] = useState<number | null>(null)
  const [conventionsReloadKey, setConventionsReloadKey] = useState(0)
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
        if (controller.signal.aborted) return
        if (error instanceof ApiClientError && error.status === 401) {
          markSessionExpired()
          onNavigate('/connexion', { replace: true })
          return
        }
        setErrorMessage(describeOfferError(error))
      },
    )
    return () => controller.abort()
  }, [pageNumber, reloadTick, markSessionExpired, onNavigate])

  if (!user) return null

  const activeSection = COMPANY_SECTIONS.find((section) => section.id === initialSection) ?? COMPANY_SECTIONS[0]

  function openSection(id: string) {
    const section = COMPANY_SECTIONS.find((item) => item.id === id)
    if (section) onNavigate(section.path)
  }

  function follow(path: string) {
    return (event: MouseEvent) => {
      if (
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey
      ) {
        return
      }
      event.preventDefault()
      onNavigate(path)
    }
  }

  function openApplicationsForOffer(offerId: number) {
    setSelectedOfferId(offerId)
    openSection('candidatures')
  }

  function changeOfferPage(nextPage: number) {
    setPage(null)
    setErrorMessage(null)
    setPageNumber(nextPage)
  }

  function retryOffers() {
    setErrorMessage(null)
    setReloadTick((tick) => tick + 1)
  }

  const offers = page?.results ?? []
  const byStatus = {
    PUBLISHED: offers.filter((offer) => offer.status === 'PUBLISHED').length,
    DRAFT: offers.filter((offer) => offer.status === 'DRAFT').length,
    CLOSED: offers.filter((offer) => offer.status === 'CLOSED').length,
  }
  const totalApplications = offers.reduce((total, offer) => total + (offer.applications_count ?? 0), 0)
  const search = offerSearch.trim().toLocaleLowerCase('fr-FR')
  const filtersCount = Number(search.length > 0) + Number(offerStatus !== '')
  const matchingOffers = offers.filter((offer) =>
    (!offerStatus || offer.status === offerStatus) &&
    `${offer.title} ${offer.location}`.toLocaleLowerCase('fr-FR').includes(search),
  )
  const deadlines = offers
    .filter((offer) => offer.status === 'PUBLISHED' && offer.application_deadline)
    .toSorted((first, second) => first.application_deadline.localeCompare(second.application_deadline))
    .slice(0, 3)
  const newOfferPath = '/espace-entreprise/offres/nouvelle'
  const pageScope = page && page.count > offers.length ? 'Sur cette page' : 'Toutes vos offres'
  const metrics = [
    { label: 'Total des offres', value: page?.count, hint: 'Tous statuts confondus', icon: 'briefcase' },
    { label: 'Offres publiées', value: page ? byStatus.PUBLISHED : undefined, hint: pageScope, icon: 'check' },
    { label: 'Brouillons', value: page ? byStatus.DRAFT : undefined, hint: pageScope, icon: 'clipboard' },
    { label: 'Candidatures reçues', value: page ? totalApplications : undefined, hint: pageScope, icon: 'users' },
  ] as const

  return (
    <AppShell
      user={user}
      currentPath={activeSection.path}
      title={activeSection.label}
      subtitle={SECTION_SUBTITLES[activeSection.id]}
      onNavigate={onNavigate}
      sections={COMPANY_SECTIONS}
      activeSection={activeSection.id}
      onSectionChange={openSection}
      headerActions={activeSection.id === 'overview' || activeSection.id === 'offres' ? (
        <a
          className="bouton-auth-principal app-header-cta"
          href={newOfferPath}
          onClick={follow(newOfferPath)}
        >
          <Icon name="plus" size={16} /> Nouvelle offre
        </a>
      ) : null}
    >
      <div className="company-workspace">
        {activeSection.id === 'overview' ? (
          <>
            <dl className="company-metrics" aria-label="Indicateurs de recrutement">
              {metrics.map(({ label, value, hint, icon }) => (
                <div className="company-metric" key={label}>
                  <dt>{label} <span className="company-icon-tile"><Icon name={icon} /></span></dt>
                  <dd>
                    <strong>{value ?? '—'}</strong>
                    <span>{hint}</span>
                  </dd>
                </div>
              ))}
            </dl>

            {errorMessage ? (
              <div className="company-retry">
                <AlertBanner variant="error" message={errorMessage} />
                <IconButton
                  icon="refresh"
                  label="Réessayer le chargement des offres"
                  onClick={retryOffers}
                />
              </div>
            ) : null}
            {page ? (
              <div className="company-overview-grid">
                <section className="company-panel company-overview-card" aria-labelledby="company-offer-distribution">
                  <div className="company-panel-head">
                    <div>
                      <h2 id="company-offer-distribution"><Icon name="chart" size={18} /> Publication des offres</h2>
                      <p>{pageScope}</p>
                    </div>
                  </div>
                  <div className="company-offer-distribution" aria-hidden="true">
                    {OFFER_STATES.map((status) =>
                      byStatus[status] > 0 ? (
                        <span key={status} data-status={status} style={{ flexGrow: byStatus[status] }} />
                      ) : null,
                    )}
                  </div>
                  <div className="company-distribution-key">
                    {OFFER_STATES.map((status) => (
                      <button
                        key={status}
                        type="button"
                        data-status={status}
                        disabled={offers.length === 0}
                        aria-label={`${OFFER_STATUS_LABELS[status]} : ${byStatus[status]}. Filtrer mes offres.`}
                        onClick={() => {
                          setOfferStatus(status)
                          setOfferSearch('')
                          openSection('offres')
                        }}
                      >
                        {OFFER_STATUS_LABELS[status]}
                        <strong>{byStatus[status]}</strong>
                      </button>
                    ))}
                  </div>
                </section>

                <section className="company-panel company-overview-card" aria-labelledby="company-offer-deadlines">
                  <div className="company-panel-head">
                    <div>
                      <h2 id="company-offer-deadlines"><Icon name="calendar" size={18} /> Échéances de candidature</h2>
                      <p>{pageScope}</p>
                    </div>
                  </div>
                  {deadlines.length ? (
                    <ul className="company-deadline-list">
                      {deadlines.map((offer) => {
                        const path = `/espace-entreprise/offres/${offer.id}`
                        return (
                          <li key={offer.id}>
                            <a href={path} onClick={follow(path)}>
                              <span>{offer.title}</span>
                              <time dateTime={offer.application_deadline}>{formatOfferDeadline(offer.application_deadline)}</time>
                              <Icon name="chevronRight" size={15} />
                            </a>
                          </li>
                        )
                      })}
                    </ul>
                  ) : (
                    <p className="company-empty-inline">Aucune échéance pour les offres publiées.</p>
                  )}
                </section>
              </div>
            ) : null}
          </>
        ) : null}

        <div id="company-workspace-content">
          {activeSection.id === 'offres' ? (
            <section id="company-offer-list" className="company-panel" aria-labelledby="offres-titre">
              <div className="company-panel-head">
                <div>
                  <h2 id="offres-titre"><Icon name="briefcase" size={20} /> Offres de stage</h2>
                  <p>Consultez vos offres et ouvrez les candidatures associées.</p>
                </div>
                {page ? (
                  <span className="company-panel-count">
                    {page.count} offre{page.count === 1 ? '' : 's'}
                  </span>
                ) : null}
              </div>

              {errorMessage ? (
                <div className="company-retry">
                  <AlertBanner variant="error" message={errorMessage} />
                  <IconButton
                    icon="refresh"
                    label="Réessayer le chargement des offres"
                    onClick={retryOffers}
                  />
                </div>
              ) : null}
              {!page && !errorMessage ? (
                <p className="company-empty" role="status">Chargement des offres…</p>
              ) : null}

              {page && offers.length === 0 ? (
                <div className="company-empty">
                  <span className="company-icon-tile"><Icon name="briefcase" size={22} /></span>
                  <strong>Aucune offre enregistrée</strong>
                  <p>Créez un brouillon pour préparer votre première publication.</p>
                  <a className="bouton-secondaire-espace" href={newOfferPath} onClick={follow(newOfferPath)}>
                    Créer une offre
                  </a>
                </div>
              ) : null}

              {offers.length > 0 ? (
                <FilterDisclosure label="Filtrer mes offres" activeCount={filtersCount}>
                  <div className="company-offers-filters">
                    <label className="company-search" htmlFor="company-offers-search">
                      <Icon name="search" size={17} />
                      <input
                        id="company-offers-search"
                        name="q"
                        type="search"
                        className="champ-input"
                        aria-label="Rechercher par intitulé ou ville parmi les offres affichées"
                        placeholder="Rechercher par intitulé ou ville"
                        value={offerSearch}
                        onChange={(event) => setOfferSearch(event.target.value)}
                      />
                    </label>
                    <select
                      id="company-offers-status"
                      name="status"
                      className="champ-input"
                      aria-label="Statut des offres affichées"
                      value={offerStatus}
                      onChange={(event) => setOfferStatus(event.target.value as OfferStatus | '')}
                    >
                      <option value="">Tous les statuts</option>
                      {OFFER_STATES.map((status) => (
                        <option value={status} key={status}>{OFFER_STATUS_LABELS[status]}</option>
                      ))}
                    </select>
                  </div>
                </FilterDisclosure>
              ) : null}

              {offers.length > 0 && matchingOffers.length === 0 ? (
                <div className="company-empty">
                  <span className="company-icon-tile"><Icon name="search" size={22} /></span>
                  <strong>Aucune offre pour ces filtres sur cette page</strong>
                  <button
                    type="button"
                    className="bouton-secondaire-espace"
                    onClick={() => { setOfferSearch(''); setOfferStatus('') }}
                  >
                    Réinitialiser les filtres
                  </button>
                </div>
              ) : null}

              {matchingOffers.length > 0 ? (
                <div className="table-wrapper company-table-wrap" role="region" aria-labelledby="offres-titre">
                  <table className="admin-table company-table">
                    <thead>
                      <tr>
                        <th scope="col">Offre</th>
                        <th scope="col">Date limite</th>
                        <th scope="col">Statut</th>
                        <th scope="col">Candidatures</th>
                        <th scope="col">Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {matchingOffers.map((offer) => {
                        const path = `/espace-entreprise/offres/${offer.id}`
                        const count = offer.applications_count ?? 0
                        return (
                          <tr key={offer.id}>
                            <th scope="row">
                              <a className="company-row-title" href={path} onClick={follow(path)}>
                                {offer.title}
                              </a>
                              <span className="company-row-meta">
                                <Icon name="pin" size={12} /> {offer.location}
                              </span>
                            </th>
                            <td data-label="Date limite">
                              <time dateTime={offer.application_deadline}>
                                {formatOfferDeadline(offer.application_deadline)}
                              </time>
                            </td>
                            <td data-label="Statut">
                              <span className={`admin-statut ${OFFER_BADGES[offer.status]}`}>
                                {OFFER_STATUS_LABELS[offer.status]}
                              </span>
                            </td>
                            <td data-label="Candidatures">
                              <span className="company-application-count"><Icon name="users" size={14} /> {count}</span>
                            </td>
                            <td data-label="Actions">
                              <div className="table-actions">
                                <IconButton
                                  icon="users"
                                  label={`Voir les candidatures pour ${offer.title}`}
                                  onClick={() => openApplicationsForOffer(offer.id)}
                                />
                                <IconButton
                                  icon={offer.status === 'DRAFT' ? 'edit' : 'chevronRight'}
                                  label={`${offer.status === 'DRAFT' ? 'Modifier' : 'Voir les détails de'} ${offer.title}`}
                                  onClick={() => onNavigate(path)}
                                />
                              </div>
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              ) : null}

              {page && (page.previous || page.next) ? (
                <div className="company-pagination">
                  <span>Page {pageNumber}</span>
                  <div>
                    <IconButton
                      icon="chevronLeft"
                      label="Page précédente"
                      disabled={!page.previous}
                      onClick={() => changeOfferPage(pageNumber - 1)}
                    />
                    <IconButton
                      icon="chevronRight"
                      label="Page suivante"
                      disabled={!page.next}
                      onClick={() => changeOfferPage(pageNumber + 1)}
                    />
                  </div>
                </div>
              ) : null}
            </section>
          ) : null}

          {activeSection.id === 'candidatures' ? (
            page ? (
              <CompanyApplicationsPanel
                offers={offers}
                selectedOfferId={selectedOfferId}
                onSelectOffer={setSelectedOfferId}
                onOpenOffers={() => openSection('offres')}
                onOpenConventions={() => openSection('conventions')}
                onConventionCreated={() => setConventionsReloadKey((key) => key + 1)}
              />
            ) : (
              <section className="company-panel" aria-label="Candidatures">
                {errorMessage ? (
                  <div className="company-retry">
                    <AlertBanner variant="error" message={errorMessage} />
                    <IconButton
                      icon="refresh"
                      label="Réessayer le chargement des offres"
                      onClick={retryOffers}
                    />
                  </div>
                ) : (
                  <p className="company-empty" role="status">Chargement des offres…</p>
                )}
              </section>
            )
          ) : null}

          {activeSection.id === 'conventions' ? (
            <CompanyConventionsPanel
              reloadKey={conventionsReloadKey}
              onOpenApplications={() => openSection('candidatures')}
            />
          ) : null}

          {activeSection.id === 'tuteurs' ? <CompanyTutorsPanel /> : null}
        </div>
      </div>
    </AppShell>
  )
}
