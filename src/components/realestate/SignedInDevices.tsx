'use client'

import { useEffect, useState } from 'react'
import type { SignedInDevice } from '@/app/(frontend)/session-actions'
import { endOtherSessionsAction, endSessionAction, listSessionsAction, signOutEverywhereAction } from '@/lib/crm-actions'
import { formatRelative } from '@/lib/dubai-time'
import { btn, ErrorText, Pill } from './ui'

/** "just now", "3 hours ago", … to sit mid-sentence. */
const ago = (iso: string) => formatRelative(iso).replace(/^Just now$/, 'just now')

/**
 * Settings → Security (desktop and phone): where you're signed in, with a
 * button to sign out any other device or all of them at once.
 */
export function SignedInDevices({ demo = false }: { demo?: boolean }) {
  const [devices, setDevices] = useState<SignedInDevice[] | null>(null)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  useEffect(() => {
    if (demo) return
    void listSessionsAction().then((result) => (result.ok ? setDevices(result.data) : setError(result.error)))
  }, [demo])

  const endOne = async (device: SignedInDevice) => {
    if (!window.confirm(`Sign out ${device.device}? It will need to sign in again.`)) return
    setBusy(device.id)
    setError('')
    setNotice('')
    const result = await endSessionAction(device.id)
    setBusy('')
    if (!result.ok) return setError(result.error)
    setDevices(result.data)
    setNotice(`${device.device} signed out.`)
  }
  const endOthers = async () => {
    if (!window.confirm('Sign out every other device? They will need to sign in again.')) return
    setBusy('others')
    setError('')
    setNotice('')
    const result = await endOtherSessionsAction()
    setBusy('')
    if (!result.ok) return setError(result.error)
    setDevices(result.data.devices)
    setNotice(result.data.ended ? `Signed out ${result.data.ended} other device${result.data.ended === 1 ? '' : 's'}.` : 'No other devices were signed in.')
  }

  const others = devices?.filter((device) => !device.current).length ?? 0

  return (
    <section className="ui-scope signed-in-devices flex flex-col gap-2" aria-label="Signed-in devices">
      <h3 className="text-sm font-semibold">Signed-in devices</h3>
      <p className="text-xs !text-[var(--ui-muted)]">
        Where you’re signed in now. If you lose a phone or used a shared computer, sign it out here; it also stops
        notifications on that device.
      </p>
      {demo ? (
        <p className="text-xs">Demo logins aren’t signed in on any device.</p>
      ) : !devices ? (
        !error && <p className="text-xs">Loading…</p>
      ) : (
        <>
          <ul className="flex flex-col divide-y divide-[var(--ui-line)] rounded-lg border border-[var(--ui-line)]">
            {devices.map((device) => (
              <li key={device.id} className="flex flex-wrap items-center gap-2 px-3 py-2">
                <div className="mr-auto min-w-0">
                  <p className="text-sm font-semibold">
                    {device.device} {device.current && <Pill tone="green">This device</Pill>}
                  </p>
                  <p className="text-xs !text-[var(--ui-muted)]">
                    Signed in {ago(device.signedInISO)}
                    {!device.current && ` · last active ${ago(device.lastSeenISO)}`}
                    {device.ip && ` · ${device.ip}`}
                  </p>
                </div>
                {!device.current && (
                  <button
                    className={btn.small}
                    disabled={Boolean(busy)}
                    onClick={() => void endOne(device)}
                    aria-label={`Sign out ${device.device}`}
                  >
                    {busy === device.id ? 'Signing out…' : 'Sign out'}
                  </button>
                )}
              </li>
            ))}
          </ul>
          <div>
            <button className={btn.secondary} disabled={Boolean(busy) || others === 0} onClick={() => void endOthers()}>
              {busy === 'others' ? 'Signing out…' : 'Sign out all other devices'}
            </button>
          </div>
        </>
      )}
      {notice && (
        <p role="status" className="text-xs font-semibold">
          {notice}
        </p>
      )}
      {error && <ErrorText>{error}</ErrorText>}
    </section>
  )
}

/** Team page, admins: sign a staff member out on every device (lost phone, leaving). */
export function SignOutEverywhere({
  memberId,
  name,
  className,
}: {
  memberId: string | number
  name: string
  className?: string
}) {
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  return (
    <div className="flex flex-col gap-1">
      <button
        type="button"
        className={className}
        disabled={busy}
        onClick={async () => {
          if (!window.confirm(`Sign ${name} out on every device? Their notifications stop too, until they sign in again.`)) return
          setBusy(true)
          const result = await signOutEverywhereAction(String(memberId))
          setBusy(false)
          setMessage(
            result.ok
              ? `${name} is signed out everywhere${result.data.ended ? ` (${result.data.ended} device${result.data.ended === 1 ? '' : 's'})` : ''}.`
              : result.error,
          )
        }}
      >
        {busy ? 'Signing out…' : 'Sign out everywhere'}
      </button>
      {message && (
        <span role="status" className="text-xs">
          {message}
        </span>
      )}
    </div>
  )
}
