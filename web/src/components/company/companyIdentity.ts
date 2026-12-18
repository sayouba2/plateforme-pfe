interface PersonIdentity {
  readonly first_name: string
  readonly last_name: string
  readonly email: string
}

export function displayPersonName(person: PersonIdentity): string {
  return `${person.first_name} ${person.last_name}`.trim() || person.email
}

export function personInitials(person: PersonIdentity): string {
  const firstInitial = Array.from(person.first_name.trim())[0] ?? ''
  const lastInitial = Array.from(person.last_name.trim())[0] ?? ''
  return (firstInitial + lastInitial || Array.from(person.email)[0] || '?').toLocaleUpperCase('fr-FR')
}
