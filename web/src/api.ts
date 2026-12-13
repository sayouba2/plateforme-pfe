export class ErreurApi extends Error {
  readonly statut: number
  readonly code: string
  readonly champs: string[]

  constructor(statut: number, code: string, champs: string[] = []) {
    super('La requête a été refusée.')
    this.statut = statut
    this.code = code
    this.champs = champs
  }
}

export type Compte = {
  email: string
  first_name: string
  last_name: string
  role: string
}

async function requete(chemin: string, options?: RequestInit) {
  const prefixe = import.meta.env.VITE_API_URL?.trim() || '/api/v1'
  let fin = prefixe.length
  while (fin > 0 && prefixe[fin - 1] === '/') {
    fin -= 1
  }
  const base = new URL(`${prefixe.slice(0, fin)}/`, window.location.origin)
  if (base.origin !== window.location.origin) {
    throw new Error('L’API doit être accessible sur la même origine.')
  }

  const reponse = await fetch(new URL(chemin, base), {
    ...options,
    credentials: 'same-origin',
    cache: 'no-store',
    redirect: 'error',
  })
  if (!reponse.ok) {
    const erreur = await reponse.json().catch(() => null) as { code?: unknown; errors?: unknown } | null
    const champs = erreur?.errors && typeof erreur.errors === 'object' ? Object.keys(erreur.errors) : []
    throw new ErreurApi(reponse.status, typeof erreur?.code === 'string' ? erreur.code : '', champs)
  }
  return reponse
}

export async function envoyer(chemin: string, donnees?: Record<string, string>) {
  await requete('auth/csrf')
  const cookieCsrf = document.cookie.split(';').map((cookie) => cookie.trim())
    .find((cookie) => cookie.startsWith('csrftoken='))
  if (!cookieCsrf) {
    throw new ErreurApi(403, 'CSRF_FAILED')
  }

  const headers = new Headers({ 'X-CSRFToken': cookieCsrf.slice('csrftoken='.length) })
  if (!donnees) {
    return requete(chemin, { method: 'POST', headers })
  }
  headers.set('Content-Type', 'application/json')
  return requete(chemin, { method: 'POST', headers, body: JSON.stringify(donnees) })
}

export async function obtenirCompte(signal: AbortSignal): Promise<Compte> {
  const reponse = await requete('me', { signal })
  return reponse.json()
}
