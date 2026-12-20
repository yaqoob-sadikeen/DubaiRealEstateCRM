'use client'

import { useEffect, useState } from 'react'
import { Icon } from '@/components/Icon'
import { sendPasswordReset } from '@/lib/firebase-client'
import { Role } from '@/data/mockData'
import { NotificationSettings } from '@/components/realestate/NotificationSettings'
import { CalendarLink } from '@/components/realestate/CalendarLink'
import { SignedInDevices } from '@/components/realestate/SignedInDevices'
import { TwoStepSettings } from '@/components/realestate/TwoStepSettings'
import { TextSizeSetting } from '@/components/realestate/TextSizeSetting'

export function MobileSettings({
  userEmail,
  notify,
  demo,
  role,
  highlightSession,
}: {
  userEmail: string
  notify: (message: string) => void
  demo: boolean
  role: Role
  /** A sign-in picked out from a "New sign-in" alert. */
  highlightSession?: string | null
}) {
  const [theme, setTheme] = useState<'Light' | 'Dark' | 'System'>(
    () => (localStorage.getItem('svish-theme') as 'Light' | 'Dark' | 'System') || 'System',
  )
  const [passwordOpen, setPasswordOpen] = useState(false)
  const [aboutOpen, setAboutOpen] = useState(false)
  useEffect(() => {
    localStorage.setItem('svish-theme', theme)
    document.documentElement.dataset.mobileTheme = theme.toLowerCase()
  }, [theme])
  return (
    <div className="m-page m-preference-settings">
      <section className="m-settings-block">
        <h2>APPEARANCE</h2>
        <div className="m-settings-segment">
          {(['Light', 'Dark', 'System'] as const).map((option) => (
            <button className={theme === option ? 'active' : ''} onClick={() => setTheme(option)} key={option}>
              {option}
            </button>
          ))}
        </div>
        <div className="m-settings-card mt-2">
          <TextSizeSetting />
        </div>
      </section>
      <section className="m-settings-block">
        <h2>NOTIFICATIONS</h2>
        <div className="m-settings-card">
          <NotificationSettings demo={demo} />
        </div>
      </section>
      <section className="m-settings-block">
        <h2>CALENDAR</h2>
        <div className="m-settings-card">
          <CalendarLink demo={demo} />
        </div>
      </section>
      <section className="m-settings-block">
        <h2>SECURITY</h2>
        <div className="m-settings-list">
          <button onClick={() => setPasswordOpen(!passwordOpen)}>
            <Icon name="lock" />
            <span>
              <strong>Change password</strong>
            </span>
            <Icon name="chevron" />
          </button>
          {passwordOpen && (
            <form
              className="m-password-form"
              onSubmit={async (event) => {
                event.preventDefault()
                setPasswordOpen(false)
                try {
                  await sendPasswordReset(userEmail)
                  notify(`Password reset link sent to ${userEmail}`)
                } catch (error) {
                  notify(error instanceof Error ? error.message : 'The reset email could not be sent.')
                }
              }}
            >
              <p>
                We’ll email a secure link to {userEmail} so you can choose a new password. If you sign in with
                Google, manage your password in your Google account instead.
              </p>
              <button className="m-primary">Email me a reset link</button>
            </form>
          )}
        </div>
        <div className="m-settings-card mt-2">
          <SignedInDevices demo={demo} highlight={highlightSession ?? null} />
        </div>
        {role === 'Admin' && (
          <div className="m-settings-card mt-2">
            <TwoStepSettings demo={demo} />
          </div>
        )}
      </section>
      <section className="m-settings-block">
        <h2>ABOUT</h2>
        <div className="m-settings-list">
          <div>
            <Icon name="settings" />
            <span>
              <strong>Time zone</strong>
            </span>
            <em>Dubai (UTC+4)</em>
          </div>
          <button onClick={() => setAboutOpen(!aboutOpen)}>
            <Icon name="document" />
            <span>
              <strong>Privacy</strong>
            </span>
            <Icon name="chevron" />
          </button>
          {aboutOpen && (
            <div className="m-terms-copy">
              Client information is visible only to signed-in staff with the right role: agents see their own
              leads, managers their team’s, and admins everything. Client documents can only be opened by managers
              and the admin, and every opening is recorded in the audit log.
            </div>
          )}
        </div>
      </section>
    </div>
  )
}
