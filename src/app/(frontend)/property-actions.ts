'use server'

// Server Actions for property photos.

import { and, asc, count, eq, min } from 'drizzle-orm'
import { db } from '@/db'
import { properties, propertyPhotos } from '@/db/schema'
import { propertyEditScope } from '@/lib/access'
import { fail, SESSION_EXPIRED, throttle, type ActionResult } from '@/lib/action-helpers'
import { getCurrentAppUser } from '@/lib/app-auth'
import { audit } from '@/lib/audit'
import type { PropertyPhoto } from '@/lib/crm-types'
import { isUuid } from '@/lib/lead-validation'
import { logError } from '@/lib/log'
import { deleteStoredFile, saveFile } from '@/lib/storage'

const MAX_PHOTO_BYTES = 8 * 1024 * 1024
const MAX_PHOTOS = 15

/** Recognises JPEG, PNG and WebP by their first bytes (not by the name or browser type). */
function imageType(bytes: Buffer): string | null {
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg'
  if (bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png'
  if (bytes.subarray(0, 4).toString('ascii') === 'RIFF' && bytes.subarray(8, 12).toString('ascii') === 'WEBP') {
    return 'image/webp'
  }
  return null
}

async function editableProperty(user: NonNullable<Awaited<ReturnType<typeof getCurrentAppUser>>>, propertyId: unknown) {
  if (!isUuid(propertyId)) return undefined
  const [property] = await db
    .select()
    .from(properties)
    .where(and(eq(properties.id, propertyId), propertyEditScope(user)))
    .limit(1)
  return property
}

/** Photos of a property in display order (the first is the cover). */
async function photosOf(propertyId: string): Promise<PropertyPhoto[]> {
  const rows = await db
    .select({ id: propertyPhotos.id })
    .from(propertyPhotos)
    .where(eq(propertyPhotos.propertyId, propertyId))
    .orderBy(asc(propertyPhotos.sortOrder), asc(propertyPhotos.createdAt))
  return rows.map((row) => ({ id: row.id, url: `/api/property-photos/${row.id}` }))
}

/** Adds a photo (JPEG, PNG or WebP, up to 8 MB) and returns the property's photos. */
export async function uploadPropertyPhotoAction(formData: FormData): Promise<ActionResult<PropertyPhoto[]>> {
  const user = await getCurrentAppUser()
  if (!user) return fail(SESSION_EXPIRED)
  const limited = throttle(user)
  if (limited) return limited
  const file = formData.get('file')
  if (!(file instanceof File) || file.size === 0) return fail('Choose a photo to upload.')
  if (file.size > MAX_PHOTO_BYTES) return fail('Photos must be 8 MB or smaller.')
  const id = crypto.randomUUID()
  const storageKey = `property-photos/${id}`
  try {
    const property = await editableProperty(user, formData.get('propertyId'))
    if (!property) return fail('Only managers, admins or whoever added this property can change its photos.')
    const [{ total }] = await db
      .select({ total: count() })
      .from(propertyPhotos)
      .where(eq(propertyPhotos.propertyId, property.id))
    if (total >= MAX_PHOTOS) return fail(`A property can have up to ${MAX_PHOTOS} photos.`)
    const bytes = Buffer.from(await file.arrayBuffer())
    const mimeType = imageType(bytes)
    if (!mimeType) return fail('Upload a JPEG, PNG or WebP photo.')
    await saveFile(storageKey, bytes)
    await db.insert(propertyPhotos).values({
      id,
      propertyId: property.id,
      storageKey,
      mimeType,
      fileSize: bytes.length,
      sortOrder: total,
      uploadedById: user.id,
    })
    await audit({
      actor: user,
      action: 'property.photo',
      entityType: 'property',
      entityId: property.id,
      summary: `Added a photo to ${property.title}`,
    })
    return { ok: true, data: await photosOf(property.id) }
  } catch (error) {
    logError('uploadPropertyPhotoAction', error, { userId: user.id })
    await deleteStoredFile(storageKey)
    return fail('The photo could not be uploaded.')
  }
}

export async function deletePropertyPhotoAction(photoId: string): Promise<ActionResult<PropertyPhoto[]>> {
  const user = await getCurrentAppUser()
  if (!user) return fail(SESSION_EXPIRED)
  const limited = throttle(user)
  if (limited) return limited
  if (!isUuid(photoId)) return fail('This photo could not be found.')
  try {
    const [photo] = await db.select().from(propertyPhotos).where(eq(propertyPhotos.id, photoId)).limit(1)
    const property = photo && (await editableProperty(user, photo.propertyId))
    if (!photo || !property) return fail('This photo could not be found.')
    await db.delete(propertyPhotos).where(eq(propertyPhotos.id, photo.id))
    await deleteStoredFile(photo.storageKey)
    await audit({
      actor: user,
      action: 'property.photo',
      entityType: 'property',
      entityId: property.id,
      summary: `Removed a photo from ${property.title}`,
    })
    return { ok: true, data: await photosOf(property.id) }
  } catch (error) {
    logError('deletePropertyPhotoAction', error, { userId: user.id })
    return fail('The photo could not be removed.')
  }
}

/** Makes a photo the cover (shown first). */
export async function setCoverPhotoAction(photoId: string): Promise<ActionResult<PropertyPhoto[]>> {
  const user = await getCurrentAppUser()
  if (!user) return fail(SESSION_EXPIRED)
  const limited = throttle(user)
  if (limited) return limited
  if (!isUuid(photoId)) return fail('This photo could not be found.')
  try {
    const [photo] = await db.select().from(propertyPhotos).where(eq(propertyPhotos.id, photoId)).limit(1)
    const property = photo && (await editableProperty(user, photo.propertyId))
    if (!photo || !property) return fail('This photo could not be found.')
    const [{ first }] = await db
      .select({ first: min(propertyPhotos.sortOrder) })
      .from(propertyPhotos)
      .where(eq(propertyPhotos.propertyId, property.id))
    await db
      .update(propertyPhotos)
      .set({ sortOrder: (first ?? 0) - 1 })
      .where(eq(propertyPhotos.id, photo.id))
    return { ok: true, data: await photosOf(property.id) }
  } catch (error) {
    logError('setCoverPhotoAction', error, { userId: user.id })
    return fail('The cover photo could not be changed.')
  }
}
