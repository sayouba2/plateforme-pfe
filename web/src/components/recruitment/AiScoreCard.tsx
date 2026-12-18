import { Icon } from '../ui/Icon.tsx'

interface AiScoreCardProps {
  readonly score: number | null | undefined
  readonly strengths?: readonly string[]
  readonly missingSkills?: readonly string[]
  readonly justification?: string
  readonly modelVersion?: string
  readonly computedAt?: string | null
  readonly isLoading?: boolean
  readonly onCompute?: () => void
}

function scoreTone(score: number): string {
  if (score >= 75) return 'ai-score--high'
  if (score >= 50) return 'ai-score--medium'
  return 'ai-score--low'
}

export function AiScoreCard({
  score,
  strengths = [],
  missingSkills = [],
  justification = '',
  modelVersion = '',
  computedAt = null,
  isLoading = false,
  onCompute,
}: AiScoreCardProps) {
  const hasScore = typeof score === 'number'

  return (
    <div className="ai-card" aria-live="polite">
      <div className="ai-card-header">
        <div className="ui-panel-header">
          <span className="ui-icon-tile"><Icon name="sparkles" /></span>
          <div>
            <h4 className="ai-card-title">Compatibilité avec l’offre</h4>
            <p className="ai-card-hint">Analyse IA consultative sur profil et CV anonymisés.</p>
          </div>
        </div>
        {onCompute ? (
          <button
            type="button"
            className="bouton-secondaire-espace"
            disabled={isLoading}
            onClick={onCompute}
          >
            <Icon name="sparkles" size={16} />
            {isLoading
              ? 'Analyse OpenAI en cours…'
              : hasScore
                ? 'Relancer l’analyse IA'
                : 'Analyser avec OpenAI'}
          </button>
        ) : null}
      </div>

      {hasScore ? (
        <div className="ai-card-body">
          <div className="ai-score-row">
            <span className={`ai-score-pill ${scoreTone(score)}`}>{score} / 100</span>
            <meter className={`ai-score-meter ${scoreTone(score)}`} min={0} max={100} value={score}
              aria-label="Score de compatibilité indicatif" />
          </div>

          {justification ? <p className="ai-justification">{justification}</p> : null}

          <div className="ai-columns">
            {strengths.length > 0 ? (
              <div className="ai-list-block ai-list-block--strengths">
                <h5><Icon name="check" size={15} /> Points forts identifiés</h5>
                <ul>
                  {strengths.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              </div>
            ) : null}

            {missingSkills.length > 0 ? (
              <div className="ai-list-block ai-list-block--skills">
                <h5><Icon name="info" size={15} /> Compétences à renforcer</h5>
                <ul>
                  {missingSkills.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              </div>
            ) : null}
          </div>

          <p className="ai-meta">
            Indicatif uniquement · ne remplace pas la décision humaine
            {modelVersion ? ` · Modèle : ${modelVersion}` : ''}
            {computedAt
              ? ` · Calculé le ${new Date(computedAt).toLocaleString('fr-FR')}`
              : ''}
          </p>
        </div>
      ) : (
        <p className="ai-empty">
          Aucune analyse IA calculée pour le moment. Lancez l’analyse pour obtenir un score de
          compatibilité détaillé entre le CV et votre offre.
        </p>
      )}
    </div>
  )
}
