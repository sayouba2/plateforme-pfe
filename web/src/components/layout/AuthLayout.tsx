import type { ReactNode } from 'react'

interface AuthLayoutProps {
  readonly titre: string
  readonly sousTitre?: string
  readonly children: ReactNode
}

export function AuthLayout({ titre, sousTitre, children }: AuthLayoutProps) {
  return (
    <div className="auth-ecran">
      <main className="auth-centreur">
        <section className="auth-carte-simple" aria-labelledby="auth-titre">
          <h1 id="auth-titre" className="auth-carte-titre">
            {titre}
          </h1>
          {sousTitre ? <p className="auth-carte-soustitre">{sousTitre}</p> : null}
          {children}
        </section>
      </main>
    </div>
  )
}
