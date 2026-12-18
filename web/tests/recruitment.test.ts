import assert from 'node:assert/strict'
import test from 'node:test'
import { createAccountService } from '../src/services/accountService.ts'
import { createHttpClient } from '../src/services/httpClient.ts'
import { createRecruitmentService } from '../src/services/recruitmentService.ts'

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

test('recruitmentService : pipeline multi-étapes entreprise, score OpenAI, conventions et tuteurs avec CSRF', async () => {
  const calls: Array<{ method: string; url: string; body: string | null; csrf: string | null }> = []

  const fetchMock: typeof fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
    const method = init?.method ?? 'GET'
    const headers = new Headers(init?.headers)
    const body = typeof init?.body === 'string' ? init.body : null
    calls.push({ method, url, body, csrf: headers.get('X-CSRFToken') })

    if (url.endsWith('/api/v1/auth/csrf')) {
      return new Response(null, { status: 204 })
    }
    if (url.includes('/company/offers/7/applications')) {
      return jsonResponse({ count: 1, next: null, previous: null, results: [{ id: 15, statut: 'soumise' }] })
    }
    if (url.endsWith('/company/applications/15/advance')) {
      return jsonResponse({ id: 15, statut: 'entretien' })
    }
    if (url.endsWith('/company/applications/15/ai-score')) {
      return jsonResponse({
        candidature_id: 15,
        score: 86,
        points_forts: ['Django', 'Docker'],
        competences_manquantes: ['Kubernetes'],
        justification: 'Profil solide.',
        modele_version: 'gpt-4o-mini',
        prompt_version: 'matching-openai-v1.0',
        calcule_le: '2026-12-18T12:00:00Z',
        indicatif: true,
        avertissement: 'Consultatif',
      })
    }
    if (url.endsWith('/company/conventions/3/approve')) {
      return jsonResponse({ id: 3, statut: 'approuvee' })
    }
    if (url.endsWith('/company/stages/4/assign-tutor')) {
      return jsonResponse({ id: 4, statut: 'en_cours' })
    }
    return jsonResponse({ detail: 'Inconnu' }, 404)
  }

  const httpClient = createHttpClient('/api/v1', {
    fetchImpl: fetchMock,
    getCookieString: () => 'csrftoken=csrf-recrut-123',
    origin: 'http://localhost:5173',
  })
  const service = createRecruitmentService({
    config: { apiBaseUrl: '/api/v1' },
    httpClient,
  })

  const apps = await service.listOfferApplications(7)
  assert.equal(apps.count, 1)

  const advanced = await service.advanceApplication(15, 'entretien', 'Mardi 14h')
  assert.equal(advanced.statut, 'entretien')

  const score = await service.computeCandidateAiScore(15)
  assert.equal(score.score, 86)
  assert.equal(score.indicatif, true)

  const approved = await service.approveConvention(3)
  assert.equal(approved.statut, 'approuvee')

  const assigned = await service.assignStageTutor(4, 9)
  assert.equal(assigned.id, 4)

  const advanceCall = calls.find((c) => c.url.endsWith('/company/applications/15/advance'))
  assert.equal(advanceCall?.csrf, 'csrf-recrut-123')
  assert.deepEqual(JSON.parse(advanceCall?.body ?? '{}'), {
    target_status: 'entretien',
    note: 'Mardi 14h',
  })
})

test('accountService + recruitmentService : profil étudiant complet, suggestions OpenAI et propagation erreur', async () => {
  const fetchMock: typeof fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
    if (url.endsWith('/api/v1/auth/csrf')) {
      return new Response(null, { status: 204 })
    }
    if (url.endsWith('/student/profile') && (init?.method ?? 'GET') === 'PATCH') {
      return jsonResponse({
        filiere: 'IRISI 3',
        niveau: 'Bac+5',
        telephone: '',
        ville: 'Marrakech',
        competences: 'Python, React',
        bio: 'PFE sécurité',
        disponibilite: 'Février 2027',
        url_portfolio: '',
        completude: 100,
        mise_a_jour_le: '2026-12-18T12:00:00Z',
      })
    }
    if (url.endsWith('/student/offers/recommendations')) {
      return jsonResponse({
        recommandations: [
          {
            offer_id: 2,
            offer_title: 'Stage DevSecOps',
            company_name: 'Atlas Tech',
            location: 'Marrakech',
            start_date: '2027-02-01',
            score: 91,
            raison: 'Bonne adéquation Python et sécurité.',
            competences_cles: ['Python', 'Docker'],
          },
        ],
        modele_version: 'gpt-4o-mini',
        prompt_version: 'suggestions-openai-v1.0',
        indicatif: true,
        avertissement: 'Indicatif',
      })
    }
    return jsonResponse({ detail: 'Non trouvé', code: 'NOT_FOUND' }, 404)
  }

  const httpClient = createHttpClient('/api/v1', {
    fetchImpl: fetchMock,
    getCookieString: () => 'csrftoken=csrf-etu-456',
    origin: 'http://localhost:5173',
  })
  const accounts = createAccountService({ config: { apiBaseUrl: '/api/v1' }, httpClient })
  const recruitment = createRecruitmentService({ config: { apiBaseUrl: '/api/v1' }, httpClient })

  const updated = await accounts.updateStudentProfile({
    filiere: '  IRISI 3 ',
    competences: 'Python, React',
  })
  assert.equal(updated.completude, 100)

  const recs = await recruitment.getOfferRecommendations()
  assert.equal(recs.recommandations.length, 1)
  assert.equal(recs.recommandations[0]?.offer_id, 2)
})
