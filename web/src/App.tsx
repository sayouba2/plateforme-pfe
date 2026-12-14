import './App.css'
import { AuthLayout } from './components/layout/AuthLayout.tsx'
import { ProtectedRoute } from './components/layout/ProtectedRoute.tsx'
import { AuthProvider } from './context/AuthContext.tsx'
import { HomePage } from './pages/HomePage.tsx'
import { LoginPage } from './pages/LoginPage.tsx'
import { StudentSpacePage } from './pages/StudentSpacePage.tsx'
import { useAppRouter } from './router/useAppRouter.ts'

function AppRoutes() {
  const { pathname, navigate } = useAppRouter()

  if (pathname === '/login') {
    return <LoginPage onNavigate={navigate} />
  }

  if (pathname === '/espace-etudiant') {
    return (
      <ProtectedRoute requiredRole="STUDENT" onNavigate={navigate}>
        <StudentSpacePage onNavigate={navigate} />
      </ProtectedRoute>
    )
  }

  if (pathname === '/register') {
    return (
      <AuthLayout
        titre="Inscription"
        sousTitre="L’écran d’inscription sera intégré après le lot connexion."
      >
        <div className="auth-actions-centre">
          <a
            className="bouton-auth-principal"
            href="/login"
            onClick={(event) => {
              event.preventDefault()
              navigate('/login')
            }}
          >
            Aller à la connexion
          </a>
        </div>
      </AuthLayout>
    )
  }

  return <HomePage onNavigate={navigate} />
}

export default function App() {
  return (
    <AuthProvider>
      <AppRoutes />
    </AuthProvider>
  )
}
