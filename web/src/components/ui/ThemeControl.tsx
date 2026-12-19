import { useEffect, useState } from 'react'
import type { IconName } from './Icon.tsx'
import { IconButton } from './IconButton.tsx'
import {
  currentThemePreference,
  setThemePreference,
  subscribeThemeStorage,
  type ThemePreference,
} from './theme.ts'

export function ThemeControl() {
  const [theme, setTheme] = useState(currentThemePreference)
  useEffect(() => subscribeThemeStorage(setTheme), [])

  const choices: readonly { value: ThemePreference; label: string; icon: IconName }[] = [
    { value: 'light', label: 'Thème clair', icon: 'sun' },
    { value: 'dark', label: 'Thème sombre', icon: 'moon' },
    { value: 'system', label: 'Thème système', icon: 'monitor' },
  ]

  return (
    <div className="theme-control" role="group" aria-label="Thème de l’interface">
      {choices.map(({ value, icon, label }) => (
        <IconButton key={value} icon={icon} label={label} aria-pressed={theme === value}
          onClick={() => {
            setThemePreference(value)
            setTheme(value)
          }} />
      ))}
    </div>
  )
}
