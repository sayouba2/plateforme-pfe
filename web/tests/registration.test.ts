import assert from 'node:assert/strict'
import test from 'node:test'
import { createAuthMockDriver } from '../src/mocks/authMock.ts'
import { createAuthService } from '../src/services/authService.ts'
import { createHttpClient } from '../src/services/httpClient.ts'
import { ApiClientError } from '../src/types/auth.ts'
import {
  hasFormErrors,
  isInstitutionalStudentEmail,
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  validateStudentRegistration,
} from '../src/validation/authValidation.ts'

const VALID_SECRET = 'x'.repeat(PASSWORD_MIN_LENGTH + 4)

test('inscription : valide une adresse exacte @uca.ac.ma et refuse les sous-domaines ou domaines externes', () => {
  assert.equal(isInstitutionalStudentEmail('Salma.ElAmrani@uca.ac.ma'), true)
  assert.equal(isInstitutionalStudentEmail('salma@etu.uca.ac.ma'), false)
  assert.equal(isInstitutionalStudentEmail('salma@gmail.com'), false)

  const validErrors = validateStudentRegistration({
    lastName: 'El Amrani',
    firstName: 'Salma',
    email: 'salma@uca.ac.ma',
    password: VALID_SECRET,
    confirmPassword: VALID_SECRET,
    acceptTerms: true,
  })
  assert.equal(hasFormErrors(validErrors), false)

  const subdomainErrors = validateStudentRegistration({
    lastName: 'El Amrani',
    firstName: 'Salma',
    email: 'salma@etu.uca.ac.ma',
    password: VALID_SECRET,
    confirmPassword: VALID_SECRET,
    acceptTerms: true,
  })
  assert.ok(subdomainErrors.email)
})

test('inscription : refuse les mots de passe < 12 ou > 128, différents, et les champs/CGU manquants', () => {
  const shortSecret = 'x'.repeat(PASSWORD_MIN_LENGTH - 1)
  const longSecret = 'x'.repeat(PASSWORD_MAX_LENGTH + 1)

  const shortErrors = validateStudentRegistration({
    lastName: 'El Amrani',
    firstName: 'Salma',
    email: 'salma@uca.ac.ma',
    password: shortSecret,
    confirmPassword: shortSecret,
    acceptTerms: true,
  })
  assert.ok(shortErrors.password)

  const longErrors = validateStudentRegistration({
    lastName: 'El Amrani',
    firstName: 'Salma',
    email: 'salma@uca.ac.ma',
    password: longSecret,
    confirmPassword: longSecret,
    acceptTerms: true,
  })
  assert.ok(longErrors.password)

  const mismatchErrors = validateStudentRegistration({
    lastName: 'El Amrani',
    firstName: 'Salma',
    email: 'salma@uca.ac.ma',
    password: VALID_SECRET,
    confirmPassword: `${VALID_SECRET}z`,
    acceptTerms: true,
  })
  assert.ok(mismatchErrors.confirmPassword)

  const missingErrors = validateStudentRegistration({
    lastName: '',
    firstName: ' ',
    email: '',
    password: '',
    confirmPassword: '',
    acceptTerms: false,
  })
  assert.ok(missingErrors.lastName)
  assert.ok(missingErrors.firstName)
  assert.ok(missingErrors.email)
  assert.ok(missingErrors.password)
  assert.ok(missingErrors.confirmPassword)
  assert.ok(missingErrors.acceptTerms)
})

test('inscription & confirmation mock : exécute le flux complet sans divulguer d’autre compte', async () => {
  const mockDriver = createAuthMockDriver({ latencyMs: 0, persistDemoSession: false })
  const service = createAuthService({
    config: { apiBaseUrl: '/api/v1', useMocks: true },
    mockDriver,
  })

  const response = await service.registerStudent({
    first_name: 'Salma',
    last_name: 'El Amrani',
    email: 'Salma@uca.ac.ma',
    password: VALID_SECRET,
  })
  assert.ok(response.detail.length > 0)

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

test('inscription & confirmation API réelle : récupère CSRF puis appelle POST avec X-CSRFToken sans role ni status', async () => {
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
    if (url.endsWith('/auth/register/student')) {
      return new Response(JSON.stringify({ detail: 'Si l’adresse est admissible, un e-mail vient d’être envoyé.' }), {
        status: 201,
        headers: { 'Content-Type': 'application/json' },
      })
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

  const forgedInput = {
    first_name: ' Salma ',
    last_name: ' El Amrani ',
    email: ' SALMA@UCA.AC.MA ',
    password: VALID_SECRET,
    role: 'administrateur',
    status: 'ACTIVE',
  }

  const regResponse = await service.registerStudent(forgedInput)
  assert.ok(regResponse.detail.length > 0)

  await service.confirmStudentEmail('token-fictif')

  assert.equal(calls[0]?.method, 'GET')
  assert.equal(calls[0]?.url, 'http://localhost:5173/api/v1/auth/csrf')
  assert.equal(calls[1]?.method, 'POST')
  assert.equal(calls[1]?.url, 'http://localhost:5173/api/v1/auth/register/student')
  assert.equal(calls[1]?.csrfHeader, 'csrf-test-123')
  assert.equal(calls[1]?.credentials, 'same-origin')
  assert.deepEqual(Object.keys(calls[1]?.body ?? {}).sort(), [
    'email',
    'first_name',
    'last_name',
    'password',
  ])
  assert.equal(calls[1]?.body?.email, 'salma@uca.ac.ma')
  assert.equal(calls[2]?.url, 'http://localhost:5173/api/v1/auth/csrf')
  assert.equal(calls[3]?.url, 'http://localhost:5173/api/v1/auth/register/student/confirm')
  assert.equal(calls[3]?.csrfHeader, 'csrf-test-123')
  assert.deepEqual(calls[3]?.body, { token: 'token-fictif' })
})
