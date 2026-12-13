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
        surtitre="Inscription étudiant"
        titre="Écran d’inscription."
        description="La vue d’inscription étudiant est développée sur la branche dédiée feat/student-registration."
        onNavigate={navigate}
        headerAction={{ label: 'Se connecter', path: '/login' }}
      >
        <div className="carte-entete">
          <h2>Inscription en cours d’intégration</h2>
          <p>
            Vous pouvez tester la connexion étudiant ou revenir à l’accueil en attendant la fusion
            de la branche d’inscription.
          </p>
        </div>
        <div className="actions-accueil">
          <a
            className="bouton-principal bouton-lien"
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
