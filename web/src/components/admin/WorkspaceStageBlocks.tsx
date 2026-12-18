import type { FormEventHandler, ReactNode } from 'react'
import type { StageReport } from '../../types/internships.ts'
import { Icon } from '../ui/Icon.tsx'
import { IconLink } from '../ui/IconLink.tsx'
import { WorkspaceIdentity } from './WorkspaceBlocks.tsx'

const shortDate = new Intl.DateTimeFormat('fr-FR', {
  dateStyle: 'medium',
  timeZone: 'UTC',
})

export function WorkspaceDate({ value }: { readonly value: string }) {
  const date = new Date(value)
  return <time dateTime={value}>{Number.isNaN(date.getTime()) ? value : shortDate.format(date)}</time>
}

export function WorkspaceReportCard({
  report,
  downloadUrl,
  children,
}: {
  readonly report: StageReport
  readonly downloadUrl: string
  readonly children: ReactNode
}) {
  const title = report.titre || report.fichier_nom_original
  const kind = report.type_rapport === 'final' ? 'Rapport final' : 'Rapport d’avancement'

  return (
    <article className="role-workspace-report">
      <div className="workspace-report-header">
        <WorkspaceIdentity
          name={title}
          icon="file"
          detail={<>{kind} · <WorkspaceDate value={report.depose_le} /></>}
        />
        <IconLink
          icon="download"
          label={`Télécharger le rapport ${title}`}
          href={downloadUrl}
          target="_blank"
          rel="noopener noreferrer"
        />
      </div>
      {report.commentaires.length > 0 ? (
        <ul className="workspace-comments" aria-label={`Commentaires sur ${title}`}>
          {report.commentaires.map((comment) => (
            <li key={comment.id}>
              <WorkspaceIdentity
                name={comment.auteur_nom}
                detail={<WorkspaceDate value={comment.cree_le} />}
              />
              <p>{comment.contenu}</p>
            </li>
          ))}
        </ul>
      ) : null}
      {children}
    </article>
  )
}

interface WorkspaceGradeEditorProps {
  readonly id: string
  readonly note: string
  readonly appreciation: string
  readonly onNoteChange: (value: string) => void
  readonly onAppreciationChange: (value: string) => void
  readonly onSubmit: FormEventHandler<HTMLFormElement>
  readonly disabled: boolean
  readonly submitLabel: string
  readonly hint?: string
}

export function WorkspaceGradeEditor({
  id,
  note,
  appreciation,
  onNoteChange,
  onAppreciationChange,
  onSubmit,
  disabled,
  submitLabel,
  hint,
}: WorkspaceGradeEditorProps) {
  return (
    <form className="workspace-grade-form" onSubmit={onSubmit}>
      <div className="champ workspace-grade-note">
        <label className="champ-label" htmlFor={`${id}-note`}>Note sur 20</label>
        <div className="workspace-grade-input">
          <input
            id={`${id}-note`}
            type="number"
            min="0"
            max="20"
            step="0.25"
            required
            className="champ-input"
            value={note}
            onChange={(event) => onNoteChange(event.target.value)}
          />
          <span aria-hidden="true">/ 20</span>
        </div>
        {hint ? <p className="admin-cell-secondaire">{hint}</p> : null}
      </div>
      <div className="champ">
        <label className="champ-label" htmlFor={`${id}-appreciation`}>Appréciation</label>
        <textarea
          id={`${id}-appreciation`}
          className="champ-input champ-zone"
          rows={3}
          maxLength={2000}
          value={appreciation}
          onChange={(event) => onAppreciationChange(event.target.value)}
        />
      </div>
      <div className="workspace-form-actions">
        <button type="submit" className="bouton-valider-entreprise workspace-action" disabled={disabled}>
          <Icon name="check" size={16} />
          {submitLabel}
        </button>
      </div>
    </form>
  )
}

export function WorkspaceGrade({
  label,
  note,
  appreciation,
}: {
  readonly label: string
  readonly note: string | null
  readonly appreciation: string
}) {
  return (
    <div className="workspace-grade">
      <div>
        <span>{label}</span>
        <strong>{note?.replace('.', ',') ?? '—'} <small>/ 20</small></strong>
      </div>
      {appreciation ? <p>{appreciation}</p> : null}
    </div>
  )
}
