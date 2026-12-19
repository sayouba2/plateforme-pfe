import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type CompositionEvent,
  type FormEvent,
  type KeyboardEvent,
} from 'react'
import { MARQUE } from '../../config/brand.ts'
import {
  assistantService,
  RAG_MAX_QUESTION_LENGTH,
  type AssistantService,
} from '../../services/assistantService.ts'
import type { RagQueryResponse } from '../../types/assistant.ts'
import { ApiClientError } from '../../types/auth.ts'
import { Icon, type IconName } from '../ui/Icon.tsx'
import { IconButton } from '../ui/IconButton.tsx'
import { AssistantAnswerContent } from './assistantAnswerContent.ts'

interface RegulatoryAssistantBoxProps {
  readonly open: boolean
  readonly headingId: string
  readonly onClose: () => void
  readonly onSessionExpired: () => void
  readonly onMfaRequired: () => void
  readonly service?: Pick<AssistantService, 'query'>
}

type FailedReply = { readonly status: 'failed'; readonly message: string; readonly retryable: boolean }
type AssistantReply =
  | { readonly status: 'pending' }
  | { readonly status: 'answered'; readonly answer: RagQueryResponse }
  | FailedReply

interface ConversationTurn {
  readonly id: number
  readonly question: string
  readonly reply: AssistantReply
}

const suggestedQuestions = [
  { icon: 'clock', text: 'Quelle est la durée d’un stage PFE ?' },
  { icon: 'file', text: 'Comment obtenir une convention de stage ?' },
  { icon: 'clipboard', text: 'Comment se déroule la soutenance de PFE ?' },
] satisfies readonly { readonly icon: IconName; readonly text: string }[]

function describeRequestError(error: unknown): FailedReply {
  const status = 'failed'
  if (error instanceof ApiClientError) {
    if (error.status === 429) {
      const message = error.retryAfterSeconds
        ? `Trop de questions envoyées. Réessayez dans ${error.retryAfterSeconds} s.`
        : 'Trop de questions envoyées. Patientez une minute avant de réessayer.'
      return { status, message, retryable: false }
    }
    if (error.status === 504) {
      return { status, message: 'Le délai de réponse de l’assistant a été dépassé.', retryable: true }
    }
    if (error.status === 503) {
      return { status, message: 'L’assistant est temporairement indisponible. Réessayez dans un instant.', retryable: true }
    }
    if (error.status === 403) {
      const message = error.code === 'CSRF_FAILED'
        ? 'La vérification de sécurité a échoué. Actualisez la page puis réessayez.'
        : 'Votre compte ne peut pas interroger l’assistant.'
      return { status, message, retryable: false }
    }
    if (error.status === 0) {
      return { status, message: 'Impossible de joindre le serveur. Vérifiez votre connexion.', retryable: true }
    }
  }
  return { status, message: 'L’assistant n’a pas pu répondre à votre question.', retryable: true }
}

export function RegulatoryAssistantBox({
  open,
  headingId,
  onClose,
  onSessionExpired,
  onMfaRequired,
  service = assistantService,
}: RegulatoryAssistantBoxProps) {
  const id = useId()
  const [question, setQuestion] = useState('')
  const [formError, setFormError] = useState<string | null>(null)
  const [turns, setTurns] = useState<readonly ConversationTurn[]>([])
  const transcriptRef = useRef<HTMLDivElement>(null)
  const latestTurnRef = useRef<HTMLLIElement>(null)
  const questionRef = useRef<HTMLTextAreaElement>(null)
  const followLatest = useRef(true)
  const nextTurnId = useRef(0)
  const requestPending = useRef(false)
  const active = useRef(false)
  const lastCompositionEndAt = useRef<number | null>(null)
  const lastTurn = turns.at(-1)
  const isQuerying = lastTurn?.reply.status === 'pending'
  const trimmedQuestion = question.trim()

  useEffect(() => {
    active.current = true
    return () => { active.current = false }
  }, [])

  useEffect(() => {
    if (open) {
      questionRef.current?.focus({ preventScroll: true })
    }
  }, [open])

  useLayoutEffect(() => {
    const transcript = transcriptRef.current
    const latestTurn = latestTurnRef.current
    if (open && followLatest.current && transcript && latestTurn) {
      transcript.scrollTop = Math.min(latestTurn.offsetTop, transcript.scrollHeight - transcript.clientHeight)
    }
  }, [open, turns])

  function resetConversation() {
    if (requestPending.current) return
    setTurns([])
    setFormError(null)
    setQuestion('')
    questionRef.current?.focus({ preventScroll: true })
  }

  async function requestAnswer(text: string, retryId?: number) {
    if (requestPending.current) return
    requestPending.current = true
    followLatest.current = true
    const turnId = retryId ?? ++nextTurnId.current
    const pendingTurn: ConversationTurn = { id: turnId, question: text, reply: { status: 'pending' } }

    setFormError(null)
    if (retryId === undefined) {
      setQuestion('')
      setTurns((previous) => [...previous, pendingTurn])
    } else {
      setTurns((previous) => previous.map((turn) => turn.id === turnId ? pendingTurn : turn))
    }
    questionRef.current?.focus({ preventScroll: true })

    function showReply(reply: AssistantReply) {
      setTurns((previous) => previous.map((turn) => turn.id === turnId ? { ...turn, reply } : turn))
    }

    try {
      const answer = await service.query(text)
      if (active.current) showReply({ status: 'answered', answer })
    } catch (error) {
      if (!active.current) return
      if (error instanceof ApiClientError) {
        if (error.status === 401) {
          onSessionExpired()
          return
        }
        if (error.status === 403 && error.code === 'MFA_REQUIRED') {
          onMfaRequired()
          return
        }
      }
      showReply(describeRequestError(error))
    } finally {
      requestPending.current = false
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (requestPending.current) return
    if (trimmedQuestion.length < 3) {
      setFormError('Saisissez au moins 3 caractères.')
      return
    }
    if (trimmedQuestion.length > RAG_MAX_QUESTION_LENGTH) {
      setFormError(`La question est limitée à ${RAG_MAX_QUESTION_LENGTH} caractères.`)
      return
    }
    void requestAnswer(trimmedQuestion)
  }

  function handleCompositionEnd(event: CompositionEvent<HTMLTextAreaElement>) {
    lastCompositionEndAt.current = event.timeStamp
  }

  function handleComposerKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key !== 'Enter' || event.shiftKey) return
    event.preventDefault()
    if (event.nativeEvent.isComposing) return
    if (
      lastCompositionEndAt.current !== null &&
      Math.abs(event.timeStamp - lastCompositionEndAt.current) < 50
    ) {
      return
    }
    if (trimmedQuestion && !isQuerying) event.currentTarget.form?.requestSubmit()
  }

  return (
    <>
      <header className="assistant-chat-header">
        <span className="assistant-chat-emblem"><Icon name="sparkles" size={20} /></span>
        <div className="assistant-chat-header-copy">
          <h2 id={headingId}>Assistant {MARQUE}</h2>
          <p>Règlement et guides des stages</p>
        </div>
        <div className="assistant-chat-header-actions">
          {turns.length > 0 ? (
            <IconButton
              icon="refresh"
              label="Nouvelle conversation"
              className="assistant-chat-header-btn"
              disabled={isQuerying}
              onClick={resetConversation}
            />
          ) : null}
          <IconButton
            icon="close"
            label="Fermer l’assistant"
            className="assistant-chat-header-btn"
            onClick={onClose}
          />
        </div>
      </header>

      <div
        ref={transcriptRef}
        className="assistant-chat-transcript"
        role="region"
        aria-label="Historique de la conversation"
        onScroll={(event) => {
          const { clientHeight, scrollTop, scrollHeight } = event.currentTarget
          followLatest.current = scrollHeight - scrollTop - clientHeight < 48
        }}
      >
        {turns.length === 0 ? (
          <div className="assistant-chat-welcome">
            <span className="assistant-chat-emblem assistant-chat-emblem--welcome"><Icon name="sparkles" size={28} /></span>
            <h3>Comment puis-je vous aider ?</h3>
            <p>Posez votre question sur les stages et consultez les passages officiels cités.</p>
            <ul className="assistant-chat-suggestions" aria-label="Suggestions de questions" role="list">
              {suggestedQuestions.map(({ icon, text }) => (
                <li key={text}>
                  <button type="button" onClick={() => void requestAnswer(text)}>
                    <Icon name={icon} size={17} />
                    <span>{text}</span>
                    <Icon name="arrowRight" size={15} />
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        <div role="log" aria-label="Conversation avec l’assistant" aria-relevant="additions text">
          {turns.length > 0 ? (
            <ol className="assistant-chat-turns" role="list">
              {turns.map(({ id: turnId, question: text, reply }) => {
                const isLatest = turnId === lastTurn?.id
                return (
                  <li key={turnId} ref={isLatest ? latestTurnRef : undefined} className="assistant-chat-turn">
                    <div className="assistant-chat-question">
                      <p className="assistant-chat-speaker">Vous</p>
                      <p className="assistant-chat-bubble">{text}</p>
                    </div>
                    <div className="assistant-chat-reply">
                      <span className="assistant-chat-emblem assistant-chat-emblem--reply"><Icon name="sparkles" size={15} /></span>
                      <div className="assistant-chat-reply-copy">
                        <p className="assistant-chat-speaker">Assistant {MARQUE}</p>
                        {reply.status === 'pending' ? (
                          <div className="assistant-chat-reply-bubble assistant-chat-pending">
                            <p>Recherche dans les documents…</p>
                            <span aria-hidden="true" />
                            <span aria-hidden="true" />
                          </div>
                        ) : null}
                        {reply.status === 'answered' ? (
                          <div className="assistant-chat-reply-bubble">
                            <AssistantAnswerContent answer={reply.answer} />
                          </div>
                        ) : null}
                        {reply.status === 'failed' ? (
                          <div className="assistant-chat-error">
                            <p>{reply.message}</p>
                            {isLatest && reply.retryable ? (
                              <button type="button" onClick={() => void requestAnswer(text, turnId)}>
                                <Icon name="refresh" size={15} />
                                Réessayer
                              </button>
                            ) : null}
                          </div>
                        ) : null}
                      </div>
                    </div>
                  </li>
                )
              })}
            </ol>
          ) : null}
        </div>
      </div>

      <footer className="assistant-chat-footer">
        <form onSubmit={handleSubmit} noValidate>
          <label className="sr-only" htmlFor={id}>Votre question</label>
          {formError ? <p id={`${id}-error`} className="assistant-chat-form-error" role="alert">{formError}</p> : null}
          <div className="assistant-chat-composer">
            <textarea
              id={id}
              ref={questionRef}
              rows={1}
              aria-describedby={formError ? `${id}-error` : `${id}-notice`}
              aria-invalid={Boolean(formError)}
              enterKeyHint="send"
              maxLength={RAG_MAX_QUESTION_LENGTH}
              placeholder="Posez votre question…"
              value={question}
              onChange={(event) => {
                setQuestion(event.target.value)
                setFormError(null)
              }}
              onCompositionEnd={handleCompositionEnd}
              onKeyDown={handleComposerKeyDown}
            />
            <div className="assistant-chat-composer-actions">
              {question.length > RAG_MAX_QUESTION_LENGTH - 60 ? (
                <span>{question.length} / {RAG_MAX_QUESTION_LENGTH}</span>
              ) : null}
              <button
                type="submit"
                className="assistant-chat-send"
                aria-label="Envoyer la question"
                title="Envoyer la question"
                disabled={isQuerying || !trimmedQuestion}
              >
                <Icon name="send" size={18} />
              </button>
            </div>
          </div>
        </form>
        <p id={`${id}-notice`} className="assistant-chat-notice">
          <Icon name="info" size={13} />
          <span>Réponses indicatives basées sur les textes réglementaires.</span>
        </p>
      </footer>
    </>
  )
}
