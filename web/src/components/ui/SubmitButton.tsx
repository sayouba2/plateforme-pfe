interface SubmitButtonProps {
  readonly label: string
  readonly loadingLabel: string
  readonly isLoading: boolean
  readonly disabled?: boolean
}

export function SubmitButton({
  label,
  loadingLabel,
  isLoading,
  disabled = false,
}: SubmitButtonProps) {
  return (
    <button
      type="submit"
      className="bouton-principal"
      disabled={isLoading || disabled}
      aria-busy={isLoading}
    >
      {isLoading ? loadingLabel : label}
    </button>
  )
}
