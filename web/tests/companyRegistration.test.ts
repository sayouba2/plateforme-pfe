import assert from 'node:assert/strict'
import test from 'node:test'
import { createAuthMockDriver } from '../src/mocks/authMock.ts'
import { createAuthService } from '../src/services/authService.ts'
import { createHttpClient } from '../src/services/httpClient.ts'
import { ApiClientError, type CompanyRegistrationPayload } from '../src/types/auth.ts'
import {
  hasFormErrors,
  isValidIceChecksum,
  validateCompanyRegistration,
  type CompanyRegistrationFormValues,
} from '../src/validation/authValidation.ts'

const validForm: CompanyRegistrationFormValues = {
  lastName: 'Bennani',
  firstName: 'Karim',
  email: 'rh@atlas-fictif.ma',
  companyName: 'Atlas Tech (fictif)',
  companySector: 'Cybersécurité',
  companyCity: 'Marrakech',
  companyLegalForm: 'SARL',
  companyIce: '001234567000062',
  companyIf: '12345678',
  companyRc: 'RC 45678 - Marrakech',
  companyAddress: '12 Bd Mohammed VI, Marrakech',
  password: 'MotDePasseEntreprise2026!',
  confirmPassword: 'MotDePasseEntreprise2026!',
  acceptTerms: true,
}

test('inscription entreprise (#129) : valide un e-mail professionnel, les infos juridiques et la clé ICE', () => {
  assert.equal(hasFormErrors(validateCompanyRegistration(validForm)), false)
  assert.equal(isValidIceChecksum('001234567000062'), true)
  assert.equal(isValidIceChecksum('001234567000063'), false)
  assert.equal(isValidIceChecksum('12345'), false)

  const missingCompany = validateCompanyRegistration({ ...validForm, companyName: 'A' })
  assert.ok(missingCompany.companyName)

  const missingLegalForm = validateCompanyRegistration({ ...validForm, companyLegalForm: '' })
  assert.ok(missingLegalForm.companyLegalForm)

  const badIce = validateCompanyRegistration({ ...validForm, companyIce: '12345' })
  assert.ok(badIce.companyIce)

  const badIf = validateCompanyRegistration({ ...validForm, companyIf: '12345' })
  assert.ok(badIf.companyIf)

  const badRc = validateCompanyRegistration({ ...validForm, companyRc: '<script>' })
  assert.ok(badRc.companyRc)

  const shortAddress = validateCompanyRegistration({ ...validForm, companyAddress: 'Rue' })
  assert.ok(shortAddress.companyAddress)

  const badEmail = validateCompanyRegistration({ ...validForm, email: 'invalide' })
  assert.ok(badEmail.email)

  const shortPwd = validateCompanyRegistration({
    ...validForm,
    password: 'court',
    confirmPassword: 'court',
  })
  assert.ok(shortPwd.password)

  const mismatch = validateCompanyRegistration({
    ...validForm,
    confirmPassword: 'AutreMotDePasse2026!',
  })
  assert.ok(mismatch.confirmPassword)

  const noTerms = validateCompanyRegistration({ ...validForm, acceptTerms: false })
  assert.ok(noTerms.acceptTerms)
})

test('inscription & confirmation entreprise API réelle (#129 / AS-ENT00) : CSRF et liste blanche stricte', async () => {
  const calls: { url: string; init: RequestInit }[] = []
  const fetchImpl = (async (url: string | URL | Request, init?: RequestInit) => {
    const urlStr = String(url)
    calls.push({ url: urlStr, init: init ?? {} })
    if (urlStr.endsWith('/auth/csrf')) {
      return new Response(null, { status: 204 })
    }
    if (urlStr.endsWith('/auth/register/company')) {
      return Response.json(
        { detail: "Si l'adresse est admissible, un e-mail vient d'être envoyé." },
        { status: 201 },
      )
    }
    return new Response(null, { status: 204 })
  }) as typeof fetch

  const httpClient = createHttpClient('/api/v1', {
    fetchImpl,
    getCookieString: () => 'csrftoken=jeton-csrf-fictif',
    origin: 'http://localhost:5173',
  })
  const service = createAuthService({
    config: { apiBaseUrl: '/api/v1', useMocks: false },
    httpClient,
  })

  // Même si des champs privilégiés sont injectés dans l'objet, le client ne les envoie jamais.
  const payloadWithExtra = {
    email: '  RH@ATLAS-FICTIF.MA  ',
    first_name: ' Karim ',
    last_name: ' Bennani ',
    password: 'MotDePasseEntreprise2026!',
    company_name: ' Atlas Tech (fictif) ',
    company_sector: ' Cybersécurité ',
    company_city: ' Marrakech ',
    company_legal_form: 'SARL',
    company_ice: ' 001234567000062 ',
    company_if: ' 12345678 ',
    company_rc: ' RC 45678 - Marrakech ',
    company_address: ' 12 Bd Mohammed VI, Marrakech ',
    role: 'administrateur',
    is_active: true,
    est_validee: true,
  } as unknown as CompanyRegistrationPayload

  const res = await service.registerCompany(payloadWithExtra)
  assert.match(res.detail, /e-mail/)

  await service.confirmCompanyEmail('jeton-entreprise-valide')

  const registerCall = calls.find((c) => c.url.endsWith('/auth/register/company'))
  assert.ok(registerCall)
  assert.equal(registerCall.init.method, 'POST')
  assert.equal(
    (registerCall.init.headers as Record<string, string>)['X-CSRFToken'],
    'jeton-csrf-fictif',
  )
  const sentBody = JSON.parse(String(registerCall.init.body)) as Record<string, unknown>
  assert.deepEqual(Object.keys(sentBody).sort(), [
    'company_address',
    'company_city',
    'company_ice',
    'company_if',
    'company_legal_form',
    'company_name',
    'company_rc',
    'company_sector',
    'email',
    'first_name',
    'last_name',
    'password',
  ])
  assert.equal(sentBody.email, 'rh@atlas-fictif.ma')
  assert.equal(sentBody.company_name, 'Atlas Tech (fictif)')
  assert.equal(sentBody.company_ice, '001234567000062')
  assert.equal(sentBody.company_legal_form, 'SARL')

  const confirmCall = calls.find((c) => c.url.endsWith('/auth/register/company/confirm'))
  assert.ok(confirmCall)
  assert.equal(confirmCall.init.method, 'POST')
  assert.deepEqual(JSON.parse(String(confirmCall.init.body)), {
    token: 'jeton-entreprise-valide',
  })
})

test('inscription & confirmation entreprise mock : réponse uniforme et refus sur jeton invalide', async () => {
  const mockDriver = createAuthMockDriver({ latencyMs: 0, persistDemoSession: false })
  const service = createAuthService({
    config: { apiBaseUrl: '/api/v1', useMocks: true },
    mockDriver,
  })

  const res = await service.registerCompany({
    email: validForm.email,
    first_name: validForm.firstName,
    last_name: validForm.lastName,
    password: validForm.password,
    company_name: validForm.companyName,
    company_sector: validForm.companySector,
    company_city: validForm.companyCity,
    company_legal_form: 'SARL',
    company_ice: validForm.companyIce,
    company_if: validForm.companyIf,
    company_rc: validForm.companyRc,
    company_address: validForm.companyAddress,
  })
  assert.match(res.detail, /e-mail/)

  await assert.rejects(
    () => service.confirmCompanyEmail('jeton-invalide'),
    (error: unknown) =>
      error instanceof ApiClientError &&
      error.status === 422 &&
      error.code === 'CONFIRMATION_LINK_INVALID',
  )
})
