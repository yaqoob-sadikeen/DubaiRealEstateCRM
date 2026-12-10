// Service worker: lets the installed CRM open without a connection.
//
// - App code (/_next/static, a new file name every build) and icons: cache first.
// - The app page "/": network first; the last good copy is used only when offline.
//   It holds the signed-in person's data, so the app deletes it on sign-out.
// - Never cached: API routes (documents, photos, sign-in), Server Actions (POST)
//   and in-app data requests (RSC).
const VERSION = 'v8'
const STATIC_CACHE = `svish-static-${VERSION}`
const PAGES_CACHE = `svish-pages-${VERSION}`
const ICONS = ['/manifest.webmanifest', '/icon-192.png', '/icon-512.png', '/svish-realty-logo.png', '/favicon.png']

const OFFLINE_PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Offline · Svish Realty CRM</title></head>
<body style="font-family:system-ui,sans-serif;display:grid;place-items:center;min-height:100vh;margin:0;background:#f8f7f7;color:#151517">
<main style="max-width:22rem;padding:2rem;text-align:center"><h1 style="font-size:1.25rem">You’re offline</h1>
<p>Open the CRM once while connected, and it will open offline next time.</p>
<button onclick="location.reload()" style="padding:.6rem 1.2rem;border:0;border-radius:.5rem;background:#711323;color:#fff;font-weight:600">Try again</button></main></body></html>`

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(STATIC_CACHE).then((cache) => cache.addAll(ICONS)))
  self.skipWaiting()
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== STATIC_CACHE && key !== PAGES_CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  )
})

self.addEventListener('fetch', (event) => {
  const request = event.request
  if (request.method !== 'GET') return
  const url = new URL(request.url)
  if (url.origin !== self.location.origin) return
  if (url.pathname.startsWith('/api/')) return
  if (request.headers.get('RSC') || url.searchParams.has('_rsc')) return

  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response.ok && url.pathname === '/') {
            const copy = response.clone()
            caches.open(PAGES_CACHE).then((cache) => cache.put('/', copy))
          }
          return response
        })
        .catch(async () => {
          const cached = url.pathname === '/' ? await caches.match('/', { cacheName: PAGES_CACHE }) : undefined
          return cached || new Response(OFFLINE_PAGE, { headers: { 'Content-Type': 'text/html; charset=utf-8' } })
        }),
    )
    return
  }

  if (url.pathname.startsWith('/_next/static/') || ICONS.includes(url.pathname)) {
    event.respondWith(
      caches.match(request).then(
        (cached) =>
          cached ||
          fetch(request).then((response) => {
            if (response.ok) {
              const copy = response.clone()
              caches.open(STATIC_CACHE).then((cache) => cache.put(request, copy))
            }
            return response
          }),
      ),
    )
  }
})
