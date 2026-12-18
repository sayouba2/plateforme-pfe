import { createElement } from 'react'
import type { RagQueryResponse } from '../../types/assistant.ts'

export function AssistantAnswerContent({ answer }: { readonly answer: RagQueryResponse }) {
  return createElement(
    'div',
    { className: 'admin-sous-bloc' },
    createElement('p', { className: 'alerte alerte--info', role: 'status' }, answer.avertissement),
    createElement('p', { className: 'assistant-reponse-texte' }, answer.reponse),
    answer.sources.length > 0
      ? createElement(
          'div',
          null,
          createElement('h3', { className: 'admin-cell-primaire' }, `Sources citées (${answer.sources.length})`),
          createElement(
            'ul',
            null,
            ...answer.sources.map((src) =>
              createElement(
                'li',
                { key: src.fragment_id },
                createElement('strong', null, src.document_titre),
                ` : ${src.extrait}`,
              ),
            ),
          ),
        )
      : null,
    createElement(
      'p',
      { className: 'admin-cell-secondaire' },
      `Modèle : ${answer.modele_version} · Prompt : ${answer.prompt_version}`,
    ),
  )
}
