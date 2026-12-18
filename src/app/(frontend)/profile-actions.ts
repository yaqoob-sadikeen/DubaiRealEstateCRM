'use server'

// Server Actions for staff profile pictures. Anyone may change their own;
// administrators may change anyone's.

import { eq } from 'drizzle-orm'
import { db } from '@/db'
import { users } from '@/db/schema'
import { isAdmin } from '@/lib/access'
import { fail, SESSION_EXPIRED, throttle, type ActionResult } from '@/lib/action-helpers'
import { getCurrentAppUser } from '@/lib/app-auth'
import { audit } from '@/lib/audit'
import { avatarUrlOf } from '@/lib/crm-data'
import { imageType } from '@/lib/image-type'
import { isUuid } from '@/lib/lead-validation'
import { logError } from '@/lib/log'
import { deleteStoredFile, saveFile } from '@/lib/storage'

/** The phone resizes pictures to 512 px before sending, so 2 MB is plenty. */
const MAX_AVATAR_BYTES = 2 * 1024 * 1024
const NOT_ALLOWED = 'Only administrators can change another person’s profile picture.'

type AvatarResult = ActionResult<{ avatarUrl: string | null }>

type DbUser = NonNullable<Awaited<ReturnType<typeof getCurrentAppUser>>>
type Found = { error: ActionResult<never> } | { user: DbUser; member: typeof users.$inferSelect }

async function memberToChange(memberId: unknown): Promise<Found> {
  const user = await getCurrentAppUser()
  if (!user) return { error: fail(SESSION_EXPIRED) }
  const limited = throttle(user)
  if (limited) return { error: limited }
  if (!isUuid(memberId)) return { error: fail('This staff member could not be found.') }
  if (memberId !== user.id && !isAdmin(user)) return { error: fail(NOT_ALLOWED) }
  const [member] = await db.select().from(users).where(eq(users.id, memberId)).limit(1)
  if (!member) return { error: fail('This staff member could not be found.') }
  return { user, member }
}

/** Sets a staff member's profile picture (JPEG, PNG or WebP). */
export async function uploadAvatarAction(formData: FormData): Promise<AvatarResult> {
  const found = await memberToChange(formData.get('memberId'))
  if ('error' in found) return found.error
  const { user, member } = found
  const file = formData.get('file')
  if (!(file instanceof File) || file.size === 0) return fail('Choose a photo.')
  if (file.size > MAX_AVATAR_BYTES) return fail('Profile pictures must be 2 MB or smaller.')
  const avatarId = crypto.randomUUID()
  try {
    const bytes = Buffer.from(await file.arrayBuffer())
    const avatarType = imageType(bytes)
    if (!avatarType) return fail('Use a JPEG, PNG or WebP photo.')
    await saveFile(`avatars/${avatarId}`, bytes)
    await db.update(users).set({ avatarId, avatarType }).where(eq(users.id, member.id))
    if (member.avatarId) await deleteStoredFile(`avatars/${member.avatarId}`)
    await audit({
      actor: user,
      action: 'staff.avatar',
      entityType: 'user',
      entityId: member.id,
      teamId: member.teamId,
      summary: member.id === user.id ? 'Changed their profile picture' : `Changed ${member.name}’s profile picture`,
    })
    return { ok: true, data: { avatarUrl: avatarUrlOf({ avatarId }) } }
  } catch (error) {
    logError('uploadAvatarAction', error, { userId: user.id, memberId: member.id })
    await deleteStoredFile(`avatars/${avatarId}`)
    return fail('The profile picture could not be saved.')
  }
}

/** Removes a staff member's profile picture (their initials show instead). */
export async function removeAvatarAction(memberId: string | number): Promise<AvatarResult> {
  const found = await memberToChange(memberId)
  if ('error' in found) return found.error
  const { user, member } = found
  if (!member.avatarId) return { ok: true, data: { avatarUrl: null } }
  try {
    await db.update(users).set({ avatarId: null, avatarType: null }).where(eq(users.id, member.id))
    await deleteStoredFile(`avatars/${member.avatarId}`)
    await audit({
      actor: user,
      action: 'staff.avatar',
      entityType: 'user',
      entityId: member.id,
      teamId: member.teamId,
      summary: member.id === user.id ? 'Removed their profile picture' : `Removed ${member.name}’s profile picture`,
    })
    return { ok: true, data: { avatarUrl: null } }
  } catch (error) {
    logError('removeAvatarAction', error, { userId: user.id, memberId: member.id })
    return fail('The profile picture could not be removed.')
  }
}
