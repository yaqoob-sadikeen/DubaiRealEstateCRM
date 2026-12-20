'use client'

import { useEffect, useState } from 'react'
import { AuditLog } from '@/components/AuditLog'
import { SettingsNav } from '@/components/SettingsNav'
import { sendPasswordReset } from '@/lib/firebase-client'
import { applyDesktopTheme, type DesktopTheme, readDesktopTheme, THEME_CHANGE_EVENT } from '@/lib/desktop-theme'
import { Lead, Role, sources, stageColors, team } from '@/data/mockData'
import { type TeamItem, type TemplateItem } from '@/lib/crm-types'
import { type StageRuleSettings } from '@/lib/stage-rules'
import { LeadCaptureSettings, PortalListingsSettings, TemplatesEditor, WhatsAppConnection } from '@/components/realestate/AdminSettings'
import { StageRulesSettings } from '@/components/realestate/StageRulesSettings'
import { CalendarLink } from '@/components/realestate/CalendarLink'
import { SignedInDevices } from '@/components/realestate/SignedInDevices'
import { TwoStepSettings } from '@/components/realestate/TwoStepSettings'
import { NotificationSettings } from '@/components/realestate/NotificationSettings'
import { EmailSettings } from '@/components/realestate/EmailSettings'
import { FollowUpSettings } from '@/components/realestate/FollowUpSettings'
import { SystemHealth } from '@/components/realestate/SystemHealth'
import { TextSizeSetting } from '@/components/realestate/TextSizeSetting'
import { ALL_STAGES, PageHeader } from '@/components/desktop/shared'

export function SettingsPage({
  userEmail,
  demo,
  role,
  templates,
  onTemplatesSaved,
  teams,
  onTeamsChanged,
  stageRules,
  onStageRulesSaved,
  open,
}: {
  userEmail: string
  demo: boolean
  role: Role
  templates: TemplateItem[]
  onTemplatesSaved: (templates: TemplateItem[]) => void
  teams: TeamItem[]
  onTeamsChanged: (teams: TeamItem[]) => void
  stageRules: StageRuleSettings
  onStageRulesSaved: (rules: StageRuleSettings) => void
  /** Open a tab (e.g. Security from a "New sign-in" alert), with a device picked out. */
  open?: { tab: string; sessionId?: string | null; at: number } | null
}) {
  const [settingsTab, setSettingsTab] = useState(open?.tab ?? 'General')
  useEffect(() => {
    if (open) setSettingsTab(open.tab)
  }, [open])
  const [passwordNotice, setPasswordNotice] = useState('')
  const [appearance, setAppearance] = useState<DesktopTheme>(readDesktopTheme)
  // Keep this selector in sync when the header switch changes the theme.
  useEffect(() => {
    const sync = (event: Event) => setAppearance((event as CustomEvent<DesktopTheme>).detail)
    window.addEventListener(THEME_CHANGE_EVENT, sync)
    return () => window.removeEventListener(THEME_CHANGE_EVENT, sync)
  }, [])
  const tabs = [
    'General',
    'Notifications',
    'Calendar',
    'Pipeline & sources',
    'Security',
    ...(role === 'Admin'
      ? ['WhatsApp templates', 'Email', 'Follow-ups', 'Lead capture', 'Portal listings', 'System health', 'Audit log']
      : []),
  ]
  return (
    <>
      <PageHeader title="Settings" description="Your workspace preferences." />
      <div className="settings-layout">
        <aside className="settings-nav">
          <SettingsNav sections={tabs} value={settingsTab} onChange={setSettingsTab} />
        </aside>
        <section className="panel settings-panel">
          <div className="settings-head">
            <div>
              <h2>{settingsTab}</h2>
              <p>
                {settingsTab === 'Notifications'
                  ? 'Reminders and new leads on your phone or computer.'
                  : settingsTab === 'Calendar'
                  ? 'Your viewings in Google, Apple or Outlook Calendar.'
                  : settingsTab === 'Pipeline & sources'
                  ? 'The stages, automatic stage changes and lead sources your team uses.'
                  : settingsTab === 'Security'
                    ? 'Manage how you sign in.'
                    : settingsTab === 'Audit log'
                      ? 'Who did what, and when.'
                      : settingsTab === 'WhatsApp templates'
                        ? 'Ready-made messages your team sends from any lead.'
                        : settingsTab === 'Email'
                        ? 'Email clients from the CRM, with your own templates.'
                        : settingsTab === 'Follow-ups'
                        ? 'Remind agents, or email clients, until a new lead replies.'
                        : settingsTab === 'System health'
                        ? 'Whether email, WhatsApp, notifications, portals and backups are working.'
                        : settingsTab === 'Lead capture'
                          ? 'Bring portal and website leads in automatically.'
                          : settingsTab === 'Portal listings'
                            ? 'Send your listings to Property Finder and Bayut automatically.'
                    : 'How the CRM looks and works for you.'}
              </p>
            </div>
          </div>
          {settingsTab === 'General' && (
            <div className="settings-form-grid">
              <div className="settings-choice full">
                <span>Appearance</span>
                <div>
                  {(['Light', 'Dark', 'System'] as const).map((option) => (
                    <button
                      className={appearance === option ? 'active' : ''}
                      onClick={() => applyDesktopTheme(option)}
                      key={option}
                    >
                      {option}
                    </button>
                  ))}
                </div>
              </div>
              <div className="full">
                <TextSizeSetting />
              </div>
              <div className="info-item">
                <span>Time zone</span>
                <strong>Dubai (GST, UTC+4) · all dates and reminders</strong>
              </div>
              <div className="info-item">
                <span>Main currency</span>
                <strong>AED · other currencies show an approximate AED value</strong>
              </div>
            </div>
          )}
          {settingsTab === 'Pipeline & sources' && (
            <div className="flex flex-col gap-5">
              <StageRulesSettings rules={stageRules} canEdit={role === 'Admin'} onSaved={onStageRulesSaved} />
              <div>
                <h3 className="mb-2 text-xs font-semibold">Pipeline stages</h3>
                <div className="editable-list">
                  {ALL_STAGES.map((stage) => (
                    <div className="editable-row stage-row" key={stage}>
                      <span className="h-3 w-3 rounded-full" style={{ background: stageColors[stage] }} />
                      <strong className="text-xs">{stage}</strong>
                      <span className="stage-type">
                        {stage === 'Won' ? 'WON' : stage === 'Lost' ? 'LOST' : 'OPEN'}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
              <div>
                <h3 className="mb-2 text-xs font-semibold">Lead sources</h3>
                <div className="flex flex-wrap gap-2">
                  {sources.map((source) => (
                    <span className="source-tag" key={source}>
                      {source}
                    </span>
                  ))}
                </div>
              </div>
              <p className="text-xs text-[var(--muted)]">
                Stages and sources are fixed for now so every report stays consistent.
              </p>
            </div>
          )}
          {settingsTab === 'Notifications' && <NotificationSettings demo={demo} />}
          {settingsTab === 'Calendar' && <CalendarLink demo={demo} />}
          {settingsTab === 'Audit log' && role === 'Admin' && <AuditLog />}
          {settingsTab === 'WhatsApp templates' && role === 'Admin' && (
            <>
              <WhatsAppConnection />
              <TemplatesEditor templates={templates} onSaved={onTemplatesSaved} />
            </>
          )}
          {settingsTab === 'Email' && role === 'Admin' && <EmailSettings />}
          {settingsTab === 'Follow-ups' && role === 'Admin' && <FollowUpSettings />}
          {settingsTab === 'System health' && role === 'Admin' && <SystemHealth />}
          {settingsTab === 'Portal listings' && role === 'Admin' && <PortalListingsSettings />}
          {settingsTab === 'Lead capture' && role === 'Admin' && (
            <LeadCaptureSettings teams={teams} onTeamsChanged={onTeamsChanged} />
          )}
          {settingsTab === 'Security' && (
            <div className="security-settings">
              <form
                onSubmit={async (event) => {
                  event.preventDefault()
                  try {
                    await sendPasswordReset(userEmail)
                    setPasswordNotice(`Reset link sent to ${userEmail}.`)
                  } catch (error) {
                    setPasswordNotice(error instanceof Error ? error.message : 'The reset email could not be sent.')
                  }
                }}
              >
                <h3>Change password</h3>
                <p className="text-xs text-[var(--muted)]">
                  We’ll email a secure link to {userEmail} so you can choose a new password. If you sign in
                  with Google, manage your password in your Google account instead.
                </p>
                {passwordNotice && <p className="text-xs font-medium">{passwordNotice}</p>}
                <button className="primary-btn">Email me a reset link</button>
              </form>
              <SignedInDevices demo={demo} highlight={open?.tab === 'Security' ? (open.sessionId ?? null) : null} />
              {role === 'Admin' && <TwoStepSettings demo={demo} />}
            </div>
          )}
        </section>
      </div>
    </>
  )
}
