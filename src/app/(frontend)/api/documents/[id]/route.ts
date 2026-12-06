import { and, eq } from 'drizzle-orm'
import { db } from '@/db'
import { protectedDocuments } from '@/db/schema'
import { documentScope } from '@/lib/access'
import { getCurrentAppUser } from '@/lib/app-auth'
import { readStoredFile } from '@/lib/storage'

/** Downloads a protected client document after checking the viewer may see it. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentAppUser()
  if (!user) return new Response('Please sign in.', { status: 401 })

  const { id } = await params
  const [doc] = await db
    .select()
    .from(protectedDocuments)
    .where(and(eq(protectedDocuments.id, id), documentScope(user)))
    .limit(1)
  if (!doc) return new Response('Not found.', { status: 404 })

  let bytes: Buffer
  try {
    bytes = await readStoredFile(doc.storageKey)
  } catch {
    return new Response('The file is missing from storage.', { status: 404 })
  }
  return new Response(new Uint8Array(bytes), {
    headers: {
      'Content-Type': doc.mimeType,
      'Content-Length': String(bytes.length),
      'Content-Disposition': `inline; filename*=UTF-8''${encodeURIComponent(doc.fileName)}`,
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  })
}
