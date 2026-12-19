import { cookies } from 'next/headers'
import { NextResponse } from 'next/server'
import { getSessionState } from '@/lib/app-auth'
import { audit } from '@/lib/audit'
import { FIREBASE_SESSION_COOKIE } from '@/lib/firebase-admin'
import { logError } from '@/lib/log'
import { MFA_COOKIE } from '@/lib/mfa'
import { endSessionByCookie } from '@/lib/sessions'

/**
 * Signs out this device only: its session row is removed, so the cookie (or a
 * copy of it) stops working, while the person's other devices stay signed in.
 * Settings → Security signs out the others.
 */
export async function POST() {
  // Also an admin who signed out at the two-step code screen.
  const user = (await getSessionState())?.user ?? null
  const sessionCookie = (await cookies()).get(FIREBASE_SESSION_COOKIE)?.value
  if (sessionCookie) {
    try {
      await endSessionByCookie(sessionCookie)
    } catch (error) {
      logError('signOut.endSession', error, { userId: user?.id ?? null })
    }
  }
  if (user) {
    await audit({
      actor: user,
      action: 'auth.sign_out',
      entityType: 'user',
      entityId: user.id,
      summary: `${user.name} signed out`,
    })
  }

  const response = NextResponse.json({ ok: true })
  response.cookies.delete(FIREBASE_SESSION_COOKIE)
  response.cookies.delete(MFA_COOKIE)
  return response
}
