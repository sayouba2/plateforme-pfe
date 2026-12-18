import { Icon } from '../ui/Icon.tsx'

export function CompanyMark({ name }: { readonly name: string }) {
  const initials = name.trim().split(/\s+/u).slice(0, 2).map((word) => Array.from(word)[0]).join('')

  return (
    <span className="company-mark" aria-hidden="true">
      {initials ? initials.toLocaleUpperCase('fr') : <Icon name="building" />}
    </span>
  )
}
