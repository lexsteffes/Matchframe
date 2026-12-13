import react from '@vitejs/plugin-react'
import { createHash } from 'node:crypto'
import { defineConfig, type Plugin } from 'vite'

/**
 * Offline-Modus: erzeugt beim Bauen einen Service Worker (sw.js), der die App
 * selbst (HTML, JS, CSS, Icons, Schriften) auf dem Gerät zwischenspeichert.
 */
function offlineServiceWorker(): Plugin {
  return {
    name: 'matchframe-sw',
    apply: 'build',
    generateBundle(_, bundle) {
      const files = Object.keys(bundle).filter((f) => !f.endsWith('.map'))
      const assets = ['./', ...files.filter((f) => f !== 'index.html').map((f) => './' + f), './favicon.svg', './manifest.webmanifest', './icon-192.png', './icon-512.png', './apple-touch-icon.png']
      const version = createHash('sha1').update(files.sort().join('|')).digest('hex').slice(0, 10)
      this.emitFile({ type: 'asset', fileName: 'sw.js', source: swSource(version, assets) })
    },
  }
}

function swSource(version: string, assets: string[]) {
  return `// Matchframe Service Worker – automatisch erzeugt
const APP = 'mf-app-${version}'
const FONTS = 'mf-fonts'
const ASSETS = ${JSON.stringify(assets)}

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(APP).then((c) => c.addAll(ASSETS)).then(() => self.skipWaiting()))
})

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('mf-app-') && k !== APP).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  )
})

self.addEventListener('fetch', (e) => {
  const req = e.request
  if (req.method !== 'GET') return
  const url = new URL(req.url)
  // Schriften von Google: einmal laden, dann vom Gerät
  if (url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com') {
    e.respondWith(
      caches.open(FONTS).then((c) =>
        c.match(req, { ignoreVary: true }).then((hit) => hit || fetch(req).then((res) => (res.ok || res.type === 'opaque' ? c.put(req, res.clone()) : 0, res))),
      ),
    )
    return
  }
  if (url.origin !== self.location.origin || !url.pathname.startsWith(new URL(self.registration.scope).pathname)) return
  // Seite selbst: online immer die neueste Version, offline die gespeicherte
  if (req.mode === 'navigate') {
    e.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok) caches.open(APP).then((c) => c.put('./', res.clone()))
          return res
        })
        .catch(() => caches.match('./', { ignoreSearch: true, ignoreVary: true })),
    )
    return
  }
  // JS/CSS/Icons: vom Gerät, sonst aus dem Netz
  e.respondWith(caches.match(req, { ignoreSearch: true, ignoreVary: true }).then((hit) => hit || fetch(req)))
})
`
}

// Die App wird unter https://<user>.github.io/matchframe/ veröffentlicht.
export default defineConfig({
  base: '/matchframe/',
  plugins: [react(), offlineServiceWorker()],
})
