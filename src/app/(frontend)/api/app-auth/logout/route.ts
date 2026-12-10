import { cookies } from 'next/headers'
import { NextResponse } from 'next/server'
import { getCurrentAppUser } from '@/lib/app-auth'
import { audit } from '@/lib/audit'
import {
  FIREBASE_SESSION_COOKIE,
  firebaseAdminAuth,
  isFirebaseServerConfigured,
  revokeSessions,
} from '@/lib/firebase-admin'

export async function POST() {
  const user = await getCurrentAppUser()
  // End the session on Firebase's side too, so a copied cookie stops working.
  const firebaseSession = (await cookies()).get(FIREBASE_SESSION_COOKIE)?.value
  if (firebaseSession && isFirebaseServerConfigured()) {
    try {
      const { uid } = await firebaseAdminAuth().verifySessionCookie(firebaseSession)
      await revokeSessions(uid)
    } catch {
      // Already expired or invalid — clearing the cookie is enough.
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
  return response
}
