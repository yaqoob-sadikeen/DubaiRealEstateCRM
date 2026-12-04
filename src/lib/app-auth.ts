import 'server-only'

import { randomBytes } from 'crypto'
import config from '@payload-config'
import { cookies } from 'next/headers'
import { getPayload } from 'payload'
import type { User } from '@/payload-types'
import {
  FIREBASE_SESSION_COOKIE,
  firebaseAdminAuth,
  isFirebaseServerConfigured,
} from '@/lib/firebase-admin'

export const APP_SESSION_COOKIE = 'app-session'
const APP_USER_COLLECTION = 'users' as const

export const appSessionCookieOptions = {
  httpOnly: true,
  sameSite: 'none' as const,
  secure: true,
  partitioned: true,
  path: '/',
  maxAge: 8 * 60 * 60,
}

/**
 * Finds the staff account for an identity Firebase has already verified.
 * This is a system lookup (the person isn't signed in to Payload yet), so it
 * bypasses access rules; it only ever matches on the verified email.
 */
export async function findStaffByEmail(email: string): Promise<User | null> {
  const payload = await getPayload({ config })
  const result = await payload.find({
    collection: APP_USER_COLLECTION,
    where: { email: { equals: email.trim().toLowerCase() } },
    depth: 0,
    limit: 1,
    overrideAccess: true,
  })
  const doc = result.docs[0]
  // Local API docs don't carry `collection`; access rules rely on it.
  return doc ? ({ ...doc, collection: APP_USER_COLLECTION } as User) : null
}

/**
 * Creates an inactive Agent account for a new Google user. They can't see any
 * CRM data until an admin activates the account and assigns a team.
 */
export async function createPendingStaff(name: string, email: string) {
  const payload = await getPayload({ config })
  await payload.create({
    collection: APP_USER_COLLECTION,
    data: {
      name: name.trim().slice(0, 120) || email,
      email: email.trim().toLowerCase(),
      // Payload auth accounts need a password; this one is random and unused
      // because the person signs in with Google.
      password: randomBytes(32).toString('base64url'),
      role: 'agent',
      active: false,
    },
    overrideAccess: true,
  })
}

export function createAppAuth(appUserCollection: typeof APP_USER_COLLECTION) {
  return {
    async currentUser(): Promise<User | null> {
      const jar = await cookies()

      // Email/password sessions issued by Payload.
      const token = jar.get(APP_SESSION_COOKIE)?.value
      if (token) {
        try {
          const payload = await getPayload({ config })
          const authHeaders = new Headers({ Authorization: `JWT ${token}` })
          const { user } = await payload.auth({ headers: authHeaders })
          if (user && user.collection === appUserCollection) return user as User
        } catch {
          // Fall through to other session types.
        }
      }

      // Google sessions issued by Firebase.
      const firebaseSession = jar.get(FIREBASE_SESSION_COOKIE)?.value
      if (firebaseSession && isFirebaseServerConfigured()) {
        try {
          const decoded = await firebaseAdminAuth().verifySessionCookie(firebaseSession, true)
          if (!decoded.email || !decoded.email_verified) return null
          const user = await findStaffByEmail(decoded.email)
          if (user && user.active !== false) return user
        } catch {
          return null
        }
      }
      return null
    },

    async authenticate(email: string, password: string) {
      const payload = await getPayload({ config })
      const result = await payload.login({
        collection: appUserCollection,
        data: { email, password },
        overrideAccess: false,
      })
      if (!result.token || !result.user) {
        throw new Error('Unable to create an app session.')
      }

      const user = result.user as User
      if (user.collection !== appUserCollection) {
        throw new Error('Unable to create an app session.')
      }
      if (user.active === false) throw new Error('This staff account is inactive.')
      return { token: result.token, user }
    },

    async login(email: string, password: string): Promise<User> {
      const { token, user } = await this.authenticate(email, password)
      ;(await cookies()).set(APP_SESSION_COOKIE, token, appSessionCookieOptions)
      return user
    },

    async logout(): Promise<void> {
      const jar = await cookies()
      jar.delete(APP_SESSION_COOKIE)
      jar.delete(FIREBASE_SESSION_COOKIE)
    },
  }
}

export const appAuth = createAppAuth(APP_USER_COLLECTION)
export const getCurrentAppUser = appAuth.currentUser
