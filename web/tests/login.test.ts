import assert from 'node:assert/strict'
import test from 'node:test'
import { evaluateRouteAccess } from '../src/auth/routeGuard.ts'
import { createTokenStore } from '../src/auth/tokenStore.ts'
import { createAuthMockDriver } from '../src/mocks/authMock.ts'
import { createAuthService } from '../src/services/authService.ts'
import { createHttpClient } from '../src/services/httpClient.ts'
import { ApiClientError, type AuthenticatedUser } from '../src/types/auth.ts'
import { hasFormErrors, validateLoginForm } from '../src/validation/authValidation.ts'

const VALID_TEST_SECRET = 'x'.repeat(16)

function createMockService() {
  const mockDriver = createAuthMockDriver({ latencyMs: 0, persistDemoSession: false })
  const tokenStore = createTokenStore()
  const service = createAuthService({
    config: { apiBaseUrl: '/api/v1', useMocks: true },
    tokenStore,
    mockDriver,
  })
  return { service, mockDriver, tokenStore }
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

test('connexion réussie : stocke l’access token uniquement en mémoire et récupère /me', async () => {
  const { service, tokenStore } = createMockService()

  const user = await service.login('etudiant.test@uca.ac.ma', VALID_TEST_SECRET)

  assert.equal(user.email, 'etudiant.test@uca.ac.ma')
  assert.equal(user.role, 'STUDENT')
  assert.equal(user.status, 'ACTIVE')
  assert.ok(tokenStore.getAccessToken())
  assert.equal(service.getAccessToken(), tokenStore.getAccessToken())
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

test('connexion refusée : compte désactivé (403 ACCOUNT_NOT_ACTIVE) et débit limité (429)', async () => {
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
      assert.equal(error.retryAfterSeconds, 60)
      return true
    },
  )
})

test('protection de route : refuse l’accès sans authentification ou avec un autre rôle', () => {
  assert.deepEqual(evaluateRouteAccess('loading', null, 'STUDENT'), { action: 'loading' })
  assert.deepEqual(evaluateRouteAccess('unauthenticated', null, 'STUDENT'), {
    action: 'redirect',
    to: '/login',
  })

  const companyUser: AuthenticatedUser = {
    id: 3,
    email: 'responsable.test@example.ma',
    first_name: 'Nadia',
    last_name: 'Tazi',
    role: 'COMPANY_MANAGER',
    status: 'ACTIVE',
  }
  assert.deepEqual(evaluateRouteAccess('authenticated', companyUser, 'STUDENT'), {
    action: 'forbidden',
  })

  const studentUser: AuthenticatedUser = {
    id: 1,
    email: 'etudiant.test@uca.ac.ma',
    first_name: 'Salma',
    last_name: 'El Amrani',
    role: 'STUDENT',
    status: 'ACTIVE',
  }
  assert.deepEqual(evaluateRouteAccess('authenticated', studentUser, 'STUDENT'), {
    action: 'allow',
  })
})

test('renouvellement et expiration de session : restaure via refresh, puis déconnecte proprement', async () => {
  const { service, mockDriver, tokenStore } = createMockService()

  // Sans session active, restoreSession() retourne null (redirection vers /login).
  assert.equal(await service.restoreSession(), null)

  await service.login('etudiant.test@uca.ac.ma', VALID_TEST_SECRET)
  const initialToken = tokenStore.getAccessToken()
  assert.ok(initialToken)

  // Simule une expiration de l'access token : getMe() déclenche refresh() automatiquement.
  mockDriver.expireAccessTokenForTest()
  const refreshedProfile = await service.getMe()
  assert.equal(refreshedProfile.email, 'etudiant.test@uca.ac.ma')
  assert.notEqual(tokenStore.getAccessToken(), initialToken)

  // Déconnexion : révoque côté mock et efface le token en mémoire.
  await service.logout()
  assert.equal(tokenStore.getAccessToken(), null)
  assert.equal(await service.restoreSession(), null)
})

test('expiration complète : si refresh échoue sur 401, notifie les abonnés et vide le jeton', async () => {
  const { service, mockDriver, tokenStore } = createMockService()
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
      return true
    },
  )

  assert.equal(expiredTriggered, true)
  assert.equal(tokenStore.getAccessToken(), null)
})

test('mode HTTP réel : envoie credentials include, Authorization Bearer, refresh et logout sur /api/v1', async () => {
  const calls: Array<{ url: string; method: string; authHeader: string | null; credentials?: RequestCredentials }> = []
  let meAttempts = 0

  const fakeFetch: typeof fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input.toString()
    const headers = (init?.headers ?? {}) as Record<string, string>
    calls.push({
      url,
      method: init?.method ?? 'GET',
      authHeader: headers.Authorization ?? null,
      ...(init?.credentials !== undefined ? { credentials: init.credentials } : {}),
    })

    if (url === '/api/v1/auth/login') {
      return new Response(JSON.stringify({ access_token: 'jwt-1', expires_in: 900 }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    }
    if (url === '/api/v1/me') {
      meAttempts += 1
      if (meAttempts === 2) {
        return new Response(JSON.stringify({ code: 'TOKEN_INVALID_OR_EXPIRED' }), {
          status: 401,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      return new Response(
        JSON.stringify({
          id: 1,
          email: 'etudiant.test@uca.ac.ma',
          first_name: 'Salma',
          last_name: 'El Amrani',
          role: 'STUDENT',
          status: 'ACTIVE',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      )
    }
    if (url === '/api/v1/auth/refresh') {
      return new Response(JSON.stringify({ access_token: 'jwt-2', expires_in: 900 }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    }
    if (url === '/api/v1/auth/logout') {
      return new Response(null, { status: 204 })
    }
    return new Response(null, { status: 404 })
  }

  const service = createAuthService({
    config: { apiBaseUrl: '/api/v1', useMocks: false },
    httpClient: createHttpClient('/api/v1', fakeFetch),
  })

  await service.login('etudiant.test@uca.ac.ma', VALID_TEST_SECRET)
  const refreshedMe = await service.getMe()
  assert.equal(refreshedMe.email, 'etudiant.test@uca.ac.ma')
  await service.logout()

  assert.equal(calls[0]?.url, '/api/v1/auth/login')
  assert.equal(calls[0]?.credentials, 'include')
  assert.equal(calls[1]?.url, '/api/v1/me')
  assert.equal(calls[1]?.authHeader, 'Bearer jwt-1')
  assert.equal(calls[2]?.url, '/api/v1/me')
  assert.equal(calls[3]?.url, '/api/v1/auth/refresh')
  assert.equal(calls[4]?.url, '/api/v1/me')
  assert.equal(calls[4]?.authHeader, 'Bearer jwt-2')
  assert.equal(calls[5]?.url, '/api/v1/auth/logout')
  assert.equal(calls[5]?.authHeader, 'Bearer jwt-2')
})
