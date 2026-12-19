import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import test from 'node:test'
import { homePathFor } from '../src/auth/routeGuard.ts'
import { createAccountService } from '../src/services/accountService.ts'
import { createHttpClient } from '../src/services/httpClient.ts'
import { ApiClientError, type ProfileUpdatePayload } from '../src/types/auth.ts'

test('routeGuard (#37) : redirige encadrant_academique vers /espace-encadrant', () => {
  assert.equal(homePathFor('encadrant_academique'), '/espace-encadrant')
  assert.equal(homePathFor('administrateur'), '/administration')
  assert.equal(homePathFor('responsable_entreprise'), '/espace-entreprise')
})

test('accountService (#43, #57, #38) : updateProfile applique une liste blanche stricte avec CSRF', async () => {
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
      return Response.json({
        id: 1,
        email: 'admin@uca.ac.ma',
        first_name: 'Samira',
        last_name: 'El Idrissi',
        role: 'administrateur',
        mfa_actif: true,
        mfa_verifie: true,
        mfa_requis: true,
      })
    },
    getCookieString: () => 'csrftoken=csrf-profil-test',
    origin: 'http://localhost:5173',
  })

  const service = createAccountService({
    config: { apiBaseUrl: '/api/v1', useMocks: false },
    httpClient,
  })

  const forgedPayload = {
    first_name: ' Samira ',
    last_name: ' El Idrissi ',
    role: 'administrateur',
    is_staff: true,
    is_active: true,
  } as unknown as ProfileUpdatePayload

  const updated = await service.updateProfile(forgedPayload)
  assert.equal(updated.first_name, 'Samira')
  const patchCall = calls.find((c) => c.method === 'PATCH')
  assert.ok(patchCall)
  assert.equal(patchCall.csrf, 'csrf-profil-test')
  assert.deepEqual(patchCall.body, { first_name: 'Samira', last_name: 'El Idrissi' })
})

test('accountService (#42, #55, #44, #58) : MFA, reset F05 et propagation MFA_REQUIRED', async () => {
  const calls: Array<{ url: string; method: string; body: unknown }> = []
  const httpClient = createHttpClient('/api/v1', {
    fetchImpl: async (input, init) => {
      const url = String(input)
      calls.push({
        url,
        method: init?.method ?? 'GET',
        body: init?.body ? JSON.parse(String(init.body)) : null,
      })
      if (url.endsWith('/auth/csrf')) return new Response(null, { status: 204 })
      if (url.endsWith('/auth/mfa/setup')) {
        return Response.json({ secret: 'A'.repeat(32), otpauth_uri: 'otpauth://totp/test' })
      }
      if (url.endsWith('/auth/mfa/verify')) {
        return Response.json({ mfa_actif: true, mfa_verifie: true, methode: 'totp' })
      }
      if (url.endsWith('/auth/password-reset/request')) {
        return Response.json({ detail: 'Si un compte actif correspond…' })
      }
      if (url.endsWith('/auth/password-reset/confirm')) {
        return new Response(null, { status: 204 })
      }
      if (url.endsWith('/supervisor/me')) {
        return Response.json({ code: 'MFA_REQUIRED' }, { status: 403 })
      }
      return new Response(null, { status: 404 })
    },
    getCookieString: () => 'csrftoken=csrf-mfa-test',
    origin: 'http://localhost:5173',
  })

  const service = createAccountService({
    config: { apiBaseUrl: '/api/v1', useMocks: false },
    httpClient,
  })

  const setup = await service.setupMfa()
  assert.equal(setup.otpauth_uri, 'otpauth://totp/test')

  const verified = await service.verifyMfa(' 123456 ')
  assert.equal(verified.mfa_verifie, true)

  const resetReq = await service.requestPasswordReset(' ADMIN@UCA.AC.MA ')
  assert.match(resetReq.detail, /compte/)

  await service.confirmPasswordReset({
    token: randomUUID(),
    new_password: `Pfe-${randomUUID()}`,
  })

  await assert.rejects(
    () => service.getSupervisorProfile(),
    (err: unknown) => err instanceof ApiClientError && err.status === 403 && err.code === 'MFA_REQUIRED',
  )

  const resetCall = calls.find((c) => c.url.endsWith('/auth/password-reset/request'))
  assert.deepEqual(resetCall?.body, { email: 'admin@uca.ac.ma' })
})
