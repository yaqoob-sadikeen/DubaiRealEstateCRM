'use client'

// Registers public/sw.js so the installed app opens without a connection.
// Production only: in development it would serve stale code.

export function registerServiceWorker() {
  if (process.env.NODE_ENV !== 'production' || typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return
  navigator.serviceWorker.register('/sw.js').catch(() => undefined)
}

/** Deletes the offline copy of the app (it contains the signed-in person's data). */
export async function clearOfflineCopies() {
  if (typeof caches === 'undefined') return
  const keys = await caches.keys()
  await Promise.all(keys.filter((key) => key.startsWith('svish-pages')).map((key) => caches.delete(key)))
}
