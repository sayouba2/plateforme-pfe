import { useState, type FormEvent } from 'react'
import {
  assistantService,
  RAG_MAX_QUESTION_LENGTH,
  type AssistantService,
} from '../../services/assistantService.ts'
import type { RagQueryResponse } from '../../types/assistant.ts'
import { ApiClientError } from '../../types/auth.ts'
import { AlertBanner } from '../ui/AlertBanner.tsx'
import { Icon } from '../ui/Icon.tsx'
import { AssistantAnswerContent } from './assistantAnswerContent.ts'

interface RegulatoryAssistantBoxProps {
  readonly heading?: string
  readonly onSessionExpired?: () => void
  readonly onMfaRequired?: () => void
  readonly service?: AssistantService
}

export function RegulatoryAssistantBox({
  heading = 'Assistant réglementaire (RAG)',
  onSessionExpired,
  onMfaRequired,
  service = assistantService,
}: RegulatoryAssistantBoxProps) {
  const [question, setQuestion] = useState('')
  const [isQuerying, setIsQuerying] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [result, setResult] = useState<RagQueryResponse | null>(null)

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const cleaned = question.trim()
    if (cleaned.length < 3) {
      setError('Saisissez une question d’au moins 3 caractères.')
      return
    }
    if (cleaned.length > RAG_MAX_QUESTION_LENGTH) {
      setError(`La question ne doit pas dépasser ${RAG_MAX_QUESTION_LENGTH} caractères.`)
      return
    }
    setIsQuerying(true)
    setError(null)
    try {
      const response = await service.query(cleaned)
      setResult(response)
    } catch (err) {
      if (err instanceof ApiClientError) {
        if (err.status === 401 && onSessionExpired) {
          onSessionExpired()
          return
        }
        if (err.status === 403 && err.code === 'MFA_REQUIRED' && onMfaRequired) {
          onMfaRequired()
          return
        }
        if (err.status === 429) {
          setError('Trop de questions envoyées. Patientez une minute avant de réessayer.')
        } else if (err.status === 504) {
          setError(
            'Le délai de réponse de l’assistant a été dépassé. Vous pouvez poursuivre votre travail ou réessayer.',
          )
        } else if (err.status === 503) {
          setError(
            'L’assistant réglementaire est temporairement occupé ou indisponible. Réessayez dans un instant.',
          )
        } else {
          setError(err.message)
        }
      } else {
        setError('L’interrogation de l’assistant a échoué.')
      }
    } finally {
      setIsQuerying(false)
    }
  }

  return (
    <section className="admin-carte assistant-panel" aria-labelledby="titre-assistant-rag">
      <header className="ui-panel-header">
        <span className="ui-icon-tile"><Icon name="sparkles" /></span>
        <div>
        <h2 id="titre-assistant-rag" className="admin-section-titre">
          {heading}
        </h2>
        <p className="admin-section-desc">
          Posez une question sur les règles de stage et consultez les passages cités dans la réponse.
        </p>
        </div>
      </header>

      <form className="assistant-composer" onSubmit={(e) => void handleSubmit(e)} noValidate>
        <div className="champ">
          <label className="champ-label" htmlFor="question-assistant-rag">
            Votre question
          </label>
          <textarea
            id="question-assistant-rag"
            rows={3}
            className="champ-input champ-zone"
            aria-describedby="question-assistant-compteur"
            maxLength={RAG_MAX_QUESTION_LENGTH}
            placeholder="Ex. Quelle est la durée réglementaire d’un stage PFE ?"
            value={question}
            disabled={isQuerying}
            onChange={(e) => setQuestion(e.target.value)}
          />
        </div>
        <div className="assistant-composer-footer">
          <span id="question-assistant-compteur">{question.length} / {RAG_MAX_QUESTION_LENGTH}</span>
          <button type="submit" className="bouton-auth-principal app-header-cta" disabled={isQuerying}>
            {isQuerying ? 'Recherche…' : 'Envoyer la question'} <Icon name="arrowRight" size={16} />
          </button>
        </div>
      </form>

      {error ? <AlertBanner variant="error" message={error} /> : null}
      {result ? (
        <div className="assistant-answer" aria-live="polite">
          <h3><Icon name="message" size={18} /> Réponse de l’assistant</h3>
          <AssistantAnswerContent answer={result} />
        </div>
      ) : null}
    </section>
  )
}
