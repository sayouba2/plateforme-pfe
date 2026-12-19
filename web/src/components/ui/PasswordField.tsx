import { useState, type HTMLInputAutoCompleteAttribute, type InputHTMLAttributes } from 'react'
import { Icon } from './Icon.tsx'

interface PasswordFieldProps {
  readonly id: string
  readonly name: string
  readonly label: string
  readonly value: string
  readonly onChange: (value: string) => void
  readonly autoComplete?: HTMLInputAutoCompleteAttribute | undefined
  readonly placeholder?: string | undefined
  readonly enterKeyHint?: InputHTMLAttributes<HTMLInputElement>['enterKeyHint']
  readonly hint?: string | undefined
  readonly error?: string | undefined
  readonly required?: boolean
  readonly hideRequiredMark?: boolean
  readonly disabled?: boolean
  readonly maxLength?: number | undefined
}

export function PasswordField({
  id,
  name,
  label,
  value,
  onChange,
  autoComplete,
  placeholder,
  enterKeyHint,
  hint,
  error,
  required = false,
  hideRequiredMark = false,
  disabled = false,
  maxLength,
}: PasswordFieldProps) {
  const [visible, setVisible] = useState(false)
  const hintId = hint ? `${id}-hint` : undefined
  const errorId = error ? `${id}-error` : undefined
  const describedBy = [hintId, errorId].filter(Boolean).join(' ') || undefined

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
      <div className="champ-mot-de-passe">
        <input
          id={id}
          name={name}
          type={visible ? 'text' : 'password'}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          autoComplete={autoComplete}
          placeholder={placeholder}
          enterKeyHint={enterKeyHint}
          required={required}
          disabled={disabled}
          maxLength={maxLength}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
          className={`champ-input champ-input--avec-bouton${error ? ' champ-input--erreur' : ''}`}
        />
        <button
          type="button"
          className="bouton-afficher-mdp"
          onClick={() => setVisible((prev) => !prev)}
          aria-pressed={visible}
          aria-controls={id}
          aria-label={visible ? 'Masquer le mot de passe' : 'Afficher le mot de passe'}
          title={visible ? 'Masquer le mot de passe' : 'Afficher le mot de passe'}
          disabled={disabled}
        >
          <Icon name={visible ? 'eyeOff' : 'eye'} />
        </button>
      </div>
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
