import {
  APPLICATION_STATUS_LABELS,
  type ApplicationStatus,
  type ApplicationStepEntry,
} from '../../types/internships.ts'
import { Icon } from '../ui/Icon.tsx'
import { statusBadgeClass } from './statusBadge.ts'

const PIPELINE_STEPS: readonly { readonly key: ApplicationStatus; readonly label: string }[] = [
  { key: 'soumise', label: 'Soumise' },
  { key: 'preselectionnee', label: 'Présélection' },
  { key: 'entretien', label: 'Entretien' },
  { key: 'acceptee', label: 'Décision' },
]

function stepRank(status: ApplicationStatus): number {
  switch (status) {
    case 'soumise':
      return 0
    case 'preselectionnee':
      return 1
    case 'entretien':
      return 2
    case 'acceptee':
    case 'refusee':
    case 'retiree':
      return 3
  }
}

function formatDateTime(iso: string): string {
  const parsed = new Date(iso)
  if (Number.isNaN(parsed.getTime())) return iso
  return parsed.toLocaleString('fr-FR', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

interface ApplicationStepperProps {
  readonly status: ApplicationStatus
  readonly history?: readonly ApplicationStepEntry[]
  readonly showHistory?: boolean
}

export function ApplicationStepper({
  status,
  history = [],
  showHistory = true,
}: ApplicationStepperProps) {
  const currentRank = stepRank(status)
  const isNegativeEnd = status === 'refusee' || status === 'retiree'
  const lastReachedRank = isNegativeEnd
    ? history.reduce((rank, entry) => Math.max(rank,
      PIPELINE_STEPS.findIndex(({ key }) => key === entry.ancien_statut),
      PIPELINE_STEPS.findIndex(({ key }) => key === entry.nouveau_statut),
    ), 0)
    : currentRank

  return (
    <div className="pipeline-bloc">
      <ol className="pipeline-stepper" aria-label="Avancement de la candidature">
        {PIPELINE_STEPS.map((step, idx) => {
          const isFinalStep = idx === 3
          const isCompleted = isNegativeEnd
            ? !isFinalStep && idx <= lastReachedRank
            : idx < currentRank || (isFinalStep && status === 'acceptee')
          const isCurrent = idx === currentRank
          const label =
            isFinalStep && isNegativeEnd
              ? APPLICATION_STATUS_LABELS[status]
              : isFinalStep && status === 'acceptee'
                ? 'Acceptée'
                : step.label

          let stateClass = 'pipeline-step--todo'
          if (isFinalStep && isNegativeEnd) {
            stateClass = 'pipeline-step--stopped'
          } else if (isCompleted) {
            stateClass = 'pipeline-step--done'
          } else if (isCurrent) {
            stateClass = 'pipeline-step--active'
          }

          return (
            <li
              key={step.key}
              className={`pipeline-step ${stateClass}`}
              aria-current={isCurrent ? 'step' : undefined}
            >
              <span className="pipeline-step-badge" aria-hidden="true">
                {isCompleted ? <Icon name="check" size={14} /> :
                  isFinalStep && isNegativeEnd ? <Icon name="close" size={14} /> : idx + 1}
              </span>
              <span className="pipeline-label">{label}</span>
            </li>
          )
        })}
      </ol>

      {showHistory && history.length > 0 ? (
        <ul className="pipeline-history" aria-label="Historique des étapes">
          {history.map((entry) => (
            <li key={entry.id} className="pipeline-history-item">
              <div className="pipeline-history-head">
                <span className={`admin-statut ${statusBadgeClass(entry.nouveau_statut)}`}>
                  {APPLICATION_STATUS_LABELS[entry.nouveau_statut]}
                </span>
                <time dateTime={entry.cree_le} className="pipeline-history-date">
                  {formatDateTime(entry.cree_le)}
                </time>
              </div>
              {entry.note ? <p className="pipeline-history-note">{entry.note}</p> : null}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  )
}
