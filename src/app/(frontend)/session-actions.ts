'use server'

// Signed-in devices (Settings → Security): see where you're signed in and sign
// other devices out. The admin can sign anyone out everywhere (Team page), e.g.
// when a phone is lost or someone leaves.

import { and, desc, eq, gt } from 'drizzle-orm'
import { db } from '@/db'
import { knownDevices, pushSubscriptions, users, userSessions } from '@/db/schema'
import { fail, SESSION_EXPIRED, throttle, type ActionResult } from '@/lib/action-helpers'
import { getSessionState } from '@/lib/app-auth'
import { audit } from '@/lib/audit'
import { revokeSessions } from '@/lib/firebase-admin'
import { isUuid } from '@/lib/lead-validation'
import { logError, logWarn } from '@/lib/log'
import { endSessions } from '@/lib/sessions'

export type SignedInDevice = {
  id: string
  device: string
  ip: string
  signedInISO: string
  lastSeenISO: string
  current: boolean
  /** Signed in from a browser not used before (the person was alerted). */
  newDevice: boolean
}

/** The signed-in person (two-step done) and this request's session id. */
async function signedIn() {
  const state = await getSessionState()
  return state && state.mfa === 'ok' ? state : null
}

async function devicesOf(userId: string, currentId: string): Promise<SignedInDevice[]> {
  const rows = await db
    .select()
    .from(userSessions)
    .where(and(eq(userSessions.userId, userId), gt(userSessions.expiresAt, new Date())))
    .orderBy(desc(userSessions.lastSeenAt))
  return rows
    .map((row) => ({
      id: row.id,
      device: row.device || 'Browser',
      ip: row.ip ?? '',
      signedInISO: row.createdAt.toISOString(),
      lastSeenISO: row.lastSeenAt.toISOString(),
      current: row.id === currentId,
      newDevice: row.newDevice,
    }))
    .sort((a, b) => Number(b.current) - Number(a.current))
}

export async function listSessionsAction(): Promise<ActionResult<SignedInDevice[]>> {
  const state = await signedIn()
  if (!state) return fail(SESSION_EXPIRED)
  const limited = throttle(state.user)
  if (limited) return limited
  try {
    return { ok: true, data: await devicesOf(state.user.id, state.sessionId) }
  } catch (error) {
    logError('listSessionsAction', error, { userId: state.user.id })
    return fail('Your signed-in devices could not be loaded.')
  }
}

/**
 * Signs one of your other devices out (and stops its notifications). With
 * `notMe` ("This wasn't me"), the browser is also forgotten, so signing in on it
 * again raises a new alert.
 */
export async function endSessionAction(sessionId: string, notMe = false): Promise<ActionResult<SignedInDevice[]>> {
  const state = await signedIn()
  if (!state) return fail(SESSION_EXPIRED)
  const limited = throttle(state.user)
  if (limited) return limited
  if (!isUuid(sessionId)) return fail('This device could not be found.')
  if (sessionId === state.sessionId) return fail('This is the device you’re using. Use Sign out instead.')
  try {
    const [row] = await db
      .select({ device: userSessions.device, knownDeviceId: userSessions.knownDeviceId })
      .from(userSessions)
      .where(and(eq(userSessions.id, sessionId), eq(userSessions.userId, state.user.id)))
      .limit(1)
    const ended = await endSessions({ sessionId, userId: state.user.id })
    if (ended && notMe && row?.knownDeviceId) {
      await db.delete(knownDevices).where(and(eq(knownDevices.id, row.knownDeviceId), eq(knownDevices.userId, state.user.id)))
    }
    if (ended) {
      await audit({
        actor: state.user,
        action: notMe ? 'auth.not_me' : 'auth.session_end',
        entityType: 'user',
        entityId: state.user.id,
        summary: notMe
          ? `${state.user.name} reported a sign-in on ${row?.device || 'a device'} as not them; it was signed out`
          : `${state.user.name} signed out one of their other devices`,
      })
    }
    return { ok: true, data: await devicesOf(state.user.id, state.sessionId) }
  } catch (error) {
    logError('endSessionAction', error, { userId: state.user.id })
    return fail('The device could not be signed out. Please try again.')
  }
}

/** Signs out every device except this one. */
export async function endOtherSessionsAction(): Promise<ActionResult<{ ended: number; devices: SignedInDevice[] }>> {
  const state = await signedIn()
  if (!state) return fail(SESSION_EXPIRED)
  const limited = throttle(state.user)
  if (limited) return limited
  try {
    const ended = await endSessions({ userId: state.user.id, except: state.sessionId })
    if (ended) {
      await audit({
        actor: state.user,
        action: 'auth.sessions_end_others',
        entityType: 'user',
        entityId: state.user.id,
        summary: `${state.user.name} signed out ${ended} other device${ended === 1 ? '' : 's'}`,
      })
    }
    return { ok: true, data: { ended, devices: await devicesOf(state.user.id, state.sessionId) } }
  } catch (error) {
    logError('endOtherSessionsAction', error, { userId: state.user.id })
    return fail('Your other devices could not be signed out. Please try again.')
  }
}

/**
 * Admin: signs someone out on every device at once and stops notifications to
 * all their devices (a lost phone, or someone leaving).
 */
export async function signOutEverywhereAction(memberId: string): Promise<ActionResult<{ ended: number }>> {
  const state = await signedIn()
  if (!state) return fail(SESSION_EXPIRED)
  const user = state.user
  const limited = throttle(user)
  if (limited) return limited
  if (user.role !== 'admin') return fail('Only administrators can sign other people out.')
  if (!isUuid(memberId)) return fail('This staff member could not be found.')
  if (memberId === user.id) return fail('To sign yourself out elsewhere, use “Sign out all other devices” in Settings → Security.')
  try {
    const [member] = await db.select().from(users).where(eq(users.id, memberId)).limit(1)
    if (!member) return fail('This staff member could not be found.')
    const ended = await endSessions({ userId: member.id })
    // Devices registered before sign-ins were recorded, too.
    await db.delete(pushSubscriptions).where(eq(pushSubscriptions.userId, member.id))
    if (member.firebaseUid) {
      try {
        await revokeSessions(member.firebaseUid)
      } catch (error) {
        // Their sessions are already gone from user_sessions; this is a second lock.
        logWarn('signOutEverywhere', 'Firebase revoke failed', { userId: member.id, reason: String(error).slice(0, 120) })
      }
    }
    await audit({
      actor: user,
      action: 'auth.sign_out_everywhere',
      entityType: 'user',
      entityId: member.id,
      teamId: member.teamId,
      summary: `Signed ${member.name} out on every device (${ended} signed in)`,
    })
    return { ok: true, data: { ended } }
  } catch (error) {
    logError('signOutEverywhereAction', error, { userId: user.id })
    return fail('They could not be signed out. Please try again.')
  }
}
