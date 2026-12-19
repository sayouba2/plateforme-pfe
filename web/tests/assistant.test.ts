import assert from 'node:assert/strict'
import test from 'node:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { AssistantAnswerContent } from '../src/components/assistant/assistantAnswerContent.ts'
import { createAssistantService } from '../src/services/assistantService.ts'
import { createHttpClient } from '../src/services/httpClient.ts'
import { ApiClientError } from '../src/types/auth.ts'

test('service assistant F44/F04 (#52, #53, #73, #64-#66) : CSRF, gestion documentaire, query et erreurs 429/504', async () => {
  const calls: Array<{ url: string; method: string; csrf: string | null }> = []

  const fakeFetch: typeof fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input.toString()
    const headers = (init?.headers ?? {}) as Record<string, string>
    calls.push({ url, method: init?.method ?? 'GET', csrf: headers['X-CSRFToken'] ?? null })

    if (url.endsWith('/auth/csrf')) return new Response(null, { status: 204 })
    if (url.includes('/admin/assistant/documents?page=1')) {
      return Response.json({ count: 1, next: null, previous: null, results: [{ id: 1 }] })
    }
    if (url.endsWith('/admin/assistant/documents')) {
      return Response.json({ id: 2, titre: 'Guide FST', statut: 'indexe', nombre_fragments: 3 }, { status: 201 })
    }
    if (url.endsWith('/admin/assistant/documents/2/roles')) {
      return Response.json({ id: 2, roles_autorises: ['administrateur'] })
    }
    if (url.endsWith('/admin/assistant/documents/2/withdraw')) {
      return Response.json({ id: 2, statut: 'retire' })
    }
    if (url.endsWith('/assistant/query')) {
      const parsed = JSON.parse(String(init?.body ?? '{}')) as { question?: string }
      if (parsed.question === 'rate-limit') {
        return Response.json({ detail: 'Trop de requêtes.', code: 'THROTTLED' }, { status: 429 })
      }
      if (parsed.question === 'timeout') {
        return Response.json({ detail: 'Timeout.', code: 'ASSISTANT_TIMEOUT' }, { status: 504 })
      }
      return Response.json({
        reponse: 'Durée : 4 à 6 mois.',
        sans_source: false,
        sources: [{ fragment_id: 1, document_id: 2, document_titre: 'Guide FST', extrait: '4 à 6 mois.' }],
        avertissement: 'Réponse indicative.',
        indicatif: true,
        modele_version: 'local-extractive-v1',
        prompt_version: 'rag-v1.0',
      })
    }
    return new Response(null, { status: 404 })
  }

  const httpClient = createHttpClient('/api/v1', {
    fetchImpl: fakeFetch,
    getCookieString: () => 'csrftoken=csrf-rag-test',
    origin: 'http://localhost:5173',
  })
  const service = createAssistantService({
    config: { apiBaseUrl: '/api/v1', useMocks: false },
    httpClient,
  })

  assert.equal((await service.listDocuments(1)).count, 1)
  assert.equal(
    (
      await service.addDocument({
        titre: 'Guide FST',
        contenu: 'Durée réglementaire 4 à 6 mois.',
        source_format: 'text',
        roles_autorises: ['etudiant'],
        attestation_sans_donnees_personnelles: true,
      })
    ).id,
    2,
  )
  assert.deepEqual(
    (await service.updateDocumentRoles(2, ['administrateur'])).roles_autorises,
    ['administrateur'],
  )
  assert.equal((await service.withdrawDocument(2)).statut, 'retire')
  assert.equal((await service.query('Durée stage ?')).sans_source, false)

  await assert.rejects(
    () => service.query('rate-limit'),
    (err: unknown) => err instanceof ApiClientError && err.status === 429 && err.code === 'THROTTLED',
  )
  await assert.rejects(
    () => service.query('timeout'),
    (err: unknown) => err instanceof ApiClientError && err.status === 504,
  )

  const writeCalls = calls.filter((c) => c.method !== 'GET')
  assert.ok(writeCalls.length >= 4)
  assert.ok(writeCalls.every((c) => c.csrf === 'csrf-rag-test'))
})

test('AS-ADM11 / LLM10 (#65) : une réponse RAG contenant du HTML/script est strictement échappée en texte brut', () => {
  const html = renderToStaticMarkup(
    createElement(AssistantAnswerContent, {
      answer: {
        reponse: 'Résultat <script>alert(1)</script> <img src=x onerror=alert(2)>',
        sans_source: false,
        sources: [
          {
            fragment_id: 1,
            document_id: 1,
            document_titre: '<b>Titre</b>',
            extrait: '<svg onload=alert(3)>',
          },
        ],
        avertissement: 'Réponse indicative.',
        indicatif: true,
        modele_version: 'llama3.2:3b',
        prompt_version: 'rag-v1.0',
      },
    }),
  )
  assert.ok(!html.includes('<script>'))
  assert.ok(!html.includes('<img'))
  assert.ok(!html.includes('<svg'))
  assert.ok(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'))
  assert.ok(html.includes('&lt;b&gt;Titre&lt;/b&gt;'))
  assert.ok(html.includes('&lt;svg onload=alert(3)&gt;'))
  assert.match(html, /<details class="assistant-chat-sources"><summary>Sources citées \(1\)<\/summary>/)
})

test('une réponse sans source indique qu’aucun passage n’est cité', () => {
  const html = renderToStaticMarkup(
    createElement(AssistantAnswerContent, {
      answer: {
        reponse: 'Je ne sais pas.',
        sans_source: true,
        sources: [],
        avertissement: 'Réponse indicative.',
        indicatif: true,
        modele_version: 'local-extractive-v1',
        prompt_version: 'rag-v1.0',
      },
    }),
  )
  assert.match(html, /Je ne sais pas\./)
  assert.match(html, /Aucune source citée/)
  assert.doesNotMatch(html, /<details/)
})
