import { useCallback, useEffect, useState } from 'react'

export interface NavigateOptions {
  readonly replace?: boolean
}

export function normalizeAppPath(pathname: string): string {
  if (!pathname || pathname === '/') {
    return '/'
  }
  const trimmed = pathname.endsWith('/') ? pathname.slice(0, -1) : pathname
  return trimmed || '/'
}

export function useAppRouter() {
  const [pathname, setPathname] = useState<string>(() =>
    normalizeAppPath(window.location.pathname),
  )

  useEffect(() => {
    const handlePopState = () => {
      setPathname(normalizeAppPath(window.location.pathname))
    }
    window.addEventListener('popstate', handlePopState)
    return () => {
      window.removeEventListener('popstate', handlePopState)
    }
  }, [])

  const navigate = useCallback((to: string, options: NavigateOptions = {}) => {
    const target = normalizeAppPath(to)
    if (normalizeAppPath(window.location.pathname) === target) {
      return
    }
    if (options.replace) {
      window.history.replaceState(null, '', target)
    } else {
      window.history.pushState(null, '', target)
    }
    setPathname(target)
    window.scrollTo(0, 0)
  }, [])

  return { pathname, navigate }
}
