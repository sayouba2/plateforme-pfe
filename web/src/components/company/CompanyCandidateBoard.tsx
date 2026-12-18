import {
  APPLICATION_STATUS_LABELS,
  type AdminApplication,
  type ApplicationStatus,
} from '../../types/internships.ts'
import { statusBadgeClass } from '../recruitment/statusBadge.ts'
import { Icon } from '../ui/Icon.tsx'
import { displayPersonName, personInitials } from './companyIdentity.ts'

const APPLICATION_STAGES = Object.keys(APPLICATION_STATUS_LABELS) as ApplicationStatus[]

interface CompanyCandidateBoardProps {
  readonly candidates: readonly AdminApplication[]
  readonly statusFilter: ApplicationStatus | ''
  readonly onSelectCandidate: (candidateId: number) => void
}

export function CompanyCandidateBoard({
  candidates,
  statusFilter,
  onSelectCandidate,
}: CompanyCandidateBoardProps) {
  const visibleStages = statusFilter ? [statusFilter] : APPLICATION_STAGES

  return (
    <div className="company-candidate-board" aria-label="Tableau des étapes de recrutement">
      {visibleStages.map((stage) => {
        const applications = candidates.filter((candidate) => candidate.statut === stage)
        return (
          <section className="company-stage-column" key={stage} aria-labelledby={`company-stage-${stage}`}>
            <div className="company-stage-heading">
              <h3 id={`company-stage-${stage}`}>{APPLICATION_STATUS_LABELS[stage]}</h3>
              <span className={`admin-statut ${statusBadgeClass(stage)}`}>{applications.length}</span>
            </div>
            {applications.length ? (
              <ul>
                {applications.map((candidate) => (
                  <li key={candidate.id}>
                    <button type="button" onClick={() => onSelectCandidate(candidate.id)}>
                      <span className="company-avatar" aria-hidden="true">{personInitials(candidate.student)}</span>
                      <span className="company-board-person">
                        <strong>{displayPersonName(candidate.student)}</strong>
                        <small>{candidate.student_profile?.filiere || candidate.student.email}</small>
                      </span>
                      <Icon name="chevronRight" size={15} />
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p>Aucune candidature à cette étape.</p>
            )}
          </section>
        )
      })}
    </div>
  )
}
