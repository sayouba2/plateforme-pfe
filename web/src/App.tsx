import './App.css'
import { AuthLayout } from './components/layout/AuthLayout.tsx'
import { ProtectedRoute } from './components/layout/ProtectedRoute.tsx'
import { AuthProvider } from './context/AuthContext.tsx'
import { AdminSpacePage } from './pages/AdminSpacePage.tsx'
import { ConfirmEmailPage } from './pages/ConfirmEmailPage.tsx'
import { HomePage } from './pages/HomePage.tsx'
import { LoginPage } from './pages/LoginPage.tsx'
import { RegisterStudentPage } from './pages/RegisterStudentPage.tsx'
import { StudentSpacePage } from './pages/StudentSpacePage.tsx'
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

  if (pathname === '/confirmation') {
    return <ConfirmEmailPage onNavigate={navigate} />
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

  if (pathname === '/administration') {
    return <AdminSpacePage onNavigate={navigate} />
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
