import { useEffect, useRef, useState, type MouseEvent, type ReactNode } from 'react'
import { homePathFor } from '../../auth/routeGuard.ts'
import { MARQUE } from '../../config/brand.ts'
import { useAuth } from '../../context/useAuth.ts'
import { ROLE_LABELS, type AuthenticatedUser, type Role } from '../../types/auth.ts'
import { adminSections } from '../admin/adminSections.ts'
import { AssistantLauncher } from '../assistant/AssistantLauncher.tsx'
import { COMPANY_SECTIONS } from '../company/companySections.ts'
import { Icon, type IconName } from '../ui/Icon.tsx'
import { IconButton } from '../ui/IconButton.tsx'
import { ThemeControl } from '../ui/ThemeControl.tsx'
import { BrandMark } from './BrandMark.tsx'
import { GreetingSticker } from './greetingSticker.ts'
import { construireSalutation } from './topbarGreeting.ts'
import { studentSections, supervisorSections, tutorSections } from './workspaceRoutes.ts'

interface NavItem {
  readonly id?: string
  readonly path: string
  readonly label: string
  readonly icon: IconName
}

interface ShellSection {
  readonly id: string
  readonly label: string
  readonly icon: IconName
  readonly path?: string
}

function navItemsForRole(role: Role): readonly NavItem[] {
  switch (role) {
    case 'etudiant':
      return [...studentSections, { path: '/offres', label: 'Offres de stage', icon: 'briefcase' }]
    case 'responsable_entreprise':
      return COMPANY_SECTIONS
    case 'tuteur_entreprise':
      return tutorSections
    case 'encadrant_academique':
      return [...supervisorSections, { path: '/offres', label: 'Offres publiées', icon: 'briefcase' }]
    case 'administrateur':
      return [...adminSections, { path: '/offres', label: 'Catalogue des offres', icon: 'briefcase' }]
  }
}

interface AppShellProps {
  readonly user: AuthenticatedUser
  readonly currentPath: string
  readonly title: string
  readonly subtitle?: string | undefined
  readonly headerActions?: ReactNode
  readonly sections?: readonly ShellSection[]
  readonly activeSection?: string
  readonly onSectionChange?: (id: string) => void
  readonly onNavigate: (path: string, options?: { readonly replace?: boolean }) => void
  readonly children: ReactNode
}

export function AppShell({
  user,
  currentPath,
  title,
  subtitle,
  headerActions,
  sections,
  activeSection,
  onSectionChange,
  onNavigate,
  children,
}: AppShellProps) {
  const { logout } = useAuth()
  const [menuOpen, setMenuOpen] = useState(false)
  const [isLoggingOut, setIsLoggingOut] = useState(false)
  const [logoutError, setLogoutError] = useState(false)
  const [horloge, setHorloge] = useState(() => new Date())
  const accountMenu = useRef<HTMLDetailsElement>(null)

  const navItems = navItemsForRole(user.role)
  const fullName = `${user.first_name} ${user.last_name}`.trim() || user.email
  const salutation = construireSalutation(user.first_name, horloge)
  const homePath = homePathFor(user.role)

  useEffect(() => {
    const timer = window.setInterval(() => {
      setHorloge(new Date())
    }, 60_000)
    return () => window.clearInterval(timer)
  }, [])

  useEffect(() => {
    function dismissAccountMenu(event: PointerEvent) {
      const menu = accountMenu.current
      if (menu?.open && event.target instanceof Node && !menu.contains(event.target)) menu.open = false
    }
    function dismissOnOutsideFocus(event: FocusEvent) {
      const menu = accountMenu.current
      if (menu?.open && event.target instanceof Node && !menu.contains(event.target)) menu.open = false
    }
    document.addEventListener('pointerdown', dismissAccountMenu)
    document.addEventListener('focusin', dismissOnOutsideFocus)
    return () => {
      document.removeEventListener('pointerdown', dismissAccountMenu)
      document.removeEventListener('focusin', dismissOnOutsideFocus)
    }
  }, [])

  function follow(path: string, section?: string) {
    return (event: MouseEvent) => {
      if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
      event.preventDefault()
      setMenuOpen(false)
      if (accountMenu.current) accountMenu.current.open = false
      if (section && onSectionChange && sections?.some(({ id }) => id === section)) {
        onSectionChange(section)
      } else {
        onNavigate(path)
      }
    }
  }

  async function handleLogout() {
    if (isLoggingOut) return
    setIsLoggingOut(true)
    setLogoutError(false)
    try {
      await logout()
      onNavigate('/connexion', { replace: true })
    } catch {
      setLogoutError(true)
    } finally {
      setIsLoggingOut(false)
    }
  }

  function isCurrent(item: NavItem): boolean {
    if (item.id && activeSection) return item.id === activeSection
    if (currentPath === item.path) return true
    return (
      (item.path === '/offres' || item.path === '/espace-entreprise/offres') &&
      currentPath.startsWith(`${item.path}/`)
    )
  }

  const brand = (
    <a className="app-brand" href={homePath} onClick={follow(homePath)}>
      <BrandMark />
      <span className="app-brand-texte">
        <strong>{MARQUE}</strong>
        <small>FST Marrakech</small>
      </span>
    </a>
  )

  return (
    <div className="app-shell">
      <a className="app-skip-link" href="#app-content">Aller au contenu</a>
      <header className="app-topbar">
        <div className="app-topbar-inner">
          <div className="app-topbar-leading">
            <IconButton icon={menuOpen ? 'close' : 'menu'} label={menuOpen ? 'Fermer le menu' : 'Ouvrir le menu'}
              className="app-menu-toggle" aria-expanded={menuOpen} aria-controls="app-sidebar"
              onClick={() => setMenuOpen((open) => !open)} />
            <p className="app-topbar-greeting" aria-label={salutation.texteComplet}>
              <span className="app-topbar-greeting-lead">
                {salutation.amorce}
                {salutation.prenom ? ',\u00a0' : ''}
              </span>
              {salutation.prenom && (
                <span className="app-topbar-greeting-name">{salutation.prenom}</span>
              )}
              <span className="app-topbar-greeting-sticker" aria-hidden="true">
                <GreetingSticker sticker={salutation.sticker} />
              </span>
            </p>
          </div>
          <div className="app-topbar-actions">
            <ThemeControl />
            <details ref={accountMenu} className="app-account" onKeyDown={(event) => {
              if (event.key === 'Escape' && accountMenu.current?.open) {
                accountMenu.current.open = false
                accountMenu.current.querySelector('summary')?.focus()
              }
            }}>
              <summary className="ui-icon-button" title="Mon compte" aria-label="Mon compte">
                <Icon name="user" />
              </summary>
              <div className="app-account-panel">
                <div className="app-account-identity">
                  <strong>{fullName}</strong>
                  <span>{ROLE_LABELS[user.role]}</span>
                </div>
                <a href="/profil" onClick={follow('/profil')} aria-current={currentPath === '/profil' ? 'page' : undefined}>
                  <Icon name="user" size={16} /> Mon profil
                </a>
                <button type="button" onClick={() => void handleLogout()} disabled={isLoggingOut}>
                  <Icon name="logout" size={16} /> {isLoggingOut ? 'Déconnexion…' : 'Se déconnecter'}
                </button>
                {logoutError && <p role="alert">La déconnexion a échoué. Réessayez.</p>}
              </div>
            </details>
          </div>
        </div>
      </header>

      <aside id="app-sidebar" className={`app-sidebar${menuOpen ? ' app-sidebar--open' : ''}`}>
        <div className="app-brand-sidebar">{brand}</div>
        <nav aria-label="Navigation principale">
          <ul className="app-nav-list">
            {navItems.map((item) => {
              const section = sections?.find(({ id }) => id === item.id)
              const active = isCurrent(item)
              return (
                <li key={item.path}>
                  <a href={section?.path ?? item.path} className="app-nav-link"
                    aria-current={active ? 'page' : undefined} onClick={follow(section?.path ?? item.path, item.id)}>
                    <Icon name={section?.icon ?? item.icon} />
                    {section?.label ?? item.label}
                    {active && <Icon name="chevronRight" size={14} />}
                  </a>
                </li>
              )
            })}
          </ul>
        </nav>
      </aside>

      <main id="app-content" tabIndex={-1} className="app-body">
        <div className="app-container">
          <header className="app-page-header">
            <div className="app-page-heading">
              <h1 className="app-page-title">{title}</h1>
              {subtitle ? <p className="app-page-subtitle">{subtitle}</p> : null}
            </div>
            {headerActions ? <div className="app-page-actions">{headerActions}</div> : null}
          </header>

          <div className="app-main">{children}</div>
        </div>
      </main>

      <footer className="app-footer">
        <div className="app-container">
          <span>{MARQUE} · FST Marrakech · Gestion des stages et projets de fin d’études</span>
        </div>
      </footer>
      <AssistantLauncher onNavigate={onNavigate} />
    </div>
  )
}
