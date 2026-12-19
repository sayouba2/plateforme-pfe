import '@fontsource-variable/fraunces'
import '@fontsource-variable/fraunces/wght-italic.css'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { restoreThemePreference } from './components/ui/theme.ts'

restoreThemePreference()
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
