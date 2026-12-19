import assert from 'node:assert/strict'
import test from 'node:test'
import { evaluateRouteAccess } from '../src/auth/routeGuard.ts'
import { createAuthMockDriver } from '../src/mocks/authMock.ts'
import { createAuthService } from '../src/services/authService.ts'
import { createHttpClient } from '../src/services/httpClient.ts'
import { ApiClientError, type AuthenticatedUser } from '../src/types/auth.ts'
import { hasFormErrors, validateLoginForm } from '../src/validation/authValidation.ts'

const VALID_TEST_SECRET = 'x'.repeat(16)

function createMockService() {
  const mockDriver = createAuthMockDriver({ latencyMs: 0, persistDemoSession: false })
  const service = createAuthService({
    config: { apiBaseUrl: '/api/v1', useMocks: true },
    mockDriver,
  })
  return { service, mockDriver }
}

test('validation login : accepte un formulaire valide et rejette les champs manquants', () => {
  assert.equal(
    hasFormErrors(validateLoginForm({ email: 'etudiant.test@uca.ac.ma', password: VALID_TEST_SECRET })),
    false,
  )

  const emptyErrors = validateLoginForm({ email: '', password: '' })
  assert.equal(hasFormErrors(emptyErrors), true)
  assert.ok(emptyErrors.email)
  assert.ok(emptyErrors.password)

  const invalidEmailErrors = validateLoginForm({ email: 'invalide', password: VALID_TEST_SECRET })
  assert.ok(invalidEmailErrors.email)
})

test('connexion & profil mock : restaure avec /me, vérifie le profil étudiant, puis déconnecte', async () => {
  const { service } = createMockService()

  assert.equal(await service.restoreSession(), null)

  const user = await service.login('etudiant.test@uca.ac.ma', VALID_TEST_SECRET)
  assert.equal(user.email, 'etudiant.test@uca.ac.ma')
  assert.equal(user.role, 'etudiant')

  const restored = await service.restoreSession()
  assert.deepEqual(restored, user)
  assert.deepEqual(await service.getStudentProfile(), user)

  await service.logout()
  assert.equal(await service.restoreSession(), null)
})

test('connexion échouée : erreur générique 401 identique pour e-mail inconnu et mot de passe erroné', async () => {
  const { service } = createMockService()

  let unknownEmailMessage = ''
  await assert.rejects(
    () => service.login('inconnu@uca.ac.ma', VALID_TEST_SECRET),
    (error: unknown) => {
      assert.ok(error instanceof ApiClientError)
      assert.equal(error.status, 401)
      assert.equal(error.code, 'INVALID_CREDENTIALS')
      unknownEmailMessage = error.message
      return true
    },
  )

  await assert.rejects(
    () => service.login('etudiant.test@uca.ac.ma', 'short'),
    (error: unknown) => {
      assert.ok(error instanceof ApiClientError)
      assert.equal(error.status, 401)
      assert.equal(error.code, 'INVALID_CREDENTIALS')
      assert.equal(error.message, unknownEmailMessage)
      return true
    },
  )
})

test('connexion refusée : compte désactivé (403 ACCOUNT_NOT_ACTIVE) et débit limité (429 THROTTLED)', async () => {
  const { service } = createMockService()

  await assert.rejects(
    () => service.login('etudiant.desactive@uca.ac.ma', VALID_TEST_SECRET),
    (error: unknown) => {
      assert.ok(error instanceof ApiClientError)
      assert.equal(error.status, 403)
      assert.equal(error.code, 'ACCOUNT_NOT_ACTIVE')
      return true
    },
  )

  await assert.rejects(
    () => service.login('limite.test@uca.ac.ma', VALID_TEST_SECRET),
    (error: unknown) => {
      assert.ok(error instanceof ApiClientError)
      assert.equal(error.status, 429)
      assert.equal(error.code, 'THROTTLED')
      assert.equal(error.retryAfterSeconds, 60)
      return true
    },
  )
})

test('protection de route : redirige sans session et exige une vérification serveur pour tout rôle', () => {
  assert.deepEqual(evaluateRouteAccess('loading', null), { action: 'loading' })
  assert.deepEqual(evaluateRouteAccess('unauthenticated', null), {
    action: 'redirect',
    to: '/connexion',
  })

  const companyUser: AuthenticatedUser = {
    id: 44,
    email: 'responsable.test@example.ma',
    first_name: 'Nadia',
    last_name: 'Tazi',
    role: 'responsable_entreprise',
  }
  assert.deepEqual(evaluateRouteAccess('authenticated', companyUser), {
    action: 'verify',
  })

  const studentUser: AuthenticatedUser = {
    id: 42,
    email: 'etudiant.test@uca.ac.ma',
    first_name: 'Salma',
    last_name: 'El Amrani',
    role: 'etudiant',
  }
  assert.deepEqual(evaluateRouteAccess('authenticated', studentUser), {
    action: 'verify',
  })
})

test('session expirée : getMe en 401 notifie les abonnés pour rediriger vers la connexion', async () => {
  const { service, mockDriver } = createMockService()
  let expiredTriggered = false
  service.subscribeSessionExpired(() => {
    expiredTriggered = true
  })

  await service.login('etudiant.test@uca.ac.ma', VALID_TEST_SECRET)
  mockDriver.resetForTest()

  await assert.rejects(
    () => service.getMe(),
    (error: unknown) => {
      assert.ok(error instanceof ApiClientError)
      assert.equal(error.status, 401)
      assert.equal(error.code, 'NOT_AUTHENTICATED')
      return true
    },
  )

  assert.equal(expiredTriggered, true)
})

test('client Session/CSRF : distingue la session générique et l’accès à l’espace étudiant', async () => {
  const calls: Array<{
    url: string
    method: string
    csrfHeader: string | null
    body: Record<string, unknown> | null
    credentials: RequestCredentials | undefined
    cache: RequestCache | undefined
    redirect: RequestRedirect | undefined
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
      redirect: init?.redirect,
    })

    if (url.endsWith('/auth/csrf')) {
      return new Response(null, { status: 204 })
    }
    if (url.endsWith('/auth/login') || url.endsWith('/me')) {
      return new Response(
        JSON.stringify({
          id: 42,
          email: 'etudiant.test@uca.ac.ma',
          first_name: 'Salma',
          last_name: 'El Amrani',
          role: 'etudiant',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      )
    }
    if (url.endsWith('/auth/logout')) {
      return new Response(null, { status: 204 })
    }
    return new Response(null, { status: 404 })
  }

  let csrfCookie = 'csrftoken=csrf-before-login'
  const httpClient = createHttpClient('/api/v1', {
    fetchImpl: fakeFetch,
    getCookieString: () => csrfCookie,
    origin: 'http://localhost:5173',
  })

  const service = createAuthService({
    config: { apiBaseUrl: '/api/v1', useMocks: false },
    httpClient,
  })

  const loggedUser = await service.login('Etudiant.Test@uca.ac.ma', VALID_TEST_SECRET)
  assert.equal(loggedUser.role, 'etudiant')

  // Django renouvelle le csrftoken à la connexion ; le client doit relire le cookie avant logout.
  csrfCookie = 'csrftoken=csrf-after-login'
  const me = await service.getMe()
  assert.equal(me.id, 42)
  const studentProfile = await service.getStudentProfile()
  assert.deepEqual(studentProfile, me)

  await service.logout()

  assert.equal(calls[0]?.url, 'http://localhost:5173/api/v1/auth/csrf')
  assert.equal(calls[1]?.url, 'http://localhost:5173/api/v1/auth/login')
  assert.equal(calls[1]?.csrfHeader, 'csrf-before-login')
  assert.deepEqual(calls[1]?.body, {
    email: 'etudiant.test@uca.ac.ma',
    password: VALID_TEST_SECRET,
  })
  assert.equal(calls[1]?.credentials, 'same-origin')
  assert.equal(calls[1]?.cache, 'no-store')
  assert.equal(calls[1]?.redirect, 'error')
  assert.equal(calls[2]?.url, 'http://localhost:5173/api/v1/me')
  assert.equal(calls[3]?.url, 'http://localhost:5173/api/v1/student/me')
  assert.equal(calls[3]?.method, 'GET')
  assert.equal(calls[3]?.credentials, 'same-origin')
  assert.equal(calls[3]?.cache, 'no-store')
  assert.equal(calls[4]?.url, 'http://localhost:5173/api/v1/auth/csrf')
  assert.equal(calls[5]?.url, 'http://localhost:5173/api/v1/auth/logout')
  assert.equal(calls[5]?.csrfHeader, 'csrf-after-login')
})

test('accès étudiant : distingue le refus de rôle 403 de la session expirée 401', async () => {
  let status = 403
  const httpClient = createHttpClient('/api/v1', {
    fetchImpl: async (input) => {
      assert.equal(String(input), 'http://localhost:5173/api/v1/student/me')
      const code = status === 403 ? 'ROLE_FORBIDDEN' : 'NOT_AUTHENTICATED'
      return Response.json({ code }, { status })
    },
    origin: 'http://localhost:5173',
  })
  const service = createAuthService({
    config: { apiBaseUrl: '/api/v1', useMocks: false },
    httpClient,
  })
  let expired = 0
  service.subscribeSessionExpired(() => { expired += 1 })

  await assert.rejects(() => service.getStudentProfile(), { status: 403, code: 'ROLE_FORBIDDEN' })
  assert.equal(expired, 0)

  status = 401
  await assert.rejects(() => service.getStudentProfile(), { status: 401, code: 'NOT_AUTHENTICATED' })
  assert.equal(expired, 1)
})

test('sécurité client HTTP : refuse une requête POST sans cookie csrftoken et une URL cross-origin', async () => {
  const noCookieClient = createHttpClient('/api/v1', {
    fetchImpl: async () => new Response(null, { status: 204 }),
    getCookieString: () => '',
    origin: 'http://localhost:5173',
  })

  await assert.rejects(
    () => noCookieClient.request({ method: 'POST', path: '/auth/logout' }),
    (error: unknown) => {
      assert.ok(error instanceof ApiClientError)
      assert.equal(error.status, 403)
      assert.equal(error.code, 'CSRF_FAILED')
      return true
    },
  )

  const crossOriginClient = createHttpClient('https://evil.example/api/v1', {
    fetchImpl: async () => new Response(null, { status: 200 }),
    getCookieString: () => 'csrftoken=abc',
    origin: 'http://localhost:5173',
  })

  await assert.rejects(
    () => crossOriginClient.request({ method: 'GET', path: '/me' }),
    (error: unknown) => {
      assert.ok(error instanceof ApiClientError)
      assert.equal(error.code, 'NETWORK_ERROR')
      return true
    },
  )
})
