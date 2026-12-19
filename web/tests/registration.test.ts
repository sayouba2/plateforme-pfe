import assert from 'node:assert/strict'
import test from 'node:test'
import { createAuthMockDriver } from '../src/mocks/authMock.ts'
import { createAuthService } from '../src/services/authService.ts'
import { createHttpClient } from '../src/services/httpClient.ts'
import { ApiClientError } from '../src/types/auth.ts'

test('le service web ne propose plus de créer un compte étudiant', () => {
  assert.equal('registerStudent' in createAuthService(), false)
})

test('confirmation étudiante mock : accepte les liens valides et rejette les liens invalides', async () => {
  const mockDriver = createAuthMockDriver({ latencyMs: 0, persistDemoSession: false })
  const service = createAuthService({
    config: { apiBaseUrl: '/api/v1', useMocks: true },
    mockDriver,
  })

  await service.confirmStudentEmail('jeton-valide-fictif')

  await assert.rejects(
    () => service.confirmStudentEmail('jeton-invalide'),
    (error: unknown) => {
      assert.ok(error instanceof ApiClientError)
      assert.equal(error.status, 422)
      assert.equal(error.code, 'CONFIRMATION_LINK_INVALID')
      return true
    },
  )
})

test('confirmation étudiante : envoie uniquement le jeton de confirmation avec la protection CSRF', async () => {
  const calls: Array<{
    url: string
    method: string
    csrfHeader: string | null
    body: Record<string, unknown> | null
    credentials: RequestCredentials | undefined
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
    })

    if (url.endsWith('/auth/csrf')) {
      return new Response(null, { status: 204 })
    }
    if (url.endsWith('/auth/register/student/confirm')) {
      return new Response(null, { status: 204 })
    }
    return new Response(null, { status: 404 })
  }

  const httpClient = createHttpClient('/api/v1', {
    fetchImpl: fakeFetch,
    getCookieString: () => 'csrftoken=csrf-test-123',
    origin: 'http://localhost:5173',
  })

  const service = createAuthService({
    config: { apiBaseUrl: '/api/v1', useMocks: false },
    httpClient,
  })

  await service.confirmStudentEmail('token-fictif')

  assert.equal(calls.length, 2)
  assert.equal(calls[0]?.method, 'GET')
  assert.equal(calls[0]?.url, 'http://localhost:5173/api/v1/auth/csrf')
  assert.equal(calls[1]?.method, 'POST')
  assert.equal(calls[1]?.url, 'http://localhost:5173/api/v1/auth/register/student/confirm')
  assert.equal(calls[1]?.csrfHeader, 'csrf-test-123')
  assert.equal(calls[1]?.credentials, 'same-origin')
  assert.deepEqual(calls[1]?.body, { token: 'token-fictif' })
})
