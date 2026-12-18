import assert from 'node:assert/strict'
import test from 'node:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { CatalogOfferDetailContent } from '../src/components/offers/catalogOfferContent.ts'
import { describeCatalogError } from '../src/pages/catalogOfferErrors.ts'
import {
  buildCatalogOffersPath,
  createCatalogOfferService,
} from '../src/services/catalogOfferService.ts'
import { createHttpClient } from '../src/services/httpClient.ts'
import { ApiClientError } from '../src/types/auth.ts'
import type { CatalogOffer, CatalogOfferPage } from '../src/types/offer.ts'

const sampleOffer: CatalogOffer = {
  id: 12,
  title: 'Stage ingénieur DevSecOps',
  description: 'Audit d’API Django et durcissement de pipelines CI/CD.',
  skills: 'Python, Django, Docker',
  location: 'Marrakech',
  start_date: '2027-02-01',
  application_deadline: '2027-01-20',
  published_at: '2026-12-17T10:00:00Z',
  company_name: 'Atlas Sécurité (fictif)',
  company_sector: 'Cybersécurité',
  company_city: 'Marrakech',
}

function catalogServiceWith(response: () => Response) {
  const calls: { url: string; init: RequestInit }[] = []
  const fetchImpl = (async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), init: init ?? {} })
    return response()
  }) as typeof fetch
  const client = createHttpClient('/api/v1', {
    fetchImpl,
    getCookieString: () => '',
    origin: 'http://localhost:5173',
  })
  return { service: createCatalogOfferService(client), calls }
}

test('catalogue (#132) : construction sûre des paramètres de recherche et pagination', () => {
  assert.equal(buildCatalogOffersPath(), '/offers')
  assert.equal(buildCatalogOffersPath({ q: '   ', location: '', page: 1 }), '/offers')
  assert.equal(
    buildCatalogOffersPath({ q: '  Django Python  ', location: ' Marrakech ', page: 2 }),
    '/offers?q=Django+Python&location=Marrakech&page=2',
  )
  assert.equal(
    buildCatalogOffersPath({ q: 'a'.repeat(150) }),
    `/offers?q=${'a'.repeat(100)}`,
  )
})

test('catalogue (#132) : liste, recherche et détail appellent GET /api/v1/offers', async () => {
  const page: CatalogOfferPage = {
    count: 1,
    next: null,
    previous: null,
    results: [sampleOffer],
  }
  let step = 0
  const { service, calls } = catalogServiceWith(() => {
    step += 1
    return Response.json(step === 1 ? page : sampleOffer)
  })

  const listed = await service.list({ q: 'DevSecOps', location: 'Marrakech', page: 2 })
  assert.equal(listed.count, 1)
  assert.equal(listed.results[0]?.id, 12)

  const detail = await service.get(12)
  assert.equal(detail.company_name, 'Atlas Sécurité (fictif)')

  assert.equal(
    calls[0]?.url,
    'http://localhost:5173/api/v1/offers?q=DevSecOps&location=Marrakech&page=2',
  )
  assert.equal(calls[0]?.init.method, 'GET')
  assert.equal(calls[1]?.url, 'http://localhost:5173/api/v1/offers/12')
  assert.equal(calls[1]?.init.method, 'GET')
})

test('AS-E13 & AS-OFF-SEARCH : les refus 401 et 404 sont propagés proprement', async () => {
  const { service: unauthService } = catalogServiceWith(() =>
    Response.json({ detail: 'Authentification requise.', code: 'NOT_AUTHENTICATED' }, { status: 401 }),
  )
  await assert.rejects(
    () => unauthService.list(),
    (error: unknown) =>
      error instanceof ApiClientError && error.status === 401 && error.code === 'NOT_AUTHENTICATED',
  )

  const { service: notFoundService } = catalogServiceWith(() =>
    Response.json({ detail: 'Ressource introuvable.', code: 'NOT_FOUND' }, { status: 404 }),
  )
  await assert.rejects(
    () => notFoundService.get(999),
    (error: unknown) =>
      error instanceof ApiClientError && error.status === 404 && error.code === 'NOT_FOUND',
  )

  assert.match(
    describeCatalogError(
      new ApiClientError({ status: 404, code: 'NOT_FOUND', message: 'Introuvable' }),
    ),
    /fermée, non publiée ou introuvable/,
  )
  assert.match(
    describeCatalogError(new ApiClientError({ status: 429, code: 'THROTTLED', message: 'Limite' })),
    /Trop de recherches/,
  )
})

test('AS-ENT03 & #132 : le rendu du détail catalogue échappe strictement tout HTML/XSS', () => {
  const html = renderToStaticMarkup(
    createElement(CatalogOfferDetailContent, {
      offer: {
        ...sampleOffer,
        company_name: '<script>alert("xss")</script>',
        description: '<img src=x onerror=alert(1)>',
        skills: '<a href="javascript:alert(1)">clic</a>',
      },
    }),
  )

  assert.doesNotMatch(html, /<script|<img|<a /)
  assert.match(html, /&lt;script&gt;alert\(&quot;xss&quot;\)&lt;\/script&gt;/)
  assert.match(html, /&lt;img src=x onerror=alert\(1\)&gt;/)
  assert.match(html, /&lt;a href=&quot;javascript:alert\(1\)&quot;&gt;clic&lt;\/a&gt;/)
})
