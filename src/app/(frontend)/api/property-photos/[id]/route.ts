import { eq } from 'drizzle-orm'
import { db } from '@/db'
import { propertyPhotos } from '@/db/schema'
import { getCurrentAppUser } from '@/lib/app-auth'
import { logError } from '@/lib/log'
import { rateLimit } from '@/lib/rate-limit'
import { readStoredFile } from '@/lib/storage'

/** Serves a property photo to signed-in staff (inventory is shared with everyone in the company). */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentAppUser()
  if (!user) return new Response('Please sign in.', { status: 401 })
  // Generous: a properties page shows many photos at once.
  const limit = rateLimit(`photos:${user.id}`, 600, 60_000)
  if (!limit.ok) {
    return new Response('Too many requests.', { status: 429, headers: { 'Retry-After': String(limit.retryAfterSec) } })
  }
  const { id } = await params
  if (!/^[0-9a-f-]{36}$/i.test(id)) return new Response('Not found.', { status: 404 })
  const [photo] = await db
    .select({ storageKey: propertyPhotos.storageKey, mimeType: propertyPhotos.mimeType })
    .from(propertyPhotos)
    .where(eq(propertyPhotos.id, id))
    .limit(1)
  if (!photo) return new Response('Not found.', { status: 404 })
  try {
    const bytes = await readStoredFile(photo.storageKey)
    return new Response(new Uint8Array(bytes), {
      headers: {
        'Content-Type': photo.mimeType,
        'Content-Length': String(bytes.length),
        // A photo id never changes content, so the browser may keep it (not shared caches).
        'Cache-Control': 'private, max-age=604800, immutable',
        'X-Content-Type-Options': 'nosniff',
      },
    })
  } catch (error) {
    logError('propertyPhotos.read', error, { photoId: id })
    return new Response('The photo is missing from storage.', { status: 404 })
  }
}
