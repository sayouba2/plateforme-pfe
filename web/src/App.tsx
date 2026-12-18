import './App.css'
import { AuthenticatedRoute } from './components/layout/AuthenticatedRoute.tsx'
import { AuthLayout } from './components/layout/AuthLayout.tsx'
import { CompanyRoute } from './components/layout/CompanyRoute.tsx'
import { ProtectedRoute } from './components/layout/ProtectedRoute.tsx'
import { AuthProvider } from './context/AuthContext.tsx'
import { AdminSpacePage } from './pages/AdminSpacePage.tsx'
import { CompanyOffersPage } from './pages/CompanyOffersPage.tsx'
import { ConfirmCompanyEmailPage } from './pages/ConfirmCompanyEmailPage.tsx'
import { ConfirmEmailPage } from './pages/ConfirmEmailPage.tsx'
import { ForgotPasswordPage } from './pages/ForgotPasswordPage.tsx'
import { HomePage } from './pages/HomePage.tsx'
import { LoginPage } from './pages/LoginPage.tsx'
import { MfaPage } from './pages/MfaPage.tsx'
import { OfferDetailPage } from './pages/OfferDetailPage.tsx'
import { OfferFormPage } from './pages/OfferFormPage.tsx'
import { OffersCatalogPage } from './pages/OffersCatalogPage.tsx'
import { ProfilePage } from './pages/ProfilePage.tsx'
import { RegisterCompanyPage } from './pages/RegisterCompanyPage.tsx'
import { RegisterStudentPage } from './pages/RegisterStudentPage.tsx'
import { ResetPasswordPage } from './pages/ResetPasswordPage.tsx'
import { StudentSpacePage } from './pages/StudentSpacePage.tsx'
import { SupervisorSpacePage } from './pages/SupervisorSpacePage.tsx'
import { TutorSpacePage } from './pages/TutorSpacePage.tsx'
import { useAppRouter } from './router/useAppRouter.ts'

function AppRoutes() {
  const { pathname, navigate } = useAppRouter()

  if (pathname === '/') {
    return <HomePage onNavigate={navigate} />
  }

  if (pathname === '/connexion' || pathname === '/login') {
    return <LoginPage onNavigate={navigate} />
  }

  if (pathname === '/inscription' || pathname === '/register') {
    return <RegisterStudentPage onNavigate={navigate} />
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

  if (pathname === '/espace-encadrant') {
    return <SupervisorSpacePage onNavigate={navigate} />
  }

  if (pathname === '/espace-tuteur') {
    return <TutorSpacePage onNavigate={navigate} />
  }

  if (pathname === '/espace-etudiant') {
    return (
      <ProtectedRoute onNavigate={navigate}>
        {(profile, refresh) => (
          <StudentSpacePage user={profile} onRefresh={refresh} onNavigate={navigate} />
        )}
      </ProtectedRoute>
    )
  }

  if (pathname === '/offres') {
    return (
      <AuthenticatedRoute onNavigate={navigate}>
        {(user) => <OffersCatalogPage user={user} onNavigate={navigate} />}
      </AuthenticatedRoute>
    )
  }

  const catalogOfferMatch = /^\/offres\/([1-9]\d*)$/.exec(pathname)
  if (catalogOfferMatch) {
    return (
      <AuthenticatedRoute onNavigate={navigate}>
        {() => <OfferDetailPage offerId={Number(catalogOfferMatch[1])} onNavigate={navigate} />}
      </AuthenticatedRoute>
    )
  }

  if (pathname === '/administration') {
    return <AdminSpacePage onNavigate={navigate} />
  }

  if (pathname === '/espace-entreprise') {
    return (
      <CompanyRoute onNavigate={navigate}>
        <CompanyOffersPage onNavigate={navigate} />
      </CompanyRoute>
    )
  }

  const offerMatch = /^\/espace-entreprise\/offres\/(nouvelle|[1-9]\d*)$/.exec(pathname)
  if (offerMatch) {
    const offerId = offerMatch[1] === 'nouvelle' ? null : Number(offerMatch[1])
    return (
      <CompanyRoute onNavigate={navigate}>
        <OfferFormPage offerId={offerId} onNavigate={navigate} />
      </CompanyRoute>
    )
  }

  return (
    <AuthLayout titre="Page introuvable">
      <div className="auth-actions-centre">
        <a
          className="bouton-auth-principal"
          href="/"
          onClick={(event) => {
            event.preventDefault()
            navigate('/')
          }}
        >
          Retour à l’accueil
        </a>
      </div>
    </AuthLayout>
  )
}

export default function App() {
  return (
    <AuthProvider>
      <AppRoutes />
    </AuthProvider>
  )
}
