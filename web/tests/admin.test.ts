import assert from 'node:assert/strict'
import test from 'node:test'
import { homePathFor } from '../src/auth/routeGuard.ts'
import { createAdminService } from '../src/services/adminService.ts'
import { createHttpClient } from '../src/services/httpClient.ts'
import { ApiClientError } from '../src/types/auth.ts'

test('redirection post-connexion : dirige administrateur, entreprise et les autres rôles vers leur espace', () => {
  assert.equal(homePathFor('administrateur'), '/administration')
  assert.equal(homePathFor('responsable_entreprise'), '/espace-entreprise')
  assert.equal(homePathFor('encadrant_academique'), '/espace-encadrant')
  assert.equal(homePathFor('etudiant'), '/espace-etudiant')
  assert.equal(homePathFor('tuteur_entreprise'), '/espace-etudiant')
})

test('service admin F40 : liste les comptes en attente et valide avec CSRF + confirmation explicite', async () => {
  const calls: Array<{
    url: string
    method: string
    csrfHeader: string | null
    body: Record<string, unknown> | null
    credentials: RequestCredentials | undefined
    cache: RequestCache | undefined
  }> = []

  const fakeFetch: typeof fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input.toString()
    const headers = (init?.headers ?? {}) as Record<string, string>
    const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : null

    calls.push({
      url,
      method: init?.method ?? 'GET',
      csrfHeader: headers['X-CSRFToken'] ?? null,
      body,
      credentials: init?.credentials,
      cache: init?.cache,
    })

    if (url.endsWith('/auth/csrf')) {
      return new Response(null, { status: 204 })
    }
    if (url.includes('/admin/company-accounts/pending')) {
      return Response.json({
        count: 1,
        next: null,
        previous: null,
        results: [
          {
            id: 77,
            email: 'rh.atlas@atlas-fictif.ma',
            first_name: 'Nadia',
            last_name: 'Berrada',
            role: 'responsable_entreprise',
            is_active: false,
            date_joined: '2026-12-14T10:00:00Z',
            email_verifie: true,
            pret_pour_validation: true,
            entreprise: {
              id: 11,
              nom: 'Atlas Tech (fictif)',
              secteur: 'Informatique',
              ville: 'Marrakech',
              forme_juridique: 'SARL',
              ice: '001234567000062',
              ice_cle_valide: true,
              identifiant_fiscal: '12345678',
              registre_commerce: 'RC 45678 - Marrakech',
              adresse: '12 Bd Mohammed VI, Marrakech',
              creee_le: '2026-12-14T10:00:00Z',
              validee_le: null,
            },
          },
        ],
      })
    }
    if (url.endsWith('/admin/company-accounts/77/validate')) {
      return Response.json({
        id: 77,
        email: 'rh.atlas@atlas-fictif.ma',
        first_name: 'Nadia',
        last_name: 'Berrada',
        role: 'responsable_entreprise',
        is_active: true,
        date_joined: '2026-12-14T10:00:00Z',
        email_verifie: true,
        pret_pour_validation: false,
        entreprise: {
          id: 11,
          nom: 'Atlas Tech (fictif)',
          secteur: 'Informatique',
          ville: 'Marrakech',
          forme_juridique: 'SARL',
          ice: '001234567000062',
          ice_cle_valide: true,
          identifiant_fiscal: '12345678',
          registre_commerce: 'RC 45678 - Marrakech',
          adresse: '12 Bd Mohammed VI, Marrakech',
          creee_le: '2026-12-14T10:00:00Z',
          validee_le: '2026-12-14T11:00:00Z',
        },
      })
    }
    return new Response(null, { status: 404 })
  }

  const httpClient = createHttpClient('/api/v1', {
    fetchImpl: fakeFetch,
    getCookieString: () => 'csrftoken=csrf-admin-test',
    origin: 'http://localhost:5174',
  })
  const service = createAdminService({
    config: { apiBaseUrl: '/api/v1', useMocks: false },
    httpClient,
  })

  const pending = await service.listPendingCompanyAccounts(2)
  assert.equal(pending.count, 1)
  assert.equal(pending.results[0]?.id, 77)

  const validated = await service.validateCompanyAccount(77)
  assert.equal(validated.is_active, true)
  assert.ok(validated.entreprise?.validee_le)

  assert.equal(calls[0]?.url, 'http://localhost:5174/api/v1/admin/company-accounts/pending?page=2')
  assert.equal(calls[0]?.method, 'GET')
  assert.equal(calls[0]?.credentials, 'same-origin')
  assert.equal(calls[0]?.cache, 'no-store')

  assert.equal(calls[1]?.url, 'http://localhost:5174/api/v1/auth/csrf')
  assert.equal(calls[2]?.url, 'http://localhost:5174/api/v1/admin/company-accounts/77/validate')
  assert.equal(calls[2]?.method, 'POST')
  assert.equal(calls[2]?.csrfHeader, 'csrf-admin-test')
  assert.deepEqual(calls[2]?.body, { confirmation: true })
})

test('service admin F45 : encode les filtres du journal d’audit en lecture seule', async () => {
  let requestedUrl = ''
  const httpClient = createHttpClient('/api/v1', {
    fetchImpl: async (input) => {
      requestedUrl = String(input)
      return Response.json({
        count: 1,
        next: null,
        previous: null,
        results: [
          {
            id: 501,
            horodate: '2026-12-14T11:00:00Z',
            acteur_id: 1,
            acteur_role: 'administrateur',
            action: 'validation_entreprise',
            resultat: 'succes',
            cible_type: 'compte_entreprise',
            cible_id: '77',
            details: { entreprise_id: 11 },
          },
        ],
      })
    },
    origin: 'http://localhost:5174',
  })
  const service = createAdminService({
    config: { apiBaseUrl: '/api/v1', useMocks: false },
    httpClient,
  })

  const response = await service.listAuditLogs({
    action: 'validation_entreprise',
    resultat: 'succes',
    acteur_id: '1',
    date_debut: '2026-12-01T00:00:00Z',
    date_fin: '',
    page: 1,
  })

  assert.equal(response.count, 1)
  assert.equal(response.results[0]?.action, 'validation_entreprise')
  const parsed = new URL(requestedUrl)
  assert.equal(parsed.pathname, '/api/v1/admin/audit-logs')
  assert.equal(parsed.searchParams.get('action'), 'validation_entreprise')
  assert.equal(parsed.searchParams.get('resultat'), 'succes')
  assert.equal(parsed.searchParams.get('acteur_id'), '1')
  assert.equal(parsed.searchParams.get('date_debut'), '2026-12-01T00:00:00Z')
  assert.equal(parsed.searchParams.has('date_fin'), false)
})

test('service admin erreurs métier et sécurité : 403, 401 et codes 409 F40', async () => {
  const scenarios: ReadonlyArray<{ status: number; code: string }> = [
    { status: 403, code: 'ROLE_FORBIDDEN' },
    { status: 401, code: 'NOT_AUTHENTICATED' },
    { status: 409, code: 'EMAIL_NOT_VERIFIED' },
    { status: 409, code: 'ALREADY_VALIDATED' },
    { status: 409, code: 'COMPANY_VALIDATION_NOT_ELIGIBLE' },
  ]

  for (const scenario of scenarios) {
    const httpClient = createHttpClient('/api/v1', {
      fetchImpl: async (input) => {
        if (String(input).endsWith('/auth/csrf')) {
          return new Response(null, { status: 204 })
        }
        return Response.json({ code: scenario.code }, { status: scenario.status })
      },
      getCookieString: () => 'csrftoken=csrf-ok',
      origin: 'http://localhost:5174',
    })
    const service = createAdminService({
      config: { apiBaseUrl: '/api/v1', useMocks: false },
      httpClient,
    })

    await assert.rejects(
      () => service.validateCompanyAccount(99),
      (error: unknown) => {
        assert.ok(error instanceof ApiClientError)
        assert.equal(error.status, scenario.status)
        assert.equal(error.code, scenario.code)
        assert.ok(error.message.length > 0)
        return true
      },
    )
  }
})

test('service admin F43 (#50, #51, #63, #58) : liste utilisateurs, désactivation et reset MDP avec CSRF', async () => {
  const calls: Array<{ url: string; method: string; body: unknown; csrf: string | null }> = []
  const httpClient = createHttpClient('/api/v1', {
    fetchImpl: async (input, init) => {
      const url = String(input)
      const headers = (init?.headers ?? {}) as Record<string, string>
      calls.push({
        url,
        method: init?.method ?? 'GET',
        body: init?.body ? JSON.parse(String(init.body)) : null,
        csrf: headers['X-CSRFToken'] ?? null,
      })
      if (url.endsWith('/auth/csrf')) return new Response(null, { status: 204 })
      if (url.includes('/admin/users?')) {
        return Response.json({
          count: 1,
          next: null,
          previous: null,
          results: [
            {
              id: 88,
              email: 'etu.f43@uca.ac.ma',
              first_name: 'Salma',
              last_name: 'Fictif',
              role: 'etudiant',
              is_active: true,
              mfa_actif: false,
              date_joined: '2026-12-18T00:00:00Z',
            },
          ],
        })
      }
      if (url.endsWith('/admin/users/88/deactivate')) {
        return Response.json({
          id: 88,
          email: 'etu.f43@uca.ac.ma',
          first_name: 'Salma',
          last_name: 'Fictif',
          role: 'etudiant',
          is_active: false,
          mfa_actif: false,
          date_joined: '2026-12-18T00:00:00Z',
        })
      }
      if (url.endsWith('/admin/users/88/password-reset')) {
        return Response.json({ detail: 'Lien envoyé.', user_id: 88 })
      }
      return new Response(null, { status: 404 })
    },
    getCookieString: () => 'csrftoken=csrf-f43',
    origin: 'http://localhost:5173',
  })

  const service = createAdminService({
    config: { apiBaseUrl: '/api/v1', useMocks: false },
    httpClient,
  })

  const users = await service.listUsers({ role: 'etudiant', is_active: 'true', q: 'salma', page: 1 })
  assert.equal(users.count, 1)
  assert.equal(users.results[0]?.id, 88)

  const deactivated = await service.deactivateUser(88)
  assert.equal(deactivated.is_active, false)

  const reset = await service.initiateUserPasswordReset(88)
  assert.equal(reset.user_id, 88)

  const deactCall = calls.find((c) => c.url.endsWith('/admin/users/88/deactivate'))
  assert.equal(deactCall?.csrf, 'csrf-f43')
  assert.deepEqual(deactCall?.body, { confirmation: true })

  const resetCall = calls.find((c) => c.url.endsWith('/admin/users/88/password-reset'))
  assert.equal(resetCall?.csrf, 'csrf-f43')
  assert.deepEqual(resetCall?.body, { confirmation: true })
})
