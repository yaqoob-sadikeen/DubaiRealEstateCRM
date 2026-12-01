import 'server-only'

import config from '@payload-config'
import { cookies } from 'next/headers'
import { getPayload } from 'payload'
import type { User } from '@/payload-types'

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

export function createAppAuth(appUserCollection: typeof APP_USER_COLLECTION) {
  return {
    async currentUser(): Promise<User | null> {
      const token = (await cookies()).get(APP_SESSION_COOKIE)?.value
      if (!token) return null

      const payload = await getPayload({ config })
      const authHeaders = new Headers({ Authorization: `JWT ${token}` })
      const { user } = await payload.auth({ headers: authHeaders })

      if (!user || user.collection !== appUserCollection) return null
      return user as User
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
      ;(await cookies()).delete(APP_SESSION_COOKIE)
    },
  }
}

export const appAuth = createAppAuth(APP_USER_COLLECTION)
export const getCurrentAppUser = appAuth.currentUser
