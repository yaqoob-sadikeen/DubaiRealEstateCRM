import { cookies } from 'next/headers'
import { NextResponse } from 'next/server'
import { APP_SESSION_COOKIE } from '@/lib/app-auth'
import {
  FIREBASE_SESSION_COOKIE,
  firebaseAdminAuth,
  isFirebaseServerConfigured,
} from '@/lib/firebase-admin'

export async function POST() {
  // End the Google session on Firebase's side too, so a copied cookie stops working.
  const firebaseSession = (await cookies()).get(FIREBASE_SESSION_COOKIE)?.value
  if (firebaseSession && isFirebaseServerConfigured()) {
    try {
      const auth = firebaseAdminAuth()
      const { uid } = await auth.verifySessionCookie(firebaseSession)
      await auth.revokeRefreshTokens(uid)
    } catch {
      // Already expired or invalid — clearing the cookie is enough.
    }
  }

  const response = NextResponse.json({ ok: true })
  response.cookies.delete(APP_SESSION_COOKIE)
  response.cookies.delete(FIREBASE_SESSION_COOKIE)
  return response
}
