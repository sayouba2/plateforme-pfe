import type { HTMLInputAutoCompleteAttribute, InputHTMLAttributes } from 'react'
import { Icon } from './Icon.tsx'

interface FormFieldProps {
  readonly id: string
  readonly name: string
  readonly label: string
  readonly type?: InputHTMLAttributes<HTMLInputElement>['type']
  readonly inputMode?: InputHTMLAttributes<HTMLInputElement>['inputMode']
  readonly value: string
  readonly onChange: (value: string) => void
  readonly autoComplete?: HTMLInputAutoCompleteAttribute | undefined
  readonly placeholder?: string | undefined
  readonly hint?: string | undefined
  readonly hintTone?: 'default' | 'success' | 'warning'
  readonly error?: string | undefined
  readonly required?: boolean
  readonly hideRequiredMark?: boolean
  readonly showIcon?: boolean
  readonly enterKeyHint?: InputHTMLAttributes<HTMLInputElement>['enterKeyHint']
  readonly disabled?: boolean
  readonly maxLength?: number | undefined
}

export function FormField({
  id,
  name,
  label,
  type = 'text',
  inputMode,
  value,
  onChange,
  autoComplete,
  placeholder,
  hint,
  hintTone = 'default',
  error,
  required = false,
  hideRequiredMark = false,
  showIcon = true,
  enterKeyHint,
  disabled = false,
  maxLength,
}: FormFieldProps) {
  const hintId = hint ? `${id}-hint` : undefined
  const errorId = error ? `${id}-error` : undefined
  const describedBy = [hintId, errorId].filter(Boolean).join(' ') || undefined
  const hintClass =
    hintTone === 'success'
      ? 'champ-aide champ-aide--valide'
      : hintTone === 'warning'
        ? 'champ-aide champ-aide--attention'
        : 'champ-aide'

  return (
    <div className="champ">
      <label className="champ-label" htmlFor={id}>
        {label}
        {required && !hideRequiredMark ? (
          <span className="champ-requis" aria-hidden="true">
            {' '}
            *
          </span>
        ) : null}
      </label>
      <div className={type === 'email' && showIcon ? 'field-with-icon' : undefined}>
        {type === 'email' && showIcon && <Icon name="mail" />}
        <input
        id={id}
        name={name}
        type={type}
        inputMode={inputMode}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        autoComplete={autoComplete}
        autoCapitalize={type === 'email' ? 'none' : undefined}
        spellCheck={type === 'email' ? false : undefined}
        enterKeyHint={enterKeyHint}
        placeholder={placeholder}
        required={required}
        disabled={disabled}
        maxLength={maxLength}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy}
        className={`champ-input${error ? ' champ-input--erreur' : ''}`}
        />
      </div>
      {hint ? (
        <p id={hintId} className={hintClass}>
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
