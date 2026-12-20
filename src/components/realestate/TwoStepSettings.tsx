'use client'

import { useState } from 'react'
import { btn, ErrorText } from './ui'
import { confirmAction } from '@/components/confirm'

/**
 * Settings → Security for admins (desktop and phone): two-step sign-in is
 * always on for admin accounts; this makes a fresh set of recovery codes (the
 * old ones stop working). Demo logins don't use two-step sign-in.
 */
export function TwoStepSettings({ demo = false }: { demo?: boolean }) {
  const [codes, setCodes] = useState<string[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const renew = async () => {
    if (!(await confirmAction({ title: 'Make new recovery codes?', message: 'Your old ones stop working.', confirmLabel: 'Make new codes', danger: true }))) return
    setBusy(true)
    setError('')
    const response = await fetch('/api/app-auth/mfa', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'recovery-codes' }),
    }).catch(() => null)
    const result = (await response?.json().catch(() => null)) as { ok: boolean; error?: string; recoveryCodes?: string[] } | null
    setBusy(false)
    if (!result?.ok || !result.recoveryCodes) return setError(result?.error ?? 'New codes could not be made.')
    setCodes(result.recoveryCodes)
  }

  return (
    <section className="ui-scope two-step-settings flex flex-col gap-2" aria-label="Two-step sign-in">
      <h3 className="text-sm font-semibold">Two-step sign-in</h3>
      <p className="text-xs !text-[var(--ui-muted)]">
        Admin accounts give a code from an authenticator app each time they sign in, because they can see every client’s
        documents and ID details. If you lose your phone, sign in with a recovery code.
      </p>
      {demo ? (
        <p className="text-xs">Demo logins don’t use two-step sign-in.</p>
      ) : (
        <>
          {codes && (
            <div className="rounded-lg border border-[var(--ui-line)] p-3">
              <p className="mb-2 text-xs font-semibold">Your new recovery codes (shown once; each works once):</p>
              <ul className="recovery-codes" aria-label="Recovery codes">
                {codes.map((code) => (
                  <li key={code}>{code}</li>
                ))}
              </ul>
            </div>
          )}
          <div>
            <button className={btn.secondary} disabled={busy} onClick={() => void renew()}>
              {busy ? 'Making codes…' : 'Make new recovery codes'}
            </button>
          </div>
          {error && <ErrorText>{error}</ErrorText>}
        </>
      )}
    </section>
  )
}
