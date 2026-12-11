'use client'

// Registers public/sw.js so the installed app opens without a connection.
// Production only: in development it would serve stale code.

export function registerServiceWorker() {
  if (process.env.NODE_ENV !== 'production' || typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return
  navigator.serviceWorker.register('/sw.js').catch(() => undefined)
}

/**
 * The service worker for push notifications. Production uses the normal one;
 * during development it runs in push-only mode (no caching of app code).
 */
export async function serviceWorkerForPush(): Promise<ServiceWorkerRegistration> {
  const existing = await navigator.serviceWorker.getRegistration('/')
  if (existing) return existing
  const script = process.env.NODE_ENV === 'production' ? '/sw.js' : '/sw.js?dev=1'
  await navigator.serviceWorker.register(script)
  return navigator.serviceWorker.ready
}

/** Deletes the offline copy of the app (it contains the signed-in person's data). */
export async function clearOfflineCopies() {
  if (typeof caches === 'undefined') return
  const keys = await caches.keys()
  await Promise.all(keys.filter((key) => key.startsWith('svish-pages')).map((key) => caches.delete(key)))
}
