'use client'

import { useCallback, useEffect, useState } from 'react'
import {
  loadNotificationSettingsAction,
  removePushDeviceAction,
  saveNotificationPrefsAction,
  saveQuietHoursAction,
  sendTestPushAction,
  type NotificationSettings as Settings,
} from '@/app/(frontend)/push-actions'
import { formatRelative } from '@/lib/dubai-time'
import { NOTIFICATION_OPTIONS, quietHoursLabel, WEEKDAYS, type NotificationKind, type QuietHours } from '@/lib/notifications'
import { disablePush, enablePush, pushDeviceState, type PushDeviceState } from '@/lib/push-client'
import { btn, ErrorText, Pill } from './ui'
import { ListSkeleton } from '../Skeleton'

const STATE_TEXT: Record<PushDeviceState, string> = {
  on: 'This device gets notifications.',
  off: 'This device doesn’t get notifications yet.',
  blocked:
    'Notifications are blocked for this site. Allow them in your browser’s site settings (the icon next to the web address), then come back here.',
  'needs-install':
    'On iPhone and iPad, notifications only work from the installed app: tap Share, then “Add to Home Screen”, open the CRM from your Home Screen and turn them on there.',
  unsupported: 'This browser can’t receive notifications. Use Chrome, Edge, Firefox or Safari.',
}

const lowerFirst = (text: string) => text.charAt(0).toLowerCase() + text.slice(1)

/** Settings → Notifications: turn push on for this device and choose what to receive. */
export function NotificationSettings({ demo = false }: { demo?: boolean }) {
  const [settings, setSettings] = useState<Settings | null>(null)
  const [device, setDevice] = useState<PushDeviceState | null>(null)
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState('')
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    const [result, state] = await Promise.all([loadNotificationSettingsAction(), pushDeviceState()])
    setDevice(state)
    if (result.ok) setSettings(result.data)
    else setError(result.error)
  }, [])

  useEffect(() => {
    if (!demo) void load()
  }, [demo, load])

  if (demo) {
    return (
      <p className="ui-scope text-sm !text-[var(--ui-muted)]">
        Notifications work when you sign in with your own account, not in the demo.
      </p>
    )
  }
  if (!settings || !device) {
    return error ? <ErrorText>{error}</ErrorText> : <ListSkeleton rows={4} label="Loading notification settings" />
  }
  if (!settings.available) {
    return (
      <p className="ui-scope text-sm !text-[var(--ui-muted)]">
        Notifications aren’t set up on the server yet. An administrator needs to run <code>npm run push:keys</code>{' '}
        and restart the CRM.
      </p>
    )
  }

  const run = async (work: () => Promise<string | null>, done: string) => {
    setBusy(true)
    setError('')
    setStatus('')
    const problem = await work()
    await load()
    setBusy(false)
    if (problem) setError(problem)
    else setStatus(done)
  }

  const toggle = async (key: NotificationKind, value: boolean) => {
    setSettings({ ...settings, prefs: { ...settings.prefs, [key]: value } })
    setError('')
    const result = await saveNotificationPrefsAction({ [key]: value })
    if (result.ok) {
      setSettings((current) => (current ? { ...current, prefs: result.data } : current))
      setStatus('Saved.')
    } else {
      setSettings((current) => (current ? { ...current, prefs: { ...current.prefs, [key]: !value } } : current))
      setError(result.error)
    }
  }

  return (
    <div className="ui-scope flex flex-col gap-6">
      <section aria-labelledby="push-device" className="flex flex-col gap-2">
        <h3 id="push-device" className="text-sm font-semibold">
          This device
        </h3>
        <div className="flex flex-wrap items-center gap-3">
          <Pill tone={device === 'on' ? 'green' : device === 'off' ? 'neutral' : 'amber'}>
            {device === 'on' ? 'On' : device === 'off' ? 'Off' : device === 'blocked' ? 'Blocked' : 'Not available'}
          </Pill>
          <p className="text-sm">{STATE_TEXT[device]}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {device === 'off' && (
            <button className={btn.primary} disabled={busy} onClick={() => void run(enablePush, 'Notifications are on for this device.')}>
              Turn on notifications
            </button>
          )}
          {device === 'on' && (
            <>
              <button
                className={btn.secondary}
                disabled={busy}
                onClick={() =>
                  void run(async () => {
                    const result = await sendTestPushAction()
                    return result.ok ? null : result.error
                  }, 'Test sent. It should appear in a few seconds.')
                }
              >
                Send a test notification
              </button>
              <button
                className={btn.secondary}
                disabled={busy}
                onClick={() =>
                  void run(async () => {
                    await disablePush()
                    return null
                  }, 'Notifications are off for this device.')
                }
              >
                Turn off on this device
              </button>
            </>
          )}
        </div>
      </section>

      <fieldset className="flex flex-col gap-3">
        <legend className="mb-2 text-sm font-semibold">What to send me</legend>
        {NOTIFICATION_OPTIONS.map((option) => (
          <label key={option.key} className="flex items-start gap-3 text-sm">
            <input
              type="checkbox"
              className="mt-1 h-4 w-4 accent-[var(--ui-accent)]"
              checked={settings.prefs[option.key]}
              onChange={(event) => void toggle(option.key, event.target.checked)}
            />
            <span className="flex flex-col">
              <strong className="font-semibold">{option.label}</strong>
              <small className="!text-[var(--ui-muted)]">{option.hint}</small>
            </span>
          </label>
        ))}
      </fieldset>

      <QuietHoursEditor
        value={settings.quietHours}
        onSaved={(quietHours) => {
          setSettings((current) => (current ? { ...current, quietHours } : current))
          setStatus('Quiet hours saved.')
        }}
      />

      <section aria-labelledby="push-devices" className="flex flex-col gap-2">
        <h3 id="push-devices" className="text-sm font-semibold">
          Your devices
        </h3>
        {settings.devices.length === 0 ? (
          <p className="text-sm !text-[var(--ui-muted)]">No device gets notifications yet.</p>
        ) : (
          <ul className="flex flex-col divide-y divide-[var(--ui-line)] rounded-lg border border-[var(--ui-line)]">
            {settings.devices.map((item) => (
              <li key={item.id} className="flex items-center justify-between gap-3 px-3 py-2 text-sm">
                <span className="flex flex-col">
                  <strong className="font-semibold">{item.device}</strong>
                  <small className="!text-[var(--ui-muted)]">
                    Added {lowerFirst(formatRelative(item.addedISO))}
                    {item.lastSentISO ? ` · last notification ${lowerFirst(formatRelative(item.lastSentISO))}` : ''}
                  </small>
                </span>
                <button
                  className={btn.small}
                  disabled={busy}
                  aria-label={`Remove ${item.device}`}
                  onClick={() =>
                    void run(async () => {
                      const result = await removePushDeviceAction(item.id)
                      return result.ok ? null : result.error
                    }, 'Device removed.')
                  }
                >
                  Remove
                </button>
              </li>
            ))}
          </ul>
        )}
        <p className="text-xs !text-[var(--ui-muted)]">
          Notifications show client names on the lock screen. Signing out stops them on that device.
        </p>
      </section>

      {status && (
        <p role="status" className="text-xs font-medium !text-[var(--tone-green-fg)]">
          {status}
        </p>
      )}
      {error && <ErrorText>{error}</ErrorText>}
    </div>
  )
}

/** Quiet hours: no notifications at night or on days off (new leads and security alerts still come). */
function QuietHoursEditor({ value, onSaved }: { value: QuietHours; onSaved: (quiet: QuietHours) => void }) {
  const [draft, setDraft] = useState<QuietHours>(value)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const changed = JSON.stringify(draft) !== JSON.stringify(value)
  const save = async () => {
    setSaving(true)
    setError('')
    const result = await saveQuietHoursAction(draft)
    setSaving(false)
    if (!result.ok) return setError(result.error)
    setDraft(result.data)
    onSaved(result.data)
  }
  const toggleDay = (day: number) =>
    setDraft((current) => ({
      ...current,
      daysOff: current.daysOff.includes(day) ? current.daysOff.filter((item) => item !== day) : [...current.daysOff, day].sort(),
    }))
  return (
    <section aria-labelledby="quiet-hours" className="flex flex-col gap-3">
      <div>
        <h3 id="quiet-hours" className="text-sm font-semibold">
          Quiet hours
        </h3>
        <p className="text-xs !text-[var(--ui-muted)]">
          No notifications at these times or on your days off, on any of your devices (Dubai time). Brand-new leads and
          security alerts still come through. Now: {quietHoursLabel(value).toLowerCase()}.
        </p>
      </div>
      <label className="flex items-center gap-3 text-sm font-semibold">
        <input
          type="checkbox"
          className="h-4 w-4 accent-[var(--ui-accent)]"
          checked={draft.on}
          onChange={(event) => setDraft({ ...draft, on: event.target.checked })}
        />
        Pause notifications at night and on days off
      </label>
      {draft.on && (
        <div className="flex flex-col gap-3 pl-7">
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <label className="flex items-center gap-2">
              From
              <input
                type="time"
                aria-label="Quiet from"
                className="rounded-lg border border-[var(--ui-line)] bg-[var(--ui-surface)] px-2 py-1"
                value={draft.from}
                onChange={(event) => setDraft({ ...draft, from: event.target.value || draft.from })}
              />
            </label>
            <label className="flex items-center gap-2">
              until
              <input
                type="time"
                aria-label="Quiet until"
                className="rounded-lg border border-[var(--ui-line)] bg-[var(--ui-surface)] px-2 py-1"
                value={draft.to}
                onChange={(event) => setDraft({ ...draft, to: event.target.value || draft.to })}
              />
            </label>
          </div>
          <fieldset>
            <legend className="mb-1.5 text-xs font-semibold">Days off (no notifications all day)</legend>
            <div className="flex flex-wrap gap-1.5">
              {WEEKDAYS.map((day, index) => (
                <label key={day} className={`quiet-day ${draft.daysOff.includes(index) ? 'is-on' : ''}`}>
                  <input type="checkbox" checked={draft.daysOff.includes(index)} onChange={() => toggleDay(index)} />
                  {day.slice(0, 3)}
                </label>
              ))}
            </div>
          </fieldset>
        </div>
      )}
      <div className="flex items-center gap-3">
        <button className={btn.primary} disabled={!changed || saving} onClick={() => void save()}>
          {saving ? 'Saving…' : 'Save quiet hours'}
        </button>
        {error && <ErrorText>{error}</ErrorText>}
      </div>
    </section>
  )
}
