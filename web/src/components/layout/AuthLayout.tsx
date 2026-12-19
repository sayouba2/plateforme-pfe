import type { ReactNode } from 'react'
import { MARQUE } from '../../config/brand.ts'
import { ThemeControl } from '../ui/ThemeControl.tsx'
import './auth-layout.css'

interface AuthLayoutProps {
  readonly titre: string
  readonly sousTitre?: string
  readonly presentation?: 'connexion' | 'entreprise'
  readonly children: ReactNode
}

export function AuthLayout({ titre, sousTitre, presentation, children }: AuthLayoutProps) {
  const isWide = presentation === 'entreprise'

  return (
    <div className="auth-ecran">
      <header className="auth-entete">
        <a className="auth-wordmark" href="/" aria-label={MARQUE}>
          <span className="auth-wordmark-light">Jô</span>
          <strong className="auth-wordmark-bold">bizz</strong>
        </a>
        <ThemeControl />
      </header>
      <main className="auth-centreur">
        <section
          className={`auth-carte-simple${isWide ? ' auth-carte-simple--large' : ''}`}
          aria-labelledby="auth-titre"
        >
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
