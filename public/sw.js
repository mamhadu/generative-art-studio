/* Generative Art Studio service worker.
 * Dependency-free and subpath-safe: every URL is relative to the SW scope
 * (the deployed site root, e.g. /generative-art-studio/), so the same script
 * works for localhost, the GitHub Pages project site and any static host.
 */
const CACHE = 'gas-shell-v1'
const SCOPE = self.registration.scope
const INDEX_URL = new URL('./index.html', SCOPE).href
const SHELL = ['./', './index.html', './manifest.webmanifest', './icon-192.png', './icon-512.png']

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(SHELL))
      .then(() => self.skipWaiting()),
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  )
})

self.addEventListener('fetch', (event) => {
  const req = event.request
  if (req.method !== 'GET') return
  let url
  try {
    url = new URL(req.url)
  } catch {
    return
  }
  // Never intercept cross-origin requests (audio, embeds, extensions, etc.).
  if (url.origin !== self.location.origin) return

  // Navigations: network-first so fresh deployments show up, falling back to
  // the cached app shell when offline.
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res && res.ok) {
            const copy = res.clone()
            caches
              .open(CACHE)
              .then((cache) => cache.put(INDEX_URL, copy))
              .catch(() => {})
          }
          return res
        })
        .catch(async () => {
          const cached = await caches.match(req, { ignoreSearch: true })
          if (cached) return cached
          const shell = await caches.match(INDEX_URL)
          return shell || Response.error()
        }),
    )
    return
  }

  // Static assets (hashed JS/CSS, icons, manifest): cache-first, then network
  // and remember successful same-origin responses for offline use.
  event.respondWith(
    caches.match(req).then((cached) => {
      if (cached) return cached
      return fetch(req)
        .then((res) => {
          if (res && res.ok && (res.type === 'basic' || res.type === 'default')) {
            const copy = res.clone()
            caches
              .open(CACHE)
              .then((cache) => cache.put(req, copy))
              .catch(() => {})
          }
          return res
        })
        .catch(() => Response.error())
    }),
  )
})
