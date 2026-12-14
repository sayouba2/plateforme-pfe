import type { HTMLInputAutoCompleteAttribute, InputHTMLAttributes } from 'react'

interface FormFieldProps {
  readonly id: string
  readonly name: string
  readonly label: string
  readonly type?: InputHTMLAttributes<HTMLInputElement>['type']
  readonly value: string
  readonly onChange: (value: string) => void
  readonly autoComplete?: HTMLInputAutoCompleteAttribute | undefined
  readonly placeholder?: string | undefined
  readonly hint?: string | undefined
  readonly error?: string | undefined
  readonly required?: boolean
  readonly disabled?: boolean
  readonly maxLength?: number | undefined
}

export function FormField({
  id,
  name,
  label,
  type = 'text',
  value,
  onChange,
  autoComplete,
  placeholder,
  hint,
  error,
  required = false,
  disabled = false,
  maxLength,
}: FormFieldProps) {
  const hintId = hint ? `${id}-hint` : undefined
  const errorId = error ? `${id}-error` : undefined
  const describedBy = [hintId, errorId].filter(Boolean).join(' ') || undefined

  return (
    <div className="champ">
      <label className="champ-label" htmlFor={id}>
        {label}
        {required ? (
          <span className="champ-requis" aria-hidden="true">
            {' '}
            *
          </span>
        ) : null}
      </label>
      <input
        id={id}
        name={name}
        type={type}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        autoComplete={autoComplete}
        placeholder={placeholder}
        required={required}
        disabled={disabled}
        maxLength={maxLength}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy}
        className={`champ-input${error ? ' champ-input--erreur' : ''}`}
      />
      {hint ? (
        <p id={hintId} className="champ-aide">
          {hint}
        </p>
      ) : null}
      {error ? (
        <p id={errorId} className="champ-erreur">
          {error}
        </p>
      ) : null}
    </div>
  )
}
