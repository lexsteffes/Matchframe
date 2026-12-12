import { useEffect, useState } from 'react'

// Einfaches Hash-Routing: #/projekte, #/projekt/<id>, #/kader, #/technik …
// (Hash statt Pfad, weil GitHub Pages keine Server-Weiterleitungen kennt.)

export type Route =
  | { name: 'projekte' }
  | { name: 'projekt'; id: string }
  | { name: 'kader' }
  | { name: 'technik' }
  | { name: 'speicher' }
  | { name: 'boards' }
  | { name: 'szenen'; projectId?: string }
  | { name: 'bald'; what: string }

export function parseRoute(hash: string): Route {
  const parts = hash.replace(/^#\/?/, '').split('/').filter(Boolean)
  switch (parts[0]) {
    case 'projekt':
      return parts[1] ? { name: 'projekt', id: decodeURIComponent(parts[1]) } : { name: 'projekte' }
    case 'kader':
      return { name: 'kader' }
    case 'technik':
      return { name: 'technik' }
    case 'speicher':
      return { name: 'speicher' }
    case 'boards':
      return { name: 'boards' }
    case 'szenen':
      return { name: 'szenen', projectId: parts[1] ? decodeURIComponent(parts[1]) : undefined }
    case 'editor':
    case 'export':
      return { name: 'bald', what: parts[0] }
    default:
      return { name: 'projekte' }
  }
}

export function navigate(path: string) {
  window.location.hash = path
}

export function useRoute(): Route {
  const [route, setRoute] = useState(() => parseRoute(window.location.hash))
  useEffect(() => {
    const on = () => setRoute(parseRoute(window.location.hash))
    window.addEventListener('hashchange', on)
    return () => window.removeEventListener('hashchange', on)
  }, [])
  return route
}
