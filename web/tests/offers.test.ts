import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import test from 'node:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { homePathFor } from '../src/auth/routeGuard.ts'
import { OfferContent } from '../src/components/offers/offerContent.ts'
import { createHttpClient } from '../src/services/httpClient.ts'
import { createOfferService } from '../src/services/offerService.ts'
import { ApiClientError } from '../src/types/auth.ts'
import type { Offer } from '../src/types/offer.ts'
import { validateOfferForm } from '../src/validation/offerValidation.ts'

const offer: Offer = {
  id: 7,
  company_id: 3,
  company_name: 'Entreprise fictive',
  title: 'Stage web',
  description: 'Description fictive du stage.',
  skills: 'React',
  location: 'Marrakech',
  start_date: '2027-02-01',
  application_deadline: '2027-01-15',
  status: 'DRAFT',
  published_at: null,
  updated_at: '2026-12-14T10:00:00Z',
}

function serviceWith(response: () => Response) {
  const calls: { url: string; init: RequestInit }[] = []
  const fetchImpl = (async (url: string | URL | Request, init?: RequestInit) => {
    if (String(url).endsWith('/auth/csrf')) return new Response(null, { status: 204 })
    calls.push({ url: String(url), init: init ?? {} })
    return response()
  }) as typeof fetch
  const client = createHttpClient('/api/v1', {
    fetchImpl,
    getCookieString: () => 'csrftoken=jeton-fictif',
    origin: 'http://localhost:5173',
  })
  return { service: createOfferService(client), calls }
}

test('création et modification : seuls les champs éditables sont envoyés, avec CSRF', async () => {
  const { service, calls } = serviceWith(() => Response.json(offer))

  await service.create(offer)
  await service.update(offer.id, offer)

  assert.deepEqual(
    calls.map((call) => call.init.method),
    ['POST', 'PATCH'],
  )
  for (const call of calls) {
    assert.deepEqual(Object.keys(JSON.parse(String(call.init.body))).sort(), [
      'application_deadline',
      'description',
      'location',
      'skills',
      'start_date',
      'title',
    ])
    assert.equal((call.init.headers as Record<string, string>)['X-CSRFToken'], 'jeton-fictif')
  }
})

test('offre hors périmètre : le code NOT_FOUND est conservé', async () => {
  const { service } = serviceWith(() =>
    Response.json({ detail: 'Ressource introuvable.', code: 'NOT_FOUND' }, { status: 404 }),
  )

  await assert.rejects(
    () => service.get(99),
    (error: unknown) => error instanceof ApiClientError && error.code === 'NOT_FOUND',
  )
})

test('validation du formulaire : longueurs, champs requis et ordre des dates', () => {
  assert.deepEqual(validateOfferForm(offer), {})
  assert.ok(validateOfferForm({ ...offer, title: 'x'.repeat(151) }).title)
  assert.ok(validateOfferForm({ ...offer, description: '   ' }).description)
  assert.ok(validateOfferForm({ ...offer, start_date: '' }).start_date)
  assert.ok(
    validateOfferForm({ ...offer, application_deadline: '2027-02-02' }).application_deadline,
  )
})

test('AS-ENT03 : le HTML d’une offre est affiché comme du texte', () => {
  const html = renderToStaticMarkup(
    createElement(OfferContent, {
      offer: {
        ...offer,
        title: '<script>alert(1)</script>',
        description: '<img src=x onerror=alert(1)>',
        skills: '<a href="javascript:alert(1)">ici</a>',
      },
    }),
  )

  assert.doesNotMatch(html, /<script|<img|<a /)
  assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/)
  assert.match(html, /&lt;img src=x onerror=alert\(1\)&gt;/)
})

test('AS-ENT03 : aucun rendu HTML brut dans le code web', () => {
  const sources = readdirSync(new URL('../src', import.meta.url), { recursive: true })
    .map(String)
    .filter((name) => /\.tsx?$/.test(name))
  assert.ok(sources.length > 10)
  for (const name of sources) {
    const code = readFileSync(new URL(`../src/${name}`, import.meta.url), 'utf8')
    assert.doesNotMatch(code, /dangerouslySetInnerHTML=|dangerouslySetInnerHTML:|\.innerHTML/, name)
  }
})

test('chaque rôle arrive dans son espace après connexion', () => {
  assert.equal(homePathFor('responsable_entreprise'), '/espace-entreprise')
  assert.equal(homePathFor('etudiant'), '/espace-etudiant')
})

test('publication et fermeture (#131) : POST dédié avec CSRF et corps vide, propagation 409 INVALID_STATE', async () => {
  const publishedOffer: Offer = {
    ...offer,
    status: 'PUBLISHED',
    published_at: '2026-12-14T18:00:00Z',
  }
  const closedOffer: Offer = {
    ...publishedOffer,
    status: 'CLOSED',
  }
  let step = 0
  const { service, calls } = serviceWith(() => {
    step += 1
    if (step === 1) return Response.json(publishedOffer)
    if (step === 2) return Response.json(closedOffer)
    return Response.json(
      { detail: 'Cette transition n’est pas autorisée depuis l’état actuel.', code: 'INVALID_STATE' },
      { status: 409 },
    )
  })

  const afterPublish = await service.publish(offer.id)
  assert.equal(afterPublish.status, 'PUBLISHED')
  assert.equal(afterPublish.published_at, '2026-12-14T18:00:00Z')

  const afterClose = await service.close(offer.id)
  assert.equal(afterClose.status, 'CLOSED')

  await assert.rejects(
    () => service.publish(offer.id),
    (error: unknown) =>
      error instanceof ApiClientError && error.status === 409 && error.code === 'INVALID_STATE',
  )

  assert.equal(calls[0]?.url, 'http://localhost:5173/api/v1/company/offers/7/publish')
  assert.equal(calls[0]?.init.method, 'POST')
  assert.equal(calls[0]?.init.body, '{}')
  assert.equal((calls[0]?.init.headers as Record<string, string>)['X-CSRFToken'], 'jeton-fictif')

  assert.equal(calls[1]?.url, 'http://localhost:5173/api/v1/company/offers/7/close')
  assert.equal(calls[1]?.init.method, 'POST')
  assert.equal(calls[1]?.init.body, '{}')
  assert.equal((calls[1]?.init.headers as Record<string, string>)['X-CSRFToken'], 'jeton-fictif')

  const html = renderToStaticMarkup(createElement(OfferContent, { offer: publishedOffer }))
  assert.match(html, /Publiée le/)
  assert.match(html, /2026-12-14T18:00:00Z/)
})
