import type { ReactNode } from 'react'
import { Icon } from '../ui/Icon.tsx'
import { ThemeControl } from '../ui/ThemeControl.tsx'

interface AuthLayoutProps {
  readonly titre: string
  readonly sousTitre?: string
  readonly presentation?: 'connexion' | 'etudiant' | 'entreprise'
  readonly children: ReactNode
}

const presentations = {
  connexion: { titre: 'Retrouvez votre espace de stage', etapes: ['Candidatures et conventions', 'Rapports et évaluations'] },
  etudiant: { titre: 'Préparez votre stage PFE', etapes: ['Trouvez les offres qui vous intéressent', 'Déposez votre CV et suivez vos candidatures'] },
  entreprise: { titre: 'Recrutez votre prochain stagiaire', etapes: ['Publiez vos offres de stage', 'Centralisez candidatures et conventions'] },
} as const

export function AuthLayout({ titre, sousTitre, presentation, children }: AuthLayoutProps) {
  const introduction = presentation ? presentations[presentation] : null
  return (
    <div className="auth-ecran">
      <header className="auth-entete">
        <a className="app-brand" href="/">
          <span className="monogramme" aria-hidden="true">P</span>
          <span className="app-brand-texte">
            <strong>Stages PFE</strong>
            <small>FST Marrakech</small>
          </span>
        </a>
        <ThemeControl />
      </header>
      <main className={introduction ? 'auth-centreur auth-centreur--split' : 'auth-centreur'}>
        {introduction && (
          <aside className="auth-parcours">
            <span className="ui-icon-tile"><Icon name={presentation === 'entreprise' ? 'building' : 'briefcase'} size={22} /></span>
            <p className="auth-parcours-titre">{introduction.titre}</p>
            <ul>
              {introduction.etapes.map((etape) => (
                <li key={etape}><Icon name="check" size={16} /> {etape}</li>
              ))}
            </ul>
          </aside>
        )}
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
