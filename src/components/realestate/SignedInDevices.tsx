'use client'

import { useEffect, useRef, useState } from 'react'
import type { SignedInDevice } from '@/app/(frontend)/session-actions'
import { endOtherSessionsAction, endSessionAction, listSessionsAction, signOutEverywhereAction } from '@/lib/crm-actions'
import { formatRelative } from '@/lib/dubai-time'
import { btn, ErrorText, Pill } from './ui'
import { ListSkeleton } from '../Skeleton'
import { confirmAction } from '@/components/confirm'

/** "just now", "3 hours ago", … to sit mid-sentence. */
const ago = (iso: string) => formatRelative(iso).replace(/^Just now$/, 'just now')

/**
 * Settings → Security (desktop and phone): where you're signed in, with a
 * button to sign out any other device or all of them at once. `highlight`: a
 * sign-in picked out from the "New sign-in" alert, with "This wasn't me".
 */
export function SignedInDevices({ demo = false, highlight = null }: { demo?: boolean; highlight?: string | null }) {
  const [devices, setDevices] = useState<SignedInDevice[] | null>(null)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [reported, setReported] = useState(false)
  const picked = useRef<HTMLLIElement>(null)

  useEffect(() => {
    if (highlight && devices) picked.current?.scrollIntoView({ block: 'center' })
  }, [highlight, devices])

  const notMe = async (device: SignedInDevice) => {
    setBusy(device.id)
    setError('')
    setNotice('')
    const result = await endSessionAction(device.id, true)
    setBusy('')
    if (!result.ok) return setError(result.error)
    setDevices(result.data)
    setReported(true)
  }

  useEffect(() => {
    if (demo) return
    void listSessionsAction().then((result) => (result.ok ? setDevices(result.data) : setError(result.error)))
  }, [demo])

  const endOne = async (device: SignedInDevice) => {
    if (!(await confirmAction({ title: `Sign out ${device.device}?`, message: 'It will need to sign in again.', confirmLabel: 'Sign out', danger: true }))) return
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
    if (!(await confirmAction({ title: 'Sign out every other device?', message: 'They will need to sign in again.', confirmLabel: 'Sign out others', danger: true }))) return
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
        !error && <ListSkeleton rows={2} label="Loading your devices" />
      ) : (
        <>
          {highlight && !devices.some((device) => device.id === highlight) && !reported && (
            <p className="rounded-lg bg-[var(--tone-neutral-bg)] px-3 py-2 text-xs !text-[var(--tone-neutral-fg)]">
              That sign-in has already ended. If it wasn’t you, change your password now (above).
            </p>
          )}
          {reported && (
            <p role="status" className="rounded-lg bg-[var(--tone-green-bg)] px-3 py-2 text-xs font-semibold !text-[var(--tone-green-fg)]">
              Signed out. Now change your password (above) so it can’t sign in again.
            </p>
          )}
          <ul className="flex flex-col divide-y divide-[var(--ui-line)] rounded-lg border border-[var(--ui-line)]">
            {devices.map((device) => (
              <li
                key={device.id}
                ref={device.id === highlight ? picked : undefined}
                className={`flex flex-wrap items-center gap-2 px-3 py-2 ${device.id === highlight ? 'signed-in-devices__picked' : ''}`}
              >
                <div className="mr-auto min-w-0">
                  <p className="text-sm font-semibold">
                    {device.device} {device.current && <Pill tone="green">This device</Pill>}{' '}
                    {device.newDevice && !device.current && <Pill tone="amber">New device</Pill>}
                  </p>
                  <p className="text-xs !text-[var(--ui-muted)]">
                    Signed in {ago(device.signedInISO)}
                    {!device.current && ` · last active ${ago(device.lastSeenISO)}`}
                    {device.ip && ` · ${device.ip}`}
                  </p>
                </div>
                {!device.current && device.id === highlight && (
                  <button className={btn.danger} disabled={Boolean(busy)} onClick={() => void notMe(device)}>
                    {busy === device.id ? 'Signing out…' : 'This wasn’t me: sign it out'}
                  </button>
                )}
                {!device.current && device.id !== highlight && (
                  <button
                    className={btn.small}
                    disabled={Boolean(busy)}
                    onClick={() => void endOne(device)}
                    aria-label={`Sign out ${device.device}`}
                  >
                    {busy === device.id ? 'Signing out…' : 'Sign out'}
                  </button>
                )}
                {device.current && device.id === highlight && (
                  <span className="w-full text-xs !text-[var(--ui-muted)]">That sign-in is this device, so it was you.</span>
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
          if (!(await confirmAction({ title: `Sign ${name} out on every device?`, message: 'Their notifications stop too, until they sign in again.', confirmLabel: 'Sign out', danger: true }))) return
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
