export type ThemePreference = 'system' | 'light' | 'dark'

const THEME_STORAGE_KEY = 'plateforme-pfe.theme'

function applyThemeToDocument(theme: ThemePreference) {
  if (theme === 'system') {
    delete document.documentElement.dataset.theme
  } else {
    document.documentElement.dataset.theme = theme
  }
  const meta = document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]')
  if (meta) {
    meta.content = theme === 'system' ? 'light dark' : theme
  }
}

export function currentThemePreference(): ThemePreference {
  const theme = document.documentElement.dataset.theme
  return theme === 'light' || theme === 'dark' ? theme : 'system'
}

export function restoreThemePreference() {
  try {
    const savedTheme = localStorage.getItem(THEME_STORAGE_KEY)
    if (savedTheme === 'light' || savedTheme === 'dark') {
      applyThemeToDocument(savedTheme)
      return
    }
  } catch {
    // The stylesheet follows the system appearance when storage is unavailable.
  }
  applyThemeToDocument('system')
}

export function setThemePreference(theme: ThemePreference) {
  applyThemeToDocument(theme)
  try {
    if (theme === 'system') localStorage.removeItem(THEME_STORAGE_KEY)
    else localStorage.setItem(THEME_STORAGE_KEY, theme)
  } catch {
    // Keep the active preference for this page when storage is unavailable.
  }
}

export function subscribeThemeStorage(onChange: (theme: ThemePreference) => void): () => void {
  function handleStorage(event: StorageEvent) {
    if (event.key !== THEME_STORAGE_KEY && event.key !== null) return
    const next: ThemePreference =
      event.newValue === 'light' || event.newValue === 'dark' ? event.newValue : 'system'
    applyThemeToDocument(next)
    onChange(next)
  }
  window.addEventListener('storage', handleStorage)
  return () => window.removeEventListener('storage', handleStorage)
}
