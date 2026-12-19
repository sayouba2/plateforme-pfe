import { Icon } from './Icon.tsx'

interface PdfUploadFieldProps {
  readonly id: string
  readonly name?: string
  readonly label: string
  readonly disabled?: boolean
  readonly onChange: (file: File | null) => void
}

export function PdfUploadField({ id, name, label, disabled, onChange }: PdfUploadFieldProps) {
  return (
    <div className="champ">
      <label className="champ-label" htmlFor={id}>
        {label} <span className="champ-requis" aria-hidden="true">*</span>
      </label>
      <div className="pdf-upload-zone">
        <span className="ui-icon-tile"><Icon name="upload" size={20} /></span>
        <div>
          <input
            id={id}
            name={name}
            type="file"
            accept="application/pdf,.pdf"
            aria-describedby={`${id}-format`}
            required
            disabled={disabled}
            onChange={(event) => onChange(event.target.files?.[0] ?? null)}
          />
          <p id={`${id}-format`}>Format PDF, 5 Mo maximum</p>
        </div>
      </div>
    </div>
  )
}
