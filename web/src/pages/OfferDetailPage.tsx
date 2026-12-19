import { useEffect, useState, type FormEvent, type MouseEvent } from 'react'
import { AppShell } from '../components/layout/AppShell.tsx'
import { CompanyMark } from '../components/offers/CompanyMark.tsx'
import { CatalogOfferDetailContent } from '../components/offers/catalogOfferContent.ts'
import { AlertBanner } from '../components/ui/AlertBanner.tsx'
import { Icon } from '../components/ui/Icon.tsx'
import { PdfUploadField } from '../components/ui/PdfUploadField.tsx'
import { MARQUE, TITRE_SITE } from '../config/brand.ts'
import { useAuth } from '../context/useAuth.ts'
import { catalogOfferService } from '../services/catalogOfferService.ts'
import { recruitmentService } from '../services/recruitmentService.ts'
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

const MAX_CV_BYTES = 5 * 1024 * 1024

export function OfferDetailPage({ offerId, onNavigate }: OfferDetailPageProps) {
  const { user, markSessionExpired } = useAuth()
  const [detailState, setDetailState] = useState<DetailFetchState>({
    offerId: null,
    offer: null,
    errorMessage: null,
  })
  const [cvFile, setCvFile] = useState<File | null>(null)
  const [motivation, setMotivation] = useState('')
  const [isApplying, setIsApplying] = useState(false)
  const [applyError, setApplyError] = useState<string | null>(null)
  const [applySuccess, setApplySuccess] = useState<string | null>(null)

  const isLoading = detailState.offerId !== offerId
  const offer = isLoading ? null : detailState.offer
  const errorMessage = isLoading ? null : detailState.errorMessage

  useEffect(() => {
    const controller = new AbortController()

    catalogOfferService.get(offerId, controller.signal).then(
      (result) => {
        if (controller.signal.aborted) return
        setDetailState({ offerId, offer: result, errorMessage: null })
        document.title = `${result.title} · ${MARQUE}`
      },
      (error: unknown) => {
        if (controller.signal.aborted) return
        if (error instanceof ApiClientError && error.status === 401) {
          markSessionExpired()
          onNavigate('/connexion', { replace: true })
          return
        }
        setDetailState({ offerId, offer: null, errorMessage: describeCatalogError(error) })
        document.title = `Offre introuvable · ${MARQUE}`
      },
    )

    return () => {
      controller.abort()
      document.title = TITRE_SITE
    }
  }, [offerId, markSessionExpired, onNavigate])

  if (!user) return null

  function follow(path: string) {
    return (event: MouseEvent) => {
      event.preventDefault()
      onNavigate(path)
    }
  }

  async function handleApply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!offer || isApplying) return
    setApplyError(null)
    setApplySuccess(null)
    if (!cvFile) {
      setApplyError('Sélectionnez votre CV au format PDF (5 Mo maximum).')
      return
    }
    if (cvFile.size > MAX_CV_BYTES) {
      setApplyError('Votre fichier CV dépasse la limite maximale de 5 Mo.')
      return
    }
    setIsApplying(true)
    try {
      await recruitmentService.applyToOffer(offer.id, cvFile, motivation)
      setCvFile(null)
      setMotivation('')
      setApplySuccess(
        'Votre candidature a bien été enregistrée ! Suivez son avancement depuis votre tableau de bord.',
      )
    } catch (error) {
      setApplyError(
        error instanceof ApiClientError
          ? error.message
          : 'Impossible de soumettre votre candidature pour le moment.',
      )
    } finally {
      setIsApplying(false)
    }
  }

  return (
    <AppShell
      user={user}
      currentPath={`/offres/${offerId}`}
      title={offer ? offer.title : isLoading ? 'Chargement de l’offre…' : 'Offre indisponible'}
      subtitle={offer ? `${offer.company_name} · ${offer.location}` : undefined}
      onNavigate={onNavigate}
    >
      <div className={`offer-detail-layout${offer && user.role === 'etudiant' ? ' offer-detail-layout--apply' : ''}`}>
      <section className="admin-carte offer-detail-panel">
        {errorMessage ? (
          <AlertBanner variant="error" message={errorMessage} />
        ) : null}

        {isLoading ? <p className="catalogue-chargement">Chargement du détail…</p> : null}

        {offer && (
          <CatalogOfferDetailContent offer={offer} companyMark={<CompanyMark name={offer.company_name} />} />
        )}
      </section>

      {!isLoading && offer && user.role === 'etudiant' ? (
        <section className="admin-carte offer-apply-panel" aria-labelledby="titre-postuler-offre">
          <header className="ui-panel-header">
            <span className="ui-icon-tile"><Icon name="file" /></span>
            <div>
            <h2 id="titre-postuler-offre" className="admin-section-titre">
              Postuler à cette offre
            </h2>
            <p className="admin-section-desc">
              Votre profil étudiant complète le dossier transmis à l’entreprise.
            </p>
            </div>
          </header>

          {applySuccess ? (
            <>
              <AlertBanner variant="success" message={applySuccess} />
              <div className="espace-actions">
                <a
                  className="bouton-auth-principal app-header-cta"
                  href="/espace-etudiant/candidatures"
                  onClick={follow('/espace-etudiant/candidatures')}
                >
                  Suivre mes candidatures
                </a>
              </div>
            </>
          ) : (
            <form className="formulaire" onSubmit={(e) => void handleApply(e)} noValidate>
              {applyError ? <AlertBanner variant="error" message={applyError} /> : null}
              <PdfUploadField id="apply-cv-pdf" name="cv" label="Curriculum vitae"
                disabled={isApplying} onChange={setCvFile} />

              <div className="champ">
                <label className="champ-label" htmlFor="apply-motivation">
                  Message de motivation (facultatif)
                </label>
                <textarea
                  id="apply-motivation"
                  name="message_motivation"
                  className="champ-input champ-zone"
                  rows={4}
                  maxLength={2000}
                  disabled={isApplying}
                  placeholder="Présentez brièvement votre intérêt pour le sujet et vos compétences clés…"
                  value={motivation}
                  onChange={(e) => setMotivation(e.target.value)}
                />
              </div>

              <button
                type="submit"
                className="bouton-auth-principal app-header-cta"
                disabled={isApplying}
              >
                {isApplying ? 'Envoi de votre candidature…' : 'Envoyer ma candidature'}
                {!isApplying && <Icon name="arrowRight" size={16} />}
              </button>
            </form>
          )}
        </section>
      ) : null}
      </div>
    </AppShell>
  )
}
