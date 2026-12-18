import { useEffect, useState, type MouseEvent } from 'react'
import { CompanyApplicationsPanel } from '../components/company/CompanyApplicationsPanel.tsx'
import { CompanyConventionsPanel } from '../components/company/CompanyConventionsPanel.tsx'
import { CompanyTutorsPanel } from '../components/company/CompanyTutorsPanel.tsx'
import { AppShell } from '../components/layout/AppShell.tsx'
import { AlertBanner } from '../components/ui/AlertBanner.tsx'
import { useAuth } from '../context/useAuth.ts'
import { offerService } from '../services/offerService.ts'
import { OFFER_STATUS_LABELS, type OfferPage } from '../types/offer.ts'
import { describeOfferError } from './offerErrors.ts'

type CompanyTab = 'offres' | 'candidatures' | 'conventions' | 'tuteurs'

interface CompanyOffersPageProps {
  readonly onNavigate: (path: string, options?: { readonly replace?: boolean }) => void
}

export function CompanyOffersPage({ onNavigate }: CompanyOffersPageProps) {
  const { user } = useAuth()
  const [activeTab, setActiveTab] = useState<CompanyTab>('offres')
  const [pageNumber, setPageNumber] = useState(1)
  const [page, setPage] = useState<OfferPage | null>(null)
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
        if (!controller.signal.aborted) setErrorMessage(describeOfferError(error))
      },
    )
    return () => controller.abort()
  }, [pageNumber])

  if (!user) return null

  function follow(path: string) {
    return (event: MouseEvent) => {
      event.preventDefault()
      onNavigate(path)
    }
  }

  function openApplicationsForOffer(offerId: number) {
    setSelectedOfferId(offerId)
    setActiveTab('candidatures')
  }

  const offers = page?.results ?? []
  const totalApplications = offers.reduce((acc, o) => acc + (o.applications_count ?? 0), 0)
  const newOfferPath = '/espace-entreprise/offres/nouvelle'

  return (
    <AppShell
      user={user}
      currentPath="/espace-entreprise"
      title="Espace recrutement entreprise"
      subtitle="Publiez vos offres, analysez les candidatures avec OpenAI, pilotez les étapes et gérez vos conventions et tuteurs."
      onNavigate={onNavigate}
      headerActions={
        <a
          className="bouton-auth-principal app-header-cta"
          href={newOfferPath}
          onClick={follow(newOfferPath)}
        >
          + Nouvelle offre
        </a>
      }
    >
      <div className="kpi-grid" aria-label="Indicateurs de recrutement">
        <div className="kpi-card">
          <span className="kpi-label">Offres publiées</span>
          <strong className="kpi-value">
            {offers.filter((o) => o.status === 'PUBLISHED').length}
          </strong>
        </div>
        <div className="kpi-card">
          <span className="kpi-label">Brouillons</span>
          <strong className="kpi-value">
            {offers.filter((o) => o.status === 'DRAFT').length}
          </strong>
        </div>
        <div className="kpi-card">
          <span className="kpi-label">Candidatures reçues</span>
          <strong className="kpi-value">{totalApplications}</strong>
        </div>
      </div>

      <div className="admin-onglets" role="tablist" aria-label="Sections entreprise">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'offres'}
          className={`admin-onglet ${activeTab === 'offres' ? 'admin-onglet--actif' : ''}`}
          onClick={() => setActiveTab('offres')}
        >
          Mes offres ({page?.count ?? 0})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'candidatures'}
          className={`admin-onglet ${activeTab === 'candidatures' ? 'admin-onglet--actif' : ''}`}
          onClick={() => setActiveTab('candidatures')}
        >
          Candidatures ({totalApplications})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'conventions'}
          className={`admin-onglet ${activeTab === 'conventions' ? 'admin-onglet--actif' : ''}`}
          onClick={() => setActiveTab('conventions')}
        >
          Conventions
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'tuteurs'}
          className={`admin-onglet ${activeTab === 'tuteurs' ? 'admin-onglet--actif' : ''}`}
          onClick={() => setActiveTab('tuteurs')}
        >
          Tuteurs &amp; Stagiaires
        </button>
      </div>

      {activeTab === 'offres' ? (
        <section className="admin-carte" aria-labelledby="offres-titre">
          <div className="admin-section-entete">
            <div>
              <h2 id="offres-titre" className="admin-section-titre">
                Mes offres de stage
              </h2>
              <p className="admin-section-desc">
                Créez un brouillon, publiez-le dans le catalogue et consultez directement les
                candidatures reçues pour chaque offre.
              </p>
            </div>
          </div>

          {errorMessage ? <AlertBanner variant="error" message={errorMessage} /> : null}
          {!page && !errorMessage ? <AlertBanner variant="info" message="Chargement…" /> : null}

          {page ? (
            page.results.length === 0 ? (
              <AlertBanner
                variant="info"
                message="Vous n’avez encore publié aucune offre. Cliquez sur « Nouvelle offre » pour démarrer."
              />
            ) : (
              <>
                <div className="table-wrapper" tabIndex={0} role="region" aria-labelledby="offres-titre">
                  <table className="admin-table">
                    <thead>
                      <tr>
                        <th scope="col">Intitulé</th>
                        <th scope="col">Lieu</th>
                        <th scope="col">Statut</th>
                        <th scope="col">Candidatures</th>
                        <th scope="col">Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {page.results.map((offer) => {
                        const path = `/espace-entreprise/offres/${offer.id}`
                        const badgeClass =
                          offer.status === 'PUBLISHED'
                            ? 'admin-statut--succes'
                            : offer.status === 'CLOSED'
                              ? 'admin-statut--refus'
                              : 'admin-statut--attente'
                        const count = offer.applications_count ?? 0
                        return (
                          <tr key={offer.id}>
                            <th scope="row">
                              <a className="lien-texte" href={path} onClick={follow(path)}>
                                {offer.title}
                              </a>
                            </th>
                            <td data-label="Lieu">{offer.location}</td>
                            <td data-label="Statut">
                              <span className={`admin-statut ${badgeClass}`}>
                                {OFFER_STATUS_LABELS[offer.status]}
                              </span>
                            </td>
                            <td data-label="Candidatures">
                              <strong>{count}</strong>
                            </td>
                            <td data-label="Actions">
                              <div className="table-actions">
                                <button
                                  type="button"
                                  className="bouton-secondaire-espace"
                                  onClick={() => openApplicationsForOffer(offer.id)}
                                >
                                  Voir les candidatures ({count})
                                </button>
                                <a
                                  className="bouton-secondaire-espace"
                                  href={path}
                                  onClick={follow(path)}
                                >
                                  {offer.status === 'DRAFT' ? 'Modifier / Publier' : 'Détails'}
                                </a>
                              </div>
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>

                {page.previous || page.next ? (
                  <div className="catalogue-pagination">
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
            )
          ) : null}
        </section>
      ) : null}

      {activeTab === 'candidatures' ? (
        <CompanyApplicationsPanel
          offers={offers}
          selectedOfferId={selectedOfferId}
          onSelectOffer={setSelectedOfferId}
          onConventionCreated={() => setConventionsReloadKey((k) => k + 1)}
        />
      ) : null}

      {activeTab === 'conventions' ? (
        <CompanyConventionsPanel reloadKey={conventionsReloadKey} />
      ) : null}

      {activeTab === 'tuteurs' ? <CompanyTutorsPanel /> : null}
    </AppShell>
  )
}
