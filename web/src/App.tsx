import { useEffect } from 'react'
import './App.css'
import './workspace-components.css'
import { homePathFor } from './auth/routeGuard.ts'
import { adminSections } from './components/admin/adminSections.ts'
import { companySectionForPath, COMPANY_SECTIONS } from './components/company/companySections.ts'
import { AuthenticatedRoute } from './components/layout/AuthenticatedRoute.tsx'
import { AuthLayout } from './components/layout/AuthLayout.tsx'
import { CompanyRoute } from './components/layout/CompanyRoute.tsx'
import { ProtectedRoute } from './components/layout/ProtectedRoute.tsx'
import { studentSections, supervisorSections, tutorSections } from './components/layout/workspaceRoutes.ts'
import { AuthProvider } from './context/AuthContext.tsx'
import { AdminSpacePage } from './pages/AdminSpacePage.tsx'
import { CompanyOffersPage } from './pages/CompanyOffersPage.tsx'
import { ConfirmCompanyEmailPage } from './pages/ConfirmCompanyEmailPage.tsx'
import { ConfirmEmailPage } from './pages/ConfirmEmailPage.tsx'
import { ForgotPasswordPage } from './pages/ForgotPasswordPage.tsx'
import { LoginPage } from './pages/LoginPage.tsx'
import { MfaPage } from './pages/MfaPage.tsx'
import { OfferDetailPage } from './pages/OfferDetailPage.tsx'
import { OfferFormPage } from './pages/OfferFormPage.tsx'
import { OffersCatalogPage } from './pages/OffersCatalogPage.tsx'
import { ProfilePage } from './pages/ProfilePage.tsx'
import { RegisterCompanyPage } from './pages/RegisterCompanyPage.tsx'
import { ResetPasswordPage } from './pages/ResetPasswordPage.tsx'
import { StudentSpacePage } from './pages/StudentSpacePage.tsx'
import { SupervisorSpacePage } from './pages/SupervisorSpacePage.tsx'
import { TutorSpacePage } from './pages/TutorSpacePage.tsx'
import { useAppRouter, type NavigateOptions } from './router/useAppRouter.ts'

interface RedirectProps {
  readonly to: string
  readonly onNavigate: (path: string, options?: NavigateOptions) => void
}

function Redirect({ to, onNavigate }: RedirectProps) {
  useEffect(() => {
    onNavigate(to, { replace: true })
  }, [to, onNavigate])

  return null
}

function AppRoutes() {
  const { pathname, navigate } = useAppRouter()

  if (pathname === '/connexion' || pathname === '/login') {
    return <LoginPage onNavigate={navigate} />
  }

  if (pathname === '/inscription' || pathname === '/register') {
    return <Redirect to="/connexion" onNavigate={navigate} />
  }

  if (pathname === '/inscription-entreprise') {
    return <RegisterCompanyPage onNavigate={navigate} />
  }

  if (pathname === '/confirmation') {
    return <ConfirmEmailPage onNavigate={navigate} />
  }

  if (pathname === '/confirmation-entreprise') {
    return <ConfirmCompanyEmailPage onNavigate={navigate} />
  }

  if (pathname === '/mot-de-passe-oublie') {
    return <ForgotPasswordPage onNavigate={navigate} />
  }

  if (pathname === '/reinitialiser-mot-de-passe') {
    return <ResetPasswordPage onNavigate={navigate} />
  }

  if (pathname === '/mfa') {
    return <MfaPage onNavigate={navigate} />
  }

  if (pathname === '/profil') {
    return <ProfilePage onNavigate={navigate} />
  }

  const supervisorSection = supervisorSections.find(({ path }) => path === pathname)
  if (supervisorSection) {
    return <SupervisorSpacePage onNavigate={navigate} section={supervisorSection.id} />
  }

  const tutorSection = tutorSections.find(({ path }) => path === pathname)
  if (tutorSection) {
    return <TutorSpacePage onNavigate={navigate} section={tutorSection.id} />
  }

  const studentSection = studentSections.find(({ path }) => path === pathname)
  if (studentSection) {
    return (
      <ProtectedRoute onNavigate={navigate}>
        {(profile, refresh) => (
          <StudentSpacePage user={profile} onRefresh={refresh} onNavigate={navigate} section={studentSection.id} />
        )}
      </ProtectedRoute>
    )
  }

  if (pathname === '/offres') {
    return (
      <AuthenticatedRoute onNavigate={navigate} redirectCompanyTo={COMPANY_SECTIONS[1].path}>
        {(user) => <OffersCatalogPage user={user} onNavigate={navigate} />}
      </AuthenticatedRoute>
    )
  }

  const catalogOfferMatch = /^\/offres\/([1-9]\d*)$/.exec(pathname)
  if (catalogOfferMatch) {
    return (
      <AuthenticatedRoute onNavigate={navigate} redirectCompanyTo={COMPANY_SECTIONS[1].path}>
        {() => <OfferDetailPage offerId={Number(catalogOfferMatch[1])} onNavigate={navigate} />}
      </AuthenticatedRoute>
    )
  }

  const adminSection = adminSections.find(({ path }) => path === pathname)
  if (adminSection) {
    return <AdminSpacePage onNavigate={navigate} initialSection={adminSection.id} />
  }

  const companySection = companySectionForPath(pathname)
  if (companySection) {
    return (
      <CompanyRoute onNavigate={navigate}>
        <CompanyOffersPage onNavigate={navigate} initialSection={companySection} />
      </CompanyRoute>
    )
  }

  const offerMatch = /^\/espace-entreprise\/offres\/(nouvelle|[1-9]\d*)$/.exec(pathname)
  if (offerMatch) {
    const offerId = offerMatch[1] === 'nouvelle' ? null : Number(offerMatch[1])
    return (
      <CompanyRoute onNavigate={navigate}>
        <OfferFormPage key={offerId ?? 'new'} offerId={offerId} onNavigate={navigate} />
      </CompanyRoute>
    )
  }

  return (
    <AuthenticatedRoute onNavigate={navigate}>
      {(user) => {
        const workspacePath = homePathFor(user.role)
        if (pathname === '/') {
          return <Redirect to={workspacePath} onNavigate={navigate} />
        }

        return (
          <AuthLayout titre="Page introuvable">
            <div className="auth-actions-centre">
              <a
                className="bouton-auth-principal"
                href={workspacePath}
                onClick={(event) => {
                  event.preventDefault()
                  navigate(workspacePath)
                }}
              >
                Retour à mon espace
              </a>
            </div>
          </AuthLayout>
        )
      }}
    </AuthenticatedRoute>
  )
}

export default function App() {
  return (
    <AuthProvider>
      <AppRoutes />
    </AuthProvider>
  )
}
