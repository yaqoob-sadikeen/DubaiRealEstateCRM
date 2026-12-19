// Photos for the portal feed. A portal downloads each photo once and copies it
// to its own servers. Only photos of properties currently listed on that
// portal are served; every other photo stays private.

import { logError } from '@/lib/log'
import { feedForToken, photoListedOn } from '@/lib/portal-listings'
import { rateLimit } from '@/lib/rate-limit'
import { readStoredFile } from '@/lib/storage'

export async function GET(_request: Request, { params }: { params: Promise<{ token: string; id: string }> }) {
  const { token, id } = await params
  if (!/^[0-9a-f-]{36}$/i.test(id)) return new Response('Not found.', { status: 404 })
  const feed = await feedForToken(token)
  if (!feed) return new Response('Not found.', { status: 404 })
  const limit = rateLimit(`feed-photos:${feed.id}`, 2000, 60_000)
  if (!limit.ok) return new Response('Too many requests.', { status: 429, headers: { 'Retry-After': String(limit.retryAfterSec) } })
  const photo = await photoListedOn(id, feed.portal)
  if (!photo) return new Response('Not found.', { status: 404 })
  try {
    const bytes = await readStoredFile(photo.storageKey)
    return new Response(new Uint8Array(bytes), {
      headers: {
        'Content-Type': photo.mimeType,
        'Content-Length': String(bytes.length),
        'Cache-Control': 'public, max-age=86400',
        'X-Content-Type-Options': 'nosniff',
        'X-Robots-Tag': 'noindex',
      },
    })
  } catch (error) {
    logError('portalFeed.photo', error, { photoId: id })
    return new Response('Not found.', { status: 404 })
  }
}
