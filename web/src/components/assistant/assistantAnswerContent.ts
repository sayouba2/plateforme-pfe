import { createElement } from 'react'
import type { RagQueryResponse } from '../../types/assistant.ts'

export function AssistantAnswerContent({ answer }: { readonly answer: RagQueryResponse }) {
  return createElement(
    'div',
    { className: 'assistant-chat-answer' },
    createElement('p', { className: 'assistant-chat-answer-text' }, answer.reponse),
    answer.sources.length > 0
      ? createElement(
          'details',
          { className: 'assistant-chat-sources' },
          createElement('summary', null, `Sources citées (${answer.sources.length})`),
          createElement(
            'ul',
            { role: 'list' },
            answer.sources.map((src) =>
              createElement(
                'li',
                { key: src.fragment_id },
                createElement('strong', null, src.document_titre),
                createElement('p', null, src.extrait),
              ),
            ),
          ),
        )
      : createElement('p', { className: 'assistant-chat-no-sources' }, 'Aucune source citée'),
  )
}
