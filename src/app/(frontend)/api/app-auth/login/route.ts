import { NextResponse } from 'next/server'
import { appAuth, APP_SESSION_COOKIE, appSessionCookieOptions } from '@/lib/app-auth'
import { loadCRMData, serializeSession } from '@/lib/crm-data'

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as { email?: unknown; password?: unknown }
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase().slice(0, 254) : ''
    const password = typeof body.password === 'string' ? body.password : ''
    if (!email || !password) {
      return NextResponse.json({ ok: false, error: 'Enter your email and password.' }, { status: 400 })
    }

    const { token, user } = await appAuth.authenticate(email, password)
    const data = await loadCRMData(user)
    const response = NextResponse.json({
      ok: true,
      data: { session: serializeSession(user), ...data },
    })
    response.cookies.set(APP_SESSION_COOKIE, token, appSessionCookieOptions)
    return response
  } catch {
    return NextResponse.json(
      { ok: false, error: 'Email or password is incorrect, or the account is unavailable.' },
      { status: 401 },
    )
  }
}
