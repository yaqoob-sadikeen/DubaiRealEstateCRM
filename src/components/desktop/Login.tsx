'use client'

import { useEffect, useState } from 'react'
import { type AppSession, type CRMInitialData } from '@/lib/crm-data'
import { Icon } from '@/components/Icon'
import { Role } from '@/data/mockData'
import { Brand } from '@/components/desktop/shared'

/** Response from the sign-in API route. */
export type SignInResult =
  | { ok: false; error: string; pending?: boolean; unverified?: boolean }
  | { ok: true; data: CRMInitialData & { session: AppSession } }
  /** An admin: the two-step code comes next. */
  | { ok: true; mfa: 'setup' | 'verify'; name: string }
/** What a login-screen handler reports back: an error, a notice, or nothing (success/cancel). */
export type LoginFeedback = { error?: string; info?: string } | null

export const demoLoginOptions: { role: Role; label: string; access: string }[] = [
  { role: 'Admin', label: 'Admin', access: 'Full access' },
  { role: 'Manager', label: 'Manager', access: 'All but user admin' },
  { role: 'Agent', label: 'Agent', access: 'Own leads only' },
]

export function GoogleLogo() {
  return (
    <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true">
      <path
        fill="#EA4335"
        d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
      />
      <path
        fill="#4285F4"
        d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
      />
      <path
        fill="#FBBC05"
        d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
      />
      <path
        fill="#34A853"
        d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
      />
    </svg>
  )
}

/** Where an admin stands after the password step (src/lib/mfa.ts). */
export type MfaPending = { step: 'setup' | 'verify'; name: string }
export type SignedInData = CRMInitialData & { session: AppSession }

/**
 * Two-step sign-in for admins: set up an authenticator app the first time (QR
 * code or a key to type, then the first code and ten recovery codes), and give
 * a code at every sign-in after that. Demo logins never see it.
 */
export function TwoStepSignIn({
  pending,
  onSignedIn,
  onCancel,
}: {
  pending: MfaPending
  onSignedIn: (data: SignedInData) => void
  onCancel: () => void
}) {
  const [setup, setSetup] = useState<{ secret: string; qr: string } | null>(null)
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [useRecovery, setUseRecovery] = useState(false)
  const [codes, setCodes] = useState<{ list: string[]; data: SignedInData } | null>(null)
  const call = async (body: Record<string, string>) => {
    const response = await fetch('/api/app-auth/mfa', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
    return (await response.json().catch(() => ({ ok: false, error: 'Something went wrong. Please try again.' }))) as {
      ok: boolean
      error?: string
      secret?: string
      qr?: string
      recoveryCodes?: string[]
      recoveryLeft?: number
      data?: SignedInData
    }
  }
  useEffect(() => {
    if (pending.step !== 'setup') return
    void call({ action: 'setup-start' }).then((result) =>
      result.ok && result.secret && result.qr ? setSetup({ secret: result.secret, qr: result.qr }) : setError(result.error ?? ''),
    )
  }, [pending.step])
  const submit = async () => {
    setBusy(true)
    setError('')
    const result = await call({ action: pending.step === 'setup' ? 'setup-confirm' : 'verify', code })
    setBusy(false)
    if (!result.ok || !result.data) {
      setError(result.error ?? 'That code didn’t work.')
      return
    }
    if (result.recoveryCodes) setCodes({ list: result.recoveryCodes, data: result.data })
    else onSignedIn(result.data)
  }
  const grouped = setup?.secret.match(/.{1,4}/g)?.join(' ') ?? ''

  return (
    <div className="login-page">
      <div className="login-brand-panel">
        <div className="login-pattern" />
        <div className="login-brand-content">
          <Brand />
          <div className="login-quote">
            <span>UAE REAL ESTATE CRM</span>
            <h1>One more step.</h1>
            <p>Admin accounts can see every client’s documents, so they sign in with a code from their phone as well.</p>
          </div>
          <small>Dubai, United Arab Emirates</small>
        </div>
      </div>
      <div className="login-form-panel">
        <form
          className="login-card two-step-card"
          aria-label="Two-step sign-in"
          onSubmit={(event) => {
            event.preventDefault()
            if (codes) onSignedIn(codes.data)
            else void submit()
          }}
        >
          <div className="mobile-login-brand">
            <Brand light />
          </div>
          <span className="eyebrow">TWO-STEP SIGN-IN</span>
          {codes ? (
            <>
              <h2>Save your recovery codes</h2>
              <p>
                If you lose your phone, each of these lets you sign in once. Keep them somewhere safe, away from your phone.
                They won’t be shown again.
              </p>
              <ul className="recovery-codes" aria-label="Recovery codes">
                {codes.list.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
              <button
                type="button"
                className="outline-btn"
                onClick={() => void navigator.clipboard?.writeText(codes.list.join('\n')).catch(() => undefined)}
              >
                Copy codes
              </button>
              <button className="primary-btn login-btn">I’ve saved them, continue</button>
            </>
          ) : (
            <>
              <h2>{pending.step === 'setup' ? 'Set up your authenticator app' : `Enter your code, ${pending.name.split(' ')[0]}`}</h2>
              {pending.step === 'setup' ? (
                <>
                  <p>
                    In Google Authenticator, Microsoft Authenticator or another authenticator app, add an account and scan
                    this code. Then type the 6-digit code it shows.
                  </p>
                  {setup ? (
                    <div className="two-step-setup">
                      {/* eslint-disable-next-line @next/next/no-img-element -- a data: URL made on the server */}
                      <img src={setup.qr} alt="QR code for your authenticator app" width={180} height={180} />
                      <span>Can’t scan? Type this key:</span>
                      <code aria-label="Setup key">{grouped}</code>
                    </div>
                  ) : (
                    !error && <p>Preparing your code…</p>
                  )}
                </>
              ) : (
                <p>
                  {useRecovery
                    ? 'Type one of the recovery codes you saved when you set up two-step sign-in.'
                    : 'Open your authenticator app and type the 6-digit code for Svish Realty CRM.'}
                </p>
              )}
              <label>
                {useRecovery ? 'Recovery code' : '6-digit code'}
                <input
                  value={code}
                  onChange={(event) => setCode(event.target.value)}
                  inputMode={useRecovery ? 'text' : 'numeric'}
                  autoComplete="one-time-code"
                  maxLength={useRecovery ? 12 : 7}
                  required
                  autoFocus
                  placeholder={useRecovery ? 'xxxx-xxxx' : '123456'}
                  aria-label={useRecovery ? 'Recovery code' : 'Two-step code'}
                />
              </label>
              {error && <p className="login-error">{error}</p>}
              <button className="primary-btn login-btn" disabled={busy || (pending.step === 'setup' && !setup)}>
                {busy ? 'Checking…' : pending.step === 'setup' ? 'Turn on and continue' : 'Continue'}
              </button>
              <div className="remember-row">
                {pending.step === 'verify' ? (
                  <button
                    type="button"
                    className="link-btn"
                    onClick={() => {
                      setUseRecovery(!useRecovery)
                      setCode('')
                      setError('')
                    }}
                  >
                    {useRecovery ? 'Use the app instead' : 'Lost your phone? Use a recovery code'}
                  </button>
                ) : (
                  <span />
                )}
                <button type="button" className="link-btn" onClick={onCancel}>
                  Sign out
                </button>
              </div>
            </>
          )}
        </form>
      </div>
    </div>
  )
}

export function Login({
  onLogin,
  onSignUp,
  onResetPassword,
  onGoogleLogin,
  onDemoLogin,
}: {
  onLogin?: (email: string, password: string) => Promise<LoginFeedback>
  onSignUp?: (name: string, email: string, password: string) => Promise<LoginFeedback>
  onResetPassword?: (email: string) => Promise<LoginFeedback>
  /** Resolves to feedback, or null on success or cancel. */
  onGoogleLogin?: () => Promise<LoginFeedback>
  onDemoLogin?: (role: Role) => void
}) {
  const [mode, setMode] = useState<'signin' | 'signup' | 'reset'>('signin')
  const [show, setShow] = useState(false)
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [info, setInfo] = useState('')
  const [pending, setPending] = useState(false)
  const [googlePending, setGooglePending] = useState(false)
  const busy = pending || googlePending
  const accountsEnabled = Boolean(onLogin)

  const switchMode = (next: typeof mode) => {
    setMode(next)
    setError('')
    setInfo('')
    setPassword('')
  }
  const showFeedback = (feedback: LoginFeedback) => {
    setError(feedback?.error ?? '')
    setInfo(feedback?.info ?? '')
  }

  const heading =
    mode === 'signup'
      ? { title: 'Create your account', text: 'An administrator approves new staff accounts.' }
      : mode === 'reset'
        ? { title: 'Reset your password', text: 'We’ll email you a link to choose a new password.' }
        : { title: 'Welcome back', text: 'Sign in to access your workspace.' }

  return (
    <div className="login-page">
      <div className="login-brand-panel">
        <div className="login-pattern" />
        <div className="login-brand-content">
          <Brand />
          <div className="login-quote">
            <span>UAE REAL ESTATE CRM</span>
            <h1>
              Relationships first.
              <br />
              Opportunities followed.
            </h1>
            <p>One calm, focused workspace for every client conversation and property journey.</p>
          </div>
          <small>Dubai, United Arab Emirates</small>
        </div>
      </div>
      <div className="login-form-panel">
        <form
          className="login-card"
          onSubmit={async (e) => {
            e.preventDefault()
            if (!accountsEnabled) return
            setPending(true)
            showFeedback(null)
            let feedback: LoginFeedback = null
            if (mode === 'signin') feedback = (await onLogin?.(email, password)) ?? null
            else if (mode === 'signup') {
              feedback = (await onSignUp?.(name, email, password)) ?? null
              if (feedback?.info) {
                setMode('signin')
                setPassword('')
              }
            } else feedback = (await onResetPassword?.(email)) ?? null
            showFeedback(feedback)
            setPending(false)
          }}
        >
          <div className="mobile-login-brand">
            <Brand light />
          </div>
          <span className="eyebrow">STAFF PORTAL</span>
          <h2>{heading.title}</h2>
          <p>{heading.text}</p>
          {!accountsEnabled && (
            <p className="login-error">
              Sign-in isn’t configured on this server yet. Add the Firebase settings to .env.local.
            </p>
          )}
          {mode === 'signup' && (
            <label>
              Full name
              <input
                value={name}
                autoComplete="name"
                required
                onChange={(event) => setName(event.target.value)}
                placeholder="Your name"
              />
            </label>
          )}
          <label>
            Email address
            <input
              type="email"
              value={email}
              autoComplete="email"
              required
              onChange={(event) => setEmail(event.target.value)}
              placeholder="you@svishrealty.com"
            />
          </label>
          {mode !== 'reset' && (
            <label>
              Password
              <div className="password-wrap">
                <input
                  type={show ? 'text' : 'password'}
                  value={password}
                  required
                  minLength={mode === 'signup' ? 8 : undefined}
                  autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                  onChange={(event) => setPassword(event.target.value)}
                />
                <button
                  type="button"
                  aria-label={show ? 'Hide password' : 'Show password'}
                  onClick={() => setShow(!show)}
                >
                  <Icon name="eye" />
                </button>
              </div>
            </label>
          )}
          {mode === 'signin' && (
            <div className="remember-row">
              <span />
              <button type="button" className="link-btn" onClick={() => switchMode('reset')}>
                Forgot password?
              </button>
            </div>
          )}
          {error && <p className="login-error">{error}</p>}
          {info && (
            <p className="mt-3 rounded-md bg-[var(--tone-green-bg)] px-3 py-2 text-xs text-[var(--tone-green-fg)]">{info}</p>
          )}
          <button className="primary-btn login-btn" disabled={busy || !accountsEnabled}>
            {mode === 'signup'
              ? pending
                ? 'Creating account…'
                : 'Create account'
              : mode === 'reset'
                ? pending
                  ? 'Sending…'
                  : 'Send reset link'
                : pending
                  ? 'Signing in…'
                  : 'Sign in'}{' '}
            <Icon name="arrow" />
          </button>
          {mode !== 'signin' ? (
            <button
              type="button"
              className="link-btn mt-3 w-full text-center"
              onClick={() => switchMode('signin')}
            >
              Back to sign in
            </button>
          ) : (
            accountsEnabled && (
              <p className="mt-3 text-center text-xs text-[#8d95a2]">
                New to Svish?{' '}
                <button type="button" className="link-btn" onClick={() => switchMode('signup')}>
                  Create an account
                </button>
              </p>
            )
          )}
          {onGoogleLogin && mode !== 'reset' && (
            <>
              <div className="mt-4 flex items-center gap-3 text-[length:calc(10px*var(--text-scale))] text-[#8d95a2]">
                <span className="h-px flex-1 bg-[#e3e6eb]" />
                or
                <span className="h-px flex-1 bg-[#e3e6eb]" />
              </div>
              <button
                type="button"
                className="mt-4 flex h-[46px] w-full items-center justify-center gap-3 rounded-[7px] border border-[#dadce0] bg-white text-[length:calc(13px*var(--text-scale))] font-medium text-[#3c4043] transition-colors hover:bg-[#f8f9fa] disabled:opacity-60"
                disabled={busy}
                onClick={async () => {
                  setGooglePending(true)
                  showFeedback(null)
                  showFeedback(await onGoogleLogin())
                  setGooglePending(false)
                }}
              >
                <GoogleLogo />
                {googlePending ? 'Signing in with Google…' : 'Continue with Google'}
              </button>
            </>
          )}
          {onDemoLogin && mode === 'signin' && (
            <div className="mt-5">
              <div className="flex items-center gap-3 text-[length:calc(9px*var(--text-scale))] font-semibold tracking-[0.12em] text-[#8d95a2]">
                <span className="h-px flex-1 bg-[#e3e6eb]" />
                QUICK DEMO ACCESS
                <span className="h-px flex-1 bg-[#e3e6eb]" />
              </div>
              <div className="mt-3 grid grid-cols-3 gap-2">
                {demoLoginOptions.map((option) => (
                  <button
                    key={option.role}
                    type="button"
                    className="outline-btn !h-auto !flex-col !gap-0.5 !px-2 !py-2.5"
                    onClick={() => onDemoLogin(option.role)}
                  >
                    <span className="text-xs">{option.label}</span>
                    <span className="text-[length:calc(9px*var(--text-scale))] font-medium text-[#8d95a2]">{option.access}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
          <p className="privacy-copy">
            <Icon name="lock" size={13} /> Secure access for approved staff only
          </p>
        </form>
      </div>
    </div>
  )
}
