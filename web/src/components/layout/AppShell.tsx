import { useState, type MouseEvent, type ReactNode } from 'react'
import { homePathFor } from '../../auth/routeGuard.ts'
import { useAuth } from '../../context/useAuth.ts'
import { ROLE_LABELS, type AuthenticatedUser, type Role } from '../../types/auth.ts'

interface NavItem {
  readonly path: string
  readonly label: string
}

function navItemsForRole(role: Role): readonly NavItem[] {
  switch (role) {
    case 'etudiant':
      return [
        { path: '/espace-etudiant', label: 'Tableau de bord' },
        { path: '/offres', label: 'Offres de stage' },
        { path: '/profil', label: 'Mon profil' },
      ]
    case 'responsable_entreprise':
      return [
        { path: '/espace-entreprise', label: 'Espace entreprise' },
        { path: '/offres', label: 'Catalogue' },
        { path: '/profil', label: 'Mon profil' },
      ]
    case 'tuteur_entreprise':
      return [
        { path: '/espace-tuteur', label: 'Mes stagiaires' },
        { path: '/profil', label: 'Mon profil' },
      ]
    case 'encadrant_academique':
      return [
        { path: '/espace-encadrant', label: 'Mes stagiaires' },
        { path: '/offres', label: 'Offres publiées' },
        { path: '/profil', label: 'Mon profil' },
      ]
    case 'administrateur':
      return [
        { path: '/administration', label: 'Administration' },
        { path: '/offres', label: 'Catalogue' },
        { path: '/profil', label: 'Mon profil' },
      ]
  }
}

interface AppShellProps {
  readonly user: AuthenticatedUser
  readonly currentPath: string
  readonly title: string
  readonly subtitle?: string | undefined
  readonly headerActions?: ReactNode
  readonly onNavigate: (path: string, options?: { readonly replace?: boolean }) => void
  readonly children: ReactNode
}

export function AppShell({
  user,
  currentPath,
  title,
  subtitle,
  headerActions,
  onNavigate,
  children,
}: AppShellProps) {
  const { logout } = useAuth()
  const [menuOpen, setMenuOpen] = useState(false)
  const [isLoggingOut, setIsLoggingOut] = useState(false)

  const navItems = navItemsForRole(user.role)
  const fullName = `${user.first_name} ${user.last_name}`.trim() || user.email
  const homePath = homePathFor(user.role)

  function follow(path: string) {
    return (event: MouseEvent) => {
      event.preventDefault()
      setMenuOpen(false)
      onNavigate(path)
    }
  }

  async function handleLogout() {
    if (isLoggingOut) return
    setIsLoggingOut(true)
    try {
      await logout()
      onNavigate('/connexion', { replace: true })
    } finally {
      setIsLoggingOut(false)
    }
  }

  function isCurrent(itemPath: string): boolean {
    if (currentPath === itemPath) return true
    if (itemPath === '/offres' && currentPath.startsWith('/offres/')) return true
    if (itemPath === '/espace-entreprise' && currentPath.startsWith('/espace-entreprise/')) {
      return true
    }
    return false
  }

  return (
    <div className="app-shell">
      <header className="app-topbar">
        <div className="app-topbar-inner">
          <a
            className="app-brand"
            href={homePath}
            aria-label="Plateforme Stages PFE, retour à mon espace"
            onClick={follow(homePath)}
          >
            <span className="monogramme" aria-hidden="true">
              P
            </span>
            <span className="app-brand-texte">
              <strong>Stages PFE</strong>
              <small>FST Marrakech</small>
            </span>
          </a>

          <button
            type="button"
            className="app-menu-toggle"
            aria-expanded={menuOpen}
            aria-controls="app-primary-nav"
            onClick={() => setMenuOpen((prev) => !prev)}
          >
            {menuOpen ? 'Fermer' : 'Menu'}
          </button>

          <nav
            id="app-primary-nav"
            className={`app-nav ${menuOpen ? 'app-nav--open' : ''}`}
            aria-label="Navigation principale"
          >
            <ul className="app-nav-list">
              {navItems.map((item) => {
                const active = isCurrent(item.path)
                return (
                  <li key={item.path}>
                    <a
                      href={item.path}
                      className="app-nav-link"
                      aria-current={active ? 'page' : undefined}
                      onClick={follow(item.path)}
                    >
                      {item.label}
                    </a>
                  </li>
                )
              })}
            </ul>

            <div className="app-user-cluster">
              <div className="app-user-meta">
                <span className="app-user-name">{fullName}</span>
                <span className="app-role-badge">{ROLE_LABELS[user.role]}</span>
              </div>
              <button
                type="button"
                className="bouton-secondaire-espace app-logout-btn"
                onClick={handleLogout}
                disabled={isLoggingOut}
              >
                {isLoggingOut ? 'Déconnexion…' : 'Déconnexion'}
              </button>
            </div>
          </nav>
        </div>
      </header>

      <div className="app-body">
        <div className="app-container">
          <div className="app-page-header">
            <div className="app-page-heading">
              <h1 className="app-page-title">{title}</h1>
              {subtitle ? <p className="app-page-subtitle">{subtitle}</p> : null}
            </div>
            {headerActions ? <div className="app-page-actions">{headerActions}</div> : null}
          </div>

          <main className="app-main">{children}</main>
        </div>
      </div>

      <footer className="app-footer">
        <div className="app-container app-footer-inner">
          <span>FST Marrakech · Plateforme de gestion des stages et projets de fin d’études</span>
          <span>Session sécurisée</span>
        </div>
      </footer>
    </div>
  )
}
