import assert from 'node:assert/strict'
import test from 'node:test'
import { createHttpClient } from '../src/services/httpClient.ts'
import { createInternshipsService } from '../src/services/internshipsService.ts'
import { ApiClientError } from '../src/types/auth.ts'

test('service admin F41/F42/ADM-07 (#46, #47, #49, #60-#62) : CSRF, confirmation stricte et URL CV API', async () => {
  const calls: Array<{
    url: string
    method: string
    csrf: string | null
    body: Record<string, unknown> | null
  }> = []

  const fakeFetch: typeof fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input.toString()
    const headers = (init?.headers ?? {}) as Record<string, string>
    const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : null
    calls.push({
      url,
      method: init?.method ?? 'GET',
      csrf: headers['X-CSRFToken'] ?? null,
      body,
    })

    if (url.endsWith('/auth/csrf')) return new Response(null, { status: 204 })
    if (url.includes('/admin/conventions?')) {
      return Response.json({ count: 1, next: null, previous: null, results: [{ id: 10 }] })
    }
    if (url.endsWith('/admin/conventions/10/validate')) {
      return Response.json({ id: 10, statut: 'validee', stage_id: 21 })
    }
    if (url.endsWith('/admin/conventions/11/reject')) {
      return Response.json({ id: 11, statut: 'rejetee', stage_id: null })
    }
    if (url.endsWith('/admin/stages/21/assign-supervisor')) {
      return Response.json({
        id: 21,
        encadrant_academique: { id: 5, first_name: 'Hassan', last_name: 'Fictif', email: 'h@uca.ac.ma' },
        historique_affectations: [],
      })
    }
    if (url.includes('/admin/applications')) {
      return Response.json({ count: 1, next: null, previous: null, results: [{ id: 33 }] })
    }
    return new Response(null, { status: 404 })
  }

  const httpClient = createHttpClient('/api/v1', {
    fetchImpl: fakeFetch,
    getCookieString: () => 'csrftoken=csrf-internships-test',
    origin: 'http://localhost:5173',
  })
  const service = createInternshipsService({
    config: { apiBaseUrl: '/api/v1', useMocks: false },
    httpClient,
  })

  const convs = await service.listAdminConventions({ statut: 'approuvee', page: 1 })
  assert.equal(convs.count, 1)

  const validated = await service.validateConvention(10)
  assert.equal(validated.statut, 'validee')
  assert.equal(validated.stage_id, 21)

  const rejected = await service.rejectConvention(11, 'Dates manquantes')
  assert.equal(rejected.statut, 'rejetee')

  const assigned = await service.assignSupervisor(21, 5)
  assert.equal(assigned.encadrant_academique?.id, 5)

  const apps = await service.listAdminApplications({ statut: 'acceptee' })
  assert.equal(apps.count, 1)
  assert.equal(service.cvDownloadUrl(33), '/api/v1/applications/33/cv')

  const validateCall = calls.find((c) => c.url.endsWith('/admin/conventions/10/validate'))
  assert.equal(validateCall?.csrf, 'csrf-internships-test')
  assert.deepEqual(validateCall?.body, { confirmation: true })

  const rejectCall = calls.find((c) => c.url.endsWith('/admin/conventions/11/reject'))
  assert.equal(rejectCall?.csrf, 'csrf-internships-test')
  assert.deepEqual(rejectCall?.body, { confirmation: true, motif: 'Dates manquantes' })

  const assignCall = calls.find((c) => c.url.endsWith('/admin/stages/21/assign-supervisor'))
  assert.equal(assignCall?.csrf, 'csrf-internships-test')
  assert.deepEqual(assignCall?.body, { encadrant_id: 5, confirmation: true })
})

test('service encadrant ENC-03 / ENC-04 (#39, #40) : liste paginée et propagation 404 BOLA / 409 conflit', async () => {
  const fakeFetch: typeof fetch = async (input) => {
    const url = typeof input === 'string' ? input : input.toString()
    if (url.endsWith('/auth/csrf')) return new Response(null, { status: 204 })
    if (url.endsWith('/supervisor/stages?page=1')) {
      return Response.json({
        count: 1,
        next: null,
        previous: null,
        results: [
          {
            id: 21,
            statut: 'en_cours',
            date_debut: '2026-03-01',
            student_first_name: 'Salma',
            student_last_name: 'Fictif',
            company_name: 'Atlas Lab (fictif)',
            offer_title: 'PFE Sécurité',
            convention_statut: 'validee',
          },
        ],
      })
    }
    if (url.endsWith('/supervisor/stages/999')) {
      return Response.json({ detail: 'Ressource introuvable.', code: 'NOT_FOUND' }, { status: 404 })
    }
    if (url.endsWith('/admin/conventions/10/validate')) {
      return Response.json({ detail: 'Transition interdite.', code: 'INVALID_STATE' }, { status: 409 })
    }
    return new Response(null, { status: 404 })
  }

  const httpClient = createHttpClient('/api/v1', {
    fetchImpl: fakeFetch,
    getCookieString: () => 'csrftoken=csrf-enc-test',
    origin: 'http://localhost:5173',
  })
  const service = createInternshipsService({
    config: { apiBaseUrl: '/api/v1', useMocks: false },
    httpClient,
  })

  const list = await service.listSupervisorStages(1)
  assert.equal(list.count, 1)
  assert.equal(list.results[0]?.student_first_name, 'Salma')

  await assert.rejects(
    () => service.getSupervisorStage(999),
    (err: unknown) => err instanceof ApiClientError && err.status === 404 && err.code === 'NOT_FOUND',
  )

  await assert.rejects(
    () => service.validateConvention(10),
    (err: unknown) =>
      err instanceof ApiClientError && err.status === 409 && err.code === 'INVALID_STATE',
  )
})

test('service encadrant ENC-05..10 (#41, #48, #68-#71) : convention, CV, rapports, commentaires et notation CSRF', async () => {
  const calls: Array<{ url: string; csrf: string | null; body: Record<string, unknown> | null }> =
    []

  const fakeFetch: typeof fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input.toString()
    const headers = (init?.headers ?? {}) as Record<string, string>
    const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : null
    calls.push({ url, csrf: headers['X-CSRFToken'] ?? null, body })
    if (url.endsWith('/auth/csrf')) return new Response(null, { status: 204 })
    if (url.endsWith('/supervisor/stages/21/convention')) {
      return Response.json({ id: 10, statut: 'validee', mission: 'Mission PFE' })
    }
    if (url.endsWith('/supervisor/stages/21/reports')) {
      return Response.json({ count: 1, next: null, previous: null, results: [{ id: 5 }] })
    }
    if (url.endsWith('/supervisor/reports/5/comments')) {
      return Response.json({ id: 9, rapport_id: 5, contenu: 'Très bien' }, { status: 201 })
    }
    if (url.endsWith('/supervisor/stages/21/grade')) {
      return Response.json({
        stage_id: 21,
        stage_statut: 'evalue',
        note_academique: '17.50',
        appreciation_academique: 'Solide',
        notee_le: '2026-12-18T10:00:00Z',
        finalisee: true,
      })
    }
    if (url.endsWith('/supervisor/stages/21/evaluation')) {
      return Response.json({
        stage_id: 21,
        stage_statut: 'evalue',
        finalisee: true,
        note_academique: '17.50',
        note_entreprise: '18.00',
      })
    }
    return new Response(null, { status: 404 })
  }

  const httpClient = createHttpClient('/api/v1', {
    fetchImpl: fakeFetch,
    getCookieString: () => 'csrftoken=csrf-enc-doc',
    origin: 'http://localhost:5173',
  })
  const service = createInternshipsService({
    config: { apiBaseUrl: '/api/v1', useMocks: false },
    httpClient,
  })

  assert.equal((await service.getSupervisorStageConvention(21)).statut, 'validee')
  assert.equal(service.supervisorStageCvUrl(21), '/api/v1/supervisor/stages/21/cv')
  assert.equal(service.reportDownloadUrl(5), '/api/v1/reports/5/download')
  assert.equal((await service.listSupervisorStageReports(21)).count, 1)
  assert.equal((await service.commentReport(5, 'Très bien')).id, 9)
  assert.equal((await service.gradeStage(21, '17.50', 'Solide')).finalisee, true)
  assert.equal((await service.getSupervisorStageEvaluation(21)).note_entreprise, '18.00')

  const commentCall = calls.find((c) => c.url.endsWith('/supervisor/reports/5/comments'))
  assert.equal(commentCall?.csrf, 'csrf-enc-doc')
  assert.deepEqual(commentCall?.body, { contenu: 'Très bien' })

  const gradeCall = calls.find((c) => c.url.endsWith('/supervisor/stages/21/grade'))
  assert.equal(gradeCall?.csrf, 'csrf-enc-doc')
  assert.deepEqual(gradeCall?.body, { note: '17.50', appreciation: 'Solide' })
})

test('service admin R4 : liste les tuteurs actifs du stage et réaffecte avec confirmation CSRF', async () => {
  const calls: Array<{ url: string; method: string; csrf: string | null; body: unknown }> = []

  const fakeFetch: typeof fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input.toString()
    const headers = (init?.headers ?? {}) as Record<string, string>
    calls.push({
      url,
      method: init?.method ?? 'GET',
      csrf: headers['X-CSRFToken'] ?? null,
      body: init?.body ? JSON.parse(String(init.body)) : null,
    })
    if (url.endsWith('/auth/csrf')) return new Response(null, { status: 204 })
    if (url.endsWith('/admin/stages/21/tutors')) {
      return Response.json({
        results: [
          {
            id: 44,
            email: 'tuteur@atlas.ma',
            first_name: 'Karim',
            last_name: 'Tazi',
            poste: 'Lead Tech',
            is_active: true,
            cree_le: '2026-12-19T12:00:00Z',
          },
        ],
      })
    }
    if (url.endsWith('/admin/stages/21/assign-tutor')) {
      const payload = init?.body ? (JSON.parse(String(init.body)) as { tuteur_id?: number }) : {}
      if (payload.tuteur_id === 999) {
        return Response.json(
          { code: 'INVALID_TUTOR_TARGET', detail: 'Tuteur non rattaché à cette entreprise.' },
          { status: 422 },
        )
      }
      return Response.json({
        id: 21,
        tuteur_entreprise: {
          id: 44,
          first_name: 'Karim',
          last_name: 'Tazi',
          email: 'tuteur@atlas.ma',
        },
        historique_affectations: [],
      })
    }
    return new Response(null, { status: 404 })
  }

  const httpClient = createHttpClient('/api/v1', {
    fetchImpl: fakeFetch,
    getCookieString: () => 'csrftoken=csrf-r4-tutor',
    origin: 'http://localhost:5173',
  })
  const service = createInternshipsService({
    config: { apiBaseUrl: '/api/v1', useMocks: false },
    httpClient,
  })

  const tutors = await service.listStageTutors(21)
  assert.equal(tutors.length, 1)
  assert.equal(tutors[0]?.id, 44)

  const assigned = await service.assignStageTutor(21, 44)
  assert.equal(assigned.tuteur_entreprise?.id, 44)

  const assignCall = calls.find((c) => c.url.endsWith('/admin/stages/21/assign-tutor'))
  assert.equal(assignCall?.csrf, 'csrf-r4-tutor')
  assert.deepEqual(assignCall?.body, { tuteur_id: 44, confirmation: true })

  await assert.rejects(
    () => service.assignStageTutor(21, 999),
    (err: unknown) =>
      err instanceof ApiClientError && err.status === 422 && err.code === 'INVALID_TUTOR_TARGET',
  )
})
