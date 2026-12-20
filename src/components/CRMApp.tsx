'use client'

import Image from 'next/image'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  addStaffAction,
  archiveLeadAction,
  archiveLeadsAction,
  loadLeadAction,
  olderLeadsAction,
  deleteLeadPropertyAction,
  deleteTaskAction,
  importLeadsAction,
  refreshCRMDataAction,
  saveActivityAction,
  saveLeadAction,
  saveLeadPropertyAction,
  saveTaskAction,
  seedDemoDeals,
  demoFollowUpSequence,
  resetDemoStageRules,
  setDemoMode,
  syncDemoData,
  syncOfflineQueue,
  setTaskStatusAction,
  setAgentManagerAction,
  updateStaffAction,
  updateTaskAction,
  uploadProtectedDocumentAction,
} from '@/lib/crm-actions'
import type { AppSession, CRMInitialData } from '@/lib/crm-data'
import { AuditLog } from './AuditLog'
import { Icon } from './Icon'
import {
  DueDateTimePicker,
  dueFromISO,
  dueToISO,
  type DueValue,
  formatDueLabel,
  groupForDue,
} from './DueDateTimePicker'
import ThemeSwitch from './ThemeSwitch'
import { SettingsNav } from './SettingsNav'
import { TaskTick } from './TaskTick'
import {
  sendPasswordReset,
  signInWithEmail,
  signInWithGoogle,
  signUpWithEmail,
} from '@/lib/firebase-client'
import { countryByIso, countryByName, countryForNationality, nationalityFlag } from '../data/countries'
import { CountryPicker } from './CountryPicker'
import { useCountryPair } from '@/lib/use-country-pair'
import {
  applyDesktopTheme,
  type DesktopTheme,
  readDesktopTheme,
  THEME_CHANGE_EVENT,
} from '@/lib/desktop-theme'
import MobileApp from '../mobile/MobileApp'
import {
  areas,
  demoLeads,
  demoStageHistory,
  demoTargets,
  demoDeals,
  demoProperties,
  demoTasks,
  demoViewings,
  languages,
  Lead,
  Role,
  sources,
  Stage,
  stageColors,
  TaskItem,
  team,
  type TeamMember,
} from '../data/mockData'
import {
  agentLoads,
  assignableMembers,
  buildAlerts,
  dashboardStats,
  followUpsDue,
  openTasksByAssignee,
  ownerLabel,
  readAlertIds,
  deletedAlertIds,
  saveDeletedAlertIds,
  regroupTasks,
  saveReadAlertIds,
  sourceCounts,
  stageCounts,
  type Alert,
} from '@/lib/crm-insights'
import {
  defaultTaskDue,
  dubaiDayKey,
  dubaiHour,
  formatDateTime,
  formatRelative,
  longDayLabel,
  weekRangeLabel,
} from '@/lib/dubai-time'
import { formatBudget, formatMoney, toAED } from '@/lib/money'
import {
  ACTIVITY_LABELS,
  DOCUMENT_TYPE_LABELS,
  type ActivityKind,
  type DealItem,
  type LeadProperty,
  type PropertyItem,
  type TeamItem,
  type TemplateItem,
  type ViewingItem,
} from '@/lib/crm-types'
import { CALL_OUTCOMES, callNotes, type CallOutcome } from '@/lib/call-log'
import { CSV_TEMPLATE, parseLeadsCsv } from '@/lib/csv-import'
import type { StageChange } from '@/lib/stage-time'
import { monthKey, type TargetItem } from '@/lib/targets'
import {
  DEFAULT_STAGE_RULES,
  withAutomation,
  withStageNotice,
  withTimelineEntries,
  type StageRuleSettings,
} from '@/lib/stage-rules'
import { DEFAULT_TEMPLATES } from '@/lib/templates'
import { useLeadDetail } from '@/lib/use-lead-detail'
import { LeadCaptureSettings, PortalListingsSettings, TemplatesEditor, WhatsAppConnection } from './realestate/AdminSettings'
import { DuplicateNotice, useDuplicateCheck } from './realestate/DuplicateNotice'
import { StageRulesSettings } from './realestate/StageRulesSettings'
import { TargetsPanel } from './realestate/TargetsPanel'
import { LeadScoreBadge } from './realestate/LeadScoreBadge'
import { ArchivedLeads } from './realestate/ArchivedLeads'
import { CalendarLink } from './realestate/CalendarLink'
import { SignedInDevices, SignOutEverywhere } from './realestate/SignedInDevices'
import { TwoStepSettings } from './realestate/TwoStepSettings'
import { DuplicateLeads } from './realestate/DuplicateLeads'
import { ContactButton } from './ContactButton'
import { OLDER_TAB, RECENT_CLOSED_DAYS } from '@/lib/lead-window'
import { byScore, leadScore, scoreMap } from '@/lib/lead-score'
import { MatchingProperties, ViewingsPanel } from './realestate/LeadPanels'
import { ConvertToDeal, DealForm, DealsView, LeadDeals, type DealsShared } from './realestate/DealsView'
import { hierarchyOf } from '@/lib/hierarchy'
import { KycPanel } from './realestate/KycPanel'
import { NotificationSettings } from './realestate/NotificationSettings'
import { PersonAvatar, ProfilePhotoEditor } from './realestate/ProfilePhoto'
import { Dialog } from './realestate/ui'
import { BellButton } from './BellButton'
import SwipeRow from './SwipeRow'
import { PropertiesView } from './realestate/PropertiesView'
import { ReportsView } from './realestate/ReportsView'
import { kycComplete } from '@/lib/compliance'
import { clearQueue, QUEUE_EVENT, readQueue, setQueueOwner } from '@/lib/offline-queue'
import { clearOfflineCopies, registerServiceWorker } from '@/lib/service-worker'
import { parseOpenTarget, type OpenTarget } from '@/lib/notifications'
import { disablePush, refreshPushSubscription } from '@/lib/push-client'
import { WhatsAppComposer } from './realestate/WhatsAppComposer'
import { EmailComposer } from './realestate/EmailComposer'
import { EmailSettings } from './realestate/EmailSettings'
import { FollowUpSettings } from './realestate/FollowUpSettings'
import { MoveOverdue } from './realestate/MoveOverdue'
import type { MentionItem } from '@/lib/crm-types'
import { FollowUpStatus } from './realestate/FollowUpStatus'
import { SystemHealth } from './realestate/SystemHealth'
import { TextSizeSetting } from './realestate/TextSizeSetting'
import { NoteInput, NoteText } from './NoteInput'
import { ListSkeleton, TimelineSkeleton } from './Skeleton'
import { useMentionable } from '@/lib/use-mentionable'
import type { FollowUpSequence } from '@/lib/follow-up-sequence'

type Page = 'dashboard' | 'leads' | 'pipeline' | 'deals' | 'properties' | 'tasks' | 'reports' | 'team' | 'settings'

/** Response from the sign-in API route. */
type SignInResult =
  | { ok: false; error: string; pending?: boolean; unverified?: boolean }
  | { ok: true; data: CRMInitialData & { session: AppSession } }
  /** An admin: the two-step code comes next. */
  | { ok: true; mfa: 'setup' | 'verify'; name: string }
/** What a login-screen handler reports back: an error, a notice, or nothing (success/cancel). */
type LoginFeedback = { error?: string; info?: string } | null

const ALL_STAGES = Object.keys(stageColors) as Stage[]
const OPEN_BOARD_STAGES = ALL_STAGES.filter((stage) => stage !== 'Lost')
const LOST_REASONS = [
  'Budget mismatch',
  'Purchased elsewhere',
  'Unable to contact',
  'Timeline changed',
  'Not interested',
  'Duplicate enquiry',
]

const sameId = (a: unknown, b: unknown) => a != null && b != null && String(a) === String(b)


/** Copies a team member's identity onto a lead as its owner. */
const withAgent = (lead: Lead, member: TeamMember): Lead => ({
  ...lead,
  agent: member.name,
  agentId: member.id,
})

const fileSize = (bytes: number) =>
  bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`

function BudgetValue({ lead, compact = false }: { lead: Lead; compact?: boolean }) {
  return (
    <span className={`budget-value ${compact ? 'compact' : ''}`}>
      <strong>{lead.budget ? formatMoney(lead.budget, lead.currency) : '—'}</strong>
      {lead.budget > 0 && lead.currency !== 'AED' && (
        <small>≈ {formatMoney(toAED(lead.budget, lead.currency))}</small>
      )}
    </span>
  )
}

/** Picks who a lead is assigned to: an agent, a manager or yourself. Every lead has someone. */
function AgentPicker({
  value,
  agents,
  onChange,
  label = 'Assigned to',
}: {
  value: string | number | null | undefined
  agents: TeamMember[]
  onChange: (agent: TeamMember) => void
  label?: string
}) {
  const options = assignableMembers(agents)
  const current = value != null ? String(value) : ''
  return (
    <div className="agent-picker">
      <Icon name="users" size={15} />
      <select
        aria-label={label}
        value={current}
        onChange={(event) => {
          const member = options.find((item) => String(item.id) === event.target.value)
          if (member) onChange(member)
        }}
        className="min-w-0 flex-1 bg-transparent outline-none"
      >
        {!current && (
          <option value="" disabled>
            Choose who owns this lead
          </option>
        )}
        {current && !options.some((member) => String(member.id) === current) && (
          <option value={current}>Current owner (inactive)</option>
        )}
        {options.map((member) => (
          <option value={String(member.id)} key={member.id}>
            {ownerLabel(member, options)}
          </option>
        ))}
      </select>
    </div>
  )
}

function Avatar({ name, size = 'md', src }: { name: string; size?: 'sm' | 'md' | 'lg'; src?: string | null }) {
  return <PersonAvatar name={name} src={src} className={`avatar avatar-${size}`} />
}

/** A staff member's picture URL, when the screens know it. */
const avatarOf = (members: TeamMember[], id: string | number | null | undefined) =>
  id == null ? null : (members.find((member) => sameId(member.id, id))?.avatarUrl ?? null)

function Badge({ stage }: { stage: Stage }) {
  return (
    <span
      className="stage-badge"
      style={{ '--stage': stageColors[stage] } as React.CSSProperties}
    >
      <i style={{ background: stageColors[stage] }} />
      {stage}
    </span>
  )
}

/**
 * The official logo. On black (login panel) it is the reversed white-and-burgundy
 * artwork; on white it is the primary black-and-burgundy one. `themed` (the
 * sidebar, white in light mode and black in dark mode) carries both and CSS shows
 * the one that suits the theme.
 */
function Brand({
  compact = false,
  light = false,
  themed = false,
}: {
  compact?: boolean
  light?: boolean
  themed?: boolean
}) {
  const logo = (src: string, className?: string) => (
    <Image src={src} alt="Svish Realty" width={612} height={546} priority unoptimized className={className} />
  )
  return (
    <div className={`brand ${compact ? 'brand-compact' : ''}`}>
      {themed ? (
        <>
          {logo('/brand/svish-realty-primary.svg', 'brand-for-light')}
          {logo('/brand/svish-realty-reversed.svg', 'brand-for-dark')}
        </>
      ) : (
        logo(light ? '/brand/svish-realty-primary.svg' : '/brand/svish-realty-reversed.svg')
      )}
    </div>
  )
}

const demoLoginOptions: { role: Role; label: string; access: string }[] = [
  { role: 'Admin', label: 'Admin', access: 'Full access' },
  { role: 'Manager', label: 'Manager', access: 'All but user admin' },
  { role: 'Agent', label: 'Agent', access: 'Own leads only' },
]

function GoogleLogo() {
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
type MfaPending = { step: 'setup' | 'verify'; name: string }
type SignedInData = CRMInitialData & { session: AppSession }

/**
 * Two-step sign-in for admins: set up an authenticator app the first time (QR
 * code or a key to type, then the first code and ten recovery codes), and give
 * a code at every sign-in after that. Demo logins never see it.
 */
function TwoStepSignIn({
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

function Login({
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

function Sidebar({
  page,
  setPage,
  role,
  userId,
  userName,
  userEmail,
  avatarUrl,
  onAvatarChanged,
  taskCount,
  onLogout,
  collapsed,
  setCollapsed,
  mobileOpen,
  setMobileOpen,
}: {
  page: Page
  setPage: (p: Page) => void
  role: Role
  userId: string | number
  userName: string
  userEmail: string
  avatarUrl: string | null
  onAvatarChanged: (memberId: string | number, avatarUrl: string | null) => void
  taskCount: number
  onLogout: () => void
  collapsed: boolean
  setCollapsed: (v: boolean) => void
  mobileOpen: boolean
  setMobileOpen: (v: boolean) => void
}) {
  const [accountOpen, setAccountOpen] = useState(false)
  const [photoOpen, setPhotoOpen] = useState(false)
  const nav: Array<[Page, string, string]> = [
    ['dashboard', 'Dashboard', 'grid'],
    ['leads', 'Leads', 'users'],
    ['pipeline', 'Pipeline', 'pipeline'],
    ['deals', 'Deals', 'deal'],
    ['properties', 'Properties', 'building'],
    ['tasks', 'Tasks', 'check'],
    ['reports', 'Reports', 'chart'],
    ...(role !== 'Agent' ? [['team', 'Team', 'briefcase'] as [Page, string, string]] : []),
    ['settings', 'Settings', 'settings'],
  ]
  return (
    <>
      {mobileOpen && (
        <button className="scrim" onClick={() => setMobileOpen(false)} aria-label="Close menu" />
      )}
      <aside
        className={`sidebar ${collapsed ? 'collapsed' : ''} ${mobileOpen ? 'mobile-open' : ''}`}
      >
        <div className="sidebar-head">
          <Brand compact={collapsed} themed />
          <button
            className="collapse-btn"
            onClick={() => setCollapsed(!collapsed)}
            aria-label={collapsed ? 'Expand menu' : 'Collapse menu'}
          >
            <Icon name="chevron" size={16} />
          </button>
        </div>
        <nav>
          <span className="nav-label">WORKSPACE</span>
          {nav.map(([id, label, icon]) => (
            <button
              key={id}
              className={page === id ? 'active' : ''}
              onClick={() => {
                setPage(id)
                setMobileOpen(false)
              }}
            >
              <Icon name={icon} />
              <span>{label}</span>
              {id === 'tasks' && taskCount > 0 && <em>{taskCount}</em>}
            </button>
          ))}
        </nav>
        <div className="sidebar-user">
          <Avatar name={userName} src={avatarUrl} />
          <div>
            <strong>{userName}</strong>
            <span>{role}</span>
          </div>
          <button
            className="sidebar-account-trigger"
            onClick={() => setAccountOpen(!accountOpen)}
            aria-label="Account options"
            aria-expanded={accountOpen}
          >
            <Icon name="more" />
          </button>
          {accountOpen && (
            <div className="sidebar-account-menu">
              <div>
                <Avatar name={userName} src={avatarUrl} />
                <span>
                  <strong>{userName}</strong>
                  <small>{userEmail}</small>
                </span>
              </div>
              <button
                className="account-photo"
                onClick={() => {
                  setAccountOpen(false)
                  setPhotoOpen(true)
                }}
              >
                <Icon name="camera" /> Profile picture
              </button>
              <button onClick={onLogout}>
                <Icon name="logout" /> Log out
              </button>
            </div>
          )}
        </div>
      </aside>
      {photoOpen && (
        <Dialog title="Your profile picture" onClose={() => setPhotoOpen(false)}>
          <ProfilePhotoEditor
            memberId={userId}
            name={userName}
            avatarUrl={avatarUrl}
            onChange={(url) => onAvatarChanged(userId, url)}
          />
        </Dialog>
      )}
    </>
  )
}

function Topbar({
  role,
  userName,
  avatarUrl,
  setMobileOpen,
  alerts,
  readIds,
  onRead,
  onDelete,
  onOpenAlert,
}: {
  role: Role
  userName: string
  avatarUrl: string | null
  setMobileOpen: (v: boolean) => void
  alerts: Alert[]
  readIds: Set<string>
  onRead: (ids: string[]) => void
  onDelete: (id: string) => void
  onOpenAlert: (alert: Alert) => void
}) {
  const [open, setOpen] = useState(false)
  const unread = alerts.filter((item) => !readIds.has(item.id))
  // Escape closes the notifications panel and returns to the bell (unless a swipe row used it).
  useEffect(() => {
    if (!open) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return
      setOpen(false)
      document.querySelector<HTMLElement>('.topbar .bell-ring-btn')?.focus()
    }
    // A click or tap anywhere outside the panel (and its bell) closes it too.
    const onPointer = (event: PointerEvent) => {
      const target = event.target as Element | null
      if (!target?.isConnected) return
      if (target.closest('.desktop-notifications, .topbar .bell-ring-btn')) return
      setOpen(false)
    }
    window.addEventListener('keydown', onKey)
    document.addEventListener('pointerdown', onPointer)
    return () => {
      window.removeEventListener('keydown', onKey)
      document.removeEventListener('pointerdown', onPointer)
    }
  }, [open])
  return (
    <header className="topbar">
      <button className="mobile-menu" onClick={() => setMobileOpen(true)} aria-label="Open menu">
        <Icon name="menu" />
      </button>
      <div className="topbar-actions">
        <ThemeSwitch />
        <BellButton
          className="notification"
          onClick={() => setOpen(!open)}
          aria-expanded={open}
          aria-label={`Notifications${unread.length ? `, ${unread.length} unread` : ''}`}
        >
          {unread.length > 0 && <i />}
        </BellButton>
        {open && (
          <section className="desktop-notifications">
            <header>
              <div>
                <h2>Notifications</h2>
                <span>{unread.length} unread</span>
              </div>
              {unread.length > 0 && (
                <button onClick={() => onRead(unread.map((item) => item.id))}>Mark all read</button>
              )}
            </header>
            {alerts.length === 0 && (
              <p className="px-4 py-6 text-center text-xs text-[var(--muted)]">
                You’re all caught up. Reminders for follow-ups and tasks appear here.
              </p>
            )}
            {alerts.length > 0 && (
              <p className="px-4 pt-2 text-[length:calc(11px*var(--text-scale))] text-[var(--muted)]">Swipe a notification left to delete it.</p>
            )}
            <div className="notification-list max-h-[60vh] overflow-y-auto">
              {alerts.slice(0, 30).map((item) => (
                <SwipeRow
                  key={item.id}
                  label={`Notification: ${item.title}`}
                  actions={[{ id: 'delete', label: 'Delete' }]}
                  radius={0}
                  onCommit={() => onDelete(item.id)}
                >
                  <button
                    className={`notification-row ${readIds.has(item.id) ? '' : 'unread'}`}
                    onClick={() => {
                      onRead([item.id])
                      if (item.leadId != null) {
                        setOpen(false)
                        onOpenAlert(item)
                      }
                    }}
                  >
                    <span>
                      <Icon name={item.kind.includes('task') ? 'check' : 'phone'} />
                    </span>
                    <div>
                      <strong>{item.title}</strong>
                      <p>{item.detail}</p>
                      <small>{item.when}</small>
                    </div>
                  </button>
                </SwipeRow>
              ))}
            </div>
          </section>
        )}
        <div className="top-avatar">
          <Avatar name={userName} src={avatarUrl} />
          <span>{role}</span>
        </div>
      </div>
    </header>
  )
}

function PageHeader({
  title,
  description,
  children,
}: {
  title: string
  description: string
  children?: React.ReactNode
}) {
  return (
    <div className="page-header">
      <div>
        <h1>{title}</h1>
        <p>{description}</p>
      </div>
      <div className="page-actions">{children}</div>
    </div>
  )
}

/** Friendly empty state used inside panels and lists. */
function EmptyState({ title, text, action }: { title: string; text?: string; action?: React.ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-1.5 px-4 py-8 text-center">
      <strong className="text-[length:calc(13px*var(--text-scale))]">{title}</strong>
      {text && <p className="max-w-xs text-xs text-[var(--muted)]">{text}</p>}
      {action}
    </div>
  )
}

function useGreeting() {
  const [greeting, setGreeting] = useState('Hello')
  useEffect(() => {
    const update = () => {
      const hour = dubaiHour()
      setGreeting(hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening')
    }
    update()
    const timer = window.setInterval(update, 60_000)
    return () => window.clearInterval(timer)
  }, [])
  return greeting
}

function Dashboard({
  role,
  userName,
  leads,
  viewings,
  agents,
  onOpenLead,
  onNavigate,
  onAddLead,
  targetsPanel,
}: {
  role: Role
  userName: string
  leads: Lead[]
  viewings: ViewingItem[]
  agents: TeamMember[]
  onOpenLead: (lead: Lead) => void
  onNavigate: (page: Page, leadsTab?: string) => void
  onAddLead: () => void
  /** Targets and leaderboard for this month. */
  targetsPanel?: React.ReactNode
}) {
  const greeting = useGreeting()
  const stats = dashboardStats(leads, new Date(), viewings)
  const followups = followUpsDue(leads).slice(0, 6)
  const bySource = sourceCounts(leads, sources)
  const maxSource = Math.max(1, ...bySource.bySource.map((item) => item.count))
  const loads = agentLoads(leads, agents)
  const maxLoad = Math.max(1, ...loads.map((agent) => agent.count))
  const stages = stageCounts(leads, OPEN_BOARD_STAGES)
  const statCards: Array<[string, string, string, string, string]> = [
    [
      'New leads this week',
      String(stats.newThisWeek),
      stats.newWeekChange === null
        ? 'Since Monday'
        : `${stats.newWeekChange >= 0 ? '+' : ''}${stats.newWeekChange}% vs last week`,
      'users',
      'navy',
    ],
    [
      'Follow-ups due today',
      String(stats.dueToday),
      stats.overdue ? `${stats.overdue} overdue` : 'None overdue',
      'phone',
      stats.overdue ? 'red' : 'navy',
    ],
    [
      'Viewings this week',
      String(stats.viewingsThisWeek),
      stats.viewingsToday ? `${stats.viewingsToday} today` : `${stats.viewingStage} leads in viewing stage`,
      'calendar',
      'gold',
    ],
    [
      'In negotiation',
      String(stats.negotiating),
      stats.negotiatingValueAED ? `≈ ${formatMoney(stats.negotiatingValueAED)}` : 'No open offers',
      'briefcase',
      'green',
    ],
  ]
  return (
    <>
      <PageHeader
        title={`${greeting}, ${userName.split(' ')[0]}`}
        description="Here’s what needs your attention today."
      >
        <span className="date-btn" aria-label="This week">
          <Icon name="calendar" /> {weekRangeLabel()}
        </span>
      </PageHeader>
      {leads.length === 0 && (
        <section className="panel mb-4">
          <EmptyState
            title="Welcome to your CRM"
            text="Add your first lead, or import a spreadsheet from the Leads page."
            action={
              <button className="primary-btn mt-2" onClick={onAddLead}>
                <Icon name="plus" /> Add lead
              </button>
            }
          />
        </section>
      )}
      <div className="stat-grid">
        {statCards.map(([label, value, note, icon, color]) => (
          <div className="stat-card" key={label}>
            <div className={`stat-icon ${color}`}>
              <Icon name={icon} />
            </div>
            <span>{label}</span>
            <strong>{value}</strong>
            <small className={color === 'red' ? 'danger' : ''}>{note}</small>
          </div>
        ))}
      </div>
      {targetsPanel && <div className="mb-4">{targetsPanel}</div>}
      <div className="dashboard-grid">
        <section className="panel followups-panel">
          <div className="panel-head">
            <div>
              <h2>Follow-ups due today</h2>
              <p>Including anything overdue.</p>
            </div>
            <button className="text-btn" onClick={() => onNavigate('leads', 'Follow-up due')}>
              View all <Icon name="arrow" size={15} />
            </button>
          </div>
          <div className="followup-list">
            {followups.length === 0 && (
              <EmptyState title="Nothing due today" text="Follow-ups you schedule on leads show up here." />
            )}
            {followups.map((lead) => (
              <div className="followup-row" key={lead.id}>
                <button className="contents text-left" onClick={() => onOpenLead(lead)}>
                  <Avatar name={lead.name} />
                  <div className="followup-person">
                    <strong>{lead.name}</strong>
                    <span>{lead.phone}</span>
                  </div>
                  <Badge stage={lead.stage} />
                  <div className="followup-time">
                    <span>{formatDateTime(lead.nextFollowUpISO)}</span>
                    {lead.overdue && <em>OVERDUE</em>}
                  </div>
                </button>
                <div className="quick-actions">
                  <a href={`tel:${lead.phone.replace(/\s/g, '')}`} aria-label={`Call ${lead.name}`}>
                    <Icon name="phone" size={16} />
                  </a>
                  <a
                    className="whatsapp"
                    href={whatsappLink(lead)}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={`WhatsApp ${lead.name}`}
                  >
                    <Icon name="message" size={16} />
                  </a>
                </div>
              </div>
            ))}
          </div>
        </section>
        <section className="panel source-panel">
          <div className="panel-head">
            <div>
              <h2>Leads by source</h2>
              <p>Added in the last 30 days</p>
            </div>
          </div>
          <div className="source-chart">
            {bySource.bySource.map((item, i) => (
              <div className="source-bar" key={item.source}>
                <div>
                  <span>{item.source}</span>
                  <strong>{item.count}</strong>
                </div>
                <div className="bar-track">
                  <i
                    style={{
                      width: `${(item.count / maxSource) * 100}%`,
                      background: 'var(--ui-chart)',
                    }}
                  />
                </div>
              </div>
            ))}
          </div>
          <div className="chart-total">
            <strong>{bySource.total}</strong>
            <span>New leads in 30 days</span>
          </div>
        </section>
        <section className="panel pipeline-snapshot">
          <div className="panel-head">
            <div>
              <h2>Pipeline snapshot</h2>
              <p>Every open lead by stage.</p>
            </div>
            <button className="text-btn" onClick={() => onNavigate('pipeline')}>
              Open pipeline <Icon name="arrow" size={15} />
            </button>
          </div>
          <div className="pipeline-bar">
            {stages.map((s) => (
              <i key={s.stage} style={{ flex: s.count || 0.15, background: stageColors[s.stage] }} />
            ))}
          </div>
          <div className="pipeline-legend">
            {stages.map((s) => (
              <div key={s.stage}>
                <i style={{ background: stageColors[s.stage] }} />
                <span>{s.stage}</span>
                <strong>{s.count}</strong>
              </div>
            ))}
          </div>
        </section>
        {role !== 'Agent' && (
          <section className="panel agent-table">
            <div className="panel-head">
              <div>
                <h2>Leads by agent</h2>
                <p>Open leads per person</p>
              </div>
              <button className="text-btn" onClick={() => onNavigate('team')}>
                View team
              </button>
            </div>
            {loads.length === 0 && <EmptyState title="No active agents yet" text="Add agents on the Team page." />}
            {loads.map((agent) => (
              <div className="agent-row" key={agent.id}>
                <Avatar name={agent.name} src={avatarOf(agents, agent.id)} />
                <div>
                  <strong>{agent.name}</strong>
                  <span>{agent.languages.slice(0, 2).join(' · ') || agent.email}</span>
                </div>
                <div className="agent-meter">
                  <i style={{ width: `${(agent.count / maxLoad) * 100}%` }} />
                </div>
                <b>{agent.count}</b>
              </div>
            ))}
          </section>
        )}
      </div>
    </>
  )
}

/** wa.me link using the lead's WhatsApp number (or phone). */
const whatsappLink = (lead: Lead) => `https://wa.me/${(lead.whatsapp || lead.phone).replace(/\D/g, '')}`

const PAGE_SIZE = 25
const LEAD_TABS = ['All', 'My leads', 'Follow-up due', 'Overdue follow-up'] as const

function LeadsPage({
  leads,
  viewings,
  role,
  currentUserId,
  agents,
  initialTab = 'All',
  onOpen,
  onAdd,
  onBulk,
  onImported,
  onRestored,
  onBulkArchive,
  olderClosed,
}: {
  leads: Lead[]
  viewings: ViewingItem[]
  role: Role
  currentUserId: string | number
  agents: TeamMember[]
  initialTab?: string
  onOpen: (l: Lead) => void
  onAdd: () => void
  onBulk: (ids: Array<string | number>, change: { agent?: TeamMember; stage?: Stage }) => Promise<void>
  onImported: (message: string) => void
  onRestored: (lead: Lead) => void
  onBulkArchive: (ids: Array<string | number>) => Promise<void>
  /** Won/lost leads older than the window, fetched from the server a page at a time. */
  olderClosed: number
}) {
  const [tab, setTab] = useState<string>(initialTab)
  const [archivedOpen, setArchivedOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [stage, setStage] = useState('All stages')
  const [source, setSource] = useState('All sources')
  const [page, setPage] = useState(1)
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())
  const [bulkAgent, setBulkAgent] = useState('')
  const [bulkStage, setBulkStage] = useState<Stage>('Contacted')
  const [busy, setBusy] = useState(false)
  const [importOpen, setImportOpen] = useState(false)
  const [sort, setSort] = useState<'hot' | 'newest'>('hot')
  const scores = useMemo(() => scoreMap(leads, viewings), [leads, viewings])
  useEffect(() => setTab(initialTab), [initialTab])
  // Back to the first page whenever the filters change.
  useEffect(() => setPage(1), [tab, query, stage, source])

  const tabs = olderClosed > 0 ? [...LEAD_TABS, OLDER_TAB] : LEAD_TABS
  const older = tab === OLDER_TAB
  const [olderResult, setOlderResult] = useState<{ leads: Lead[]; total: number; error?: string } | null>(null)
  // Older closed leads come from the server, one page at a time (search waits for typing to pause).
  useEffect(() => {
    if (!older) return
    let live = true
    const timer = setTimeout(
      () =>
        void olderLeadsAction({ query, stage, source, page, pageSize: PAGE_SIZE }).then((result) => {
          if (live) setOlderResult(result.ok ? result.data : { leads: [], total: 0, error: result.error })
        }),
      query ? 300 : 0,
    )
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [older, query, stage, source, page])
  const assignable = assignableMembers(agents)
  const matchesTab = (lead: Lead, name: string) =>
    name === 'All' ||
    (name === 'My leads' && sameId(lead.agentId, currentUserId)) ||
    (name === 'Follow-up due' && followUpsDue([lead]).length > 0) ||
    (name === 'Overdue follow-up' && lead.overdue)
  const text = query.trim().toLowerCase()
  const digits = query.replace(/\D/g, '')
  const matching = leads.filter(
    (lead) =>
      matchesTab(lead, tab) &&
      (!text ||
        lead.name.toLowerCase().includes(text) ||
        lead.email.toLowerCase().includes(text) ||
        (digits.length >= 3 && lead.phone.replace(/\D/g, '').includes(digits))) &&
      (stage === 'All stages' || lead.stage === stage) &&
      (source === 'All sources' || lead.source === source),
  )
  // Hottest first puts the best prospects on top; Won and Lost (no score) go last.
  const shown = sort === 'hot' ? byScore(matching, scores) : matching
  const totalShown = older ? (olderResult?.total ?? 0) : shown.length
  const pages = Math.max(1, Math.ceil(totalShown / PAGE_SIZE))
  const current = Math.min(page, pages)
  const pageLeads = older ? (olderResult?.leads ?? []) : shown.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE)
  const pageIds = pageLeads.map((lead) => String(lead.id))
  const allOnPageSelected = pageIds.length > 0 && pageIds.every((id) => selectedIds.has(id))
  const toggle = (id: string) =>
    setSelectedIds((current) => {
      const next = new Set(current)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  const runBulk = async (change: { agent?: TeamMember; stage?: Stage }) => {
    setBusy(true)
    await onBulk([...selectedIds], change)
    setBusy(false)
    setSelectedIds(new Set())
  }
  const canBulk = role !== 'Agent' && !older

  return (
    <>
      <PageHeader
        title="Leads"
        description={`${leads.length} leads · ${leads.filter((l) => l.overdue).length} need attention`}
      >
        {role !== 'Agent' && (
          <button className="outline-btn" onClick={() => setArchivedOpen(true)}>
            <Icon name="archive" /> Archived
          </button>
        )}
        <button className="outline-btn" onClick={() => setImportOpen(true)}>
          <Icon name="upload" /> Import CSV
        </button>
        <button className="primary-btn" onClick={onAdd}>
          <Icon name="plus" /> Add lead
        </button>
      </PageHeader>
      <section className="panel leads-panel">
        <div className="saved-tabs">
          {tabs.map((t) => (
            <button key={t} className={tab === t ? 'active' : ''} onClick={() => setTab(t)}>
              {t}
              <span>{t === OLDER_TAB ? olderClosed : leads.filter((lead) => matchesTab(lead, t)).length}</span>
            </button>
          ))}
        </div>
        <div className="filterbar">
          <div className="search-box">
            <Icon name="search" />
            <input
              placeholder="Search by name, email or phone..."
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              aria-label="Search leads"
            />
          </div>
          <select value={stage} onChange={(e) => setStage(e.target.value)} aria-label="Filter by stage">
            <option>All stages</option>
            {ALL_STAGES.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
          {!older && (
            <select value={sort} onChange={(e) => setSort(e.target.value as 'hot' | 'newest')} aria-label="Sort leads">
              <option value="hot">Hottest first</option>
              <option value="newest">Newest first</option>
            </select>
          )}
          <select value={source} onChange={(e) => setSource(e.target.value)} aria-label="Filter by source">
            <option>All sources</option>
            {sources.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </div>
        {canBulk && selectedIds.size > 0 && (
          <div className="bulkbar">
            <span>
              {selectedIds.size} selected ·{' '}
              <button className="link-btn" onClick={() => setSelectedIds(new Set())}>
                Clear
              </button>
            </span>
            <select
              value={bulkAgent}
              onChange={(event) => setBulkAgent(event.target.value)}
              aria-label="Assign selected leads to"
            >
              <option value="" disabled>
                Assign to…
              </option>
              {assignable.map((member) => (
                <option value={String(member.id)} key={member.id}>
                  {ownerLabel(member, assignable)}
                </option>
              ))}
            </select>
            <button
              disabled={busy || !assignable.some((member) => String(member.id) === bulkAgent)}
              onClick={() => {
                const agent = assignable.find((member) => String(member.id) === bulkAgent)
                if (agent) void runBulk({ agent })
              }}
            >
              Assign
            </button>
            <select
              value={bulkStage}
              onChange={(event) => setBulkStage(event.target.value as Stage)}
              aria-label="Stage for selected leads"
            >
              {ALL_STAGES.filter((item) => item !== 'Lost' && item !== 'Won').map((item) => (
                <option key={item}>{item}</option>
              ))}
            </select>
            <button disabled={busy} onClick={() => void runBulk({ stage: bulkStage })}>
              Change stage
            </button>
            <button
              className="bulk-archive"
              disabled={busy}
              onClick={async () => {
                const n = selectedIds.size
                if (!window.confirm(`Archive ${n} lead${n === 1 ? '' : 's'}? They will be hidden from all lists. You can restore them from Archived.`)) return
                setBusy(true)
                await onBulkArchive([...selectedIds])
                setBusy(false)
                setSelectedIds(new Set())
              }}
            >
              <Icon name="archive" size={14} /> Archive
            </button>
          </div>
        )}
        {older && (
          <p className="older-leads-note">
            Won and lost leads last changed more than {RECENT_CLOSED_DAYS} days ago. They stay on the server and load a page at
            a time, most recently closed first.
            {olderResult?.error ? <strong> {olderResult.error}</strong> : null}
          </p>
        )}
        {older && !olderResult ? (
          <ListSkeleton rows={3} label="Loading older leads" />
        ) : totalShown === 0 ? (
          <EmptyState
            title={leads.length === 0 && !older ? 'No leads yet' : 'No leads match these filters'}
            text={
              leads.length === 0
                ? 'Add a lead or import a spreadsheet to get started.'
                : 'Try another tab, stage or search.'
            }
          />
        ) : (
          <>
            <div className="table-wrap">
              <table className="leads-table">
                <thead>
                  <tr>
                    {canBulk && (
                      <th>
                        <input
                          type="checkbox"
                          aria-label="Select all leads on this page"
                          checked={allOnPageSelected}
                          onChange={() =>
                            setSelectedIds((current) => {
                              const next = new Set(current)
                              for (const id of pageIds) {
                                if (allOnPageSelected) next.delete(id)
                                else next.add(id)
                              }
                              return next
                            })
                          }
                        />
                      </th>
                    )}
                    <th>NAME</th>
                    <th>SCORE</th>
                    <th>PHONE</th>
                    <th>SOURCE</th>
                    <th>STAGE</th>
                    <th>BUDGET</th>
                    <th>PURPOSE</th>
                    <th>ASSIGNED AGENT</th>
                    <th>NEXT FOLLOW-UP</th>
                    <th>LAST CONTACTED</th>
                  </tr>
                </thead>
                <tbody>
                  {pageLeads.map((lead) => (
                    <tr key={lead.id} onClick={() => onOpen(lead)}>
                      {canBulk && (
                        <td onClick={(e) => e.stopPropagation()}>
                          <input
                            type="checkbox"
                            aria-label={`Select ${lead.name}`}
                            checked={selectedIds.has(String(lead.id))}
                            onChange={() => toggle(String(lead.id))}
                          />
                        </td>
                      )}
                      <td>
                        <div className="name-cell">
                          <span className="flag">{lead.flag}</span>
                          <div>
                            <strong>{lead.name}</strong>
                            <small>{lead.nationality}</small>
                          </div>
                        </div>
                      </td>
                      <td>
                        <LeadScoreBadge score={scores.get(String(lead.id))} />
                      </td>
                      <td>{lead.phone}</td>
                      <td>
                        <span className="source-tag">{lead.source}</span>
                      </td>
                      <td>
                        <Badge stage={lead.stage} />
                      </td>
                      <td>
                        <BudgetValue lead={lead} compact />
                      </td>
                      <td>
                        <span className="purpose-tag">{lead.purpose}</span>
                      </td>
                      <td>
                        <div className="agent-cell">
                          {lead.agentId && <Avatar name={lead.agent} size="sm" src={avatarOf(agents, lead.agentId)} />}
                          <span>{lead.agent}</span>
                        </div>
                      </td>
                      <td>
                        <span className={lead.overdue ? 'due overdue' : 'due'}>
                          {lead.overdue && <i />}
                          {formatDateTime(lead.nextFollowUpISO)}
                        </span>
                      </td>
                      <td className="muted">{formatRelative(lead.lastContactedISO)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="mobile-lead-list">
              {pageLeads.map((lead) => (
                <button className="mobile-lead-card" key={lead.id} onClick={() => onOpen(lead)}>
                  <div className="mobile-card-head">
                    <div className="name-cell">
                      <span className="flag">{lead.flag}</span>
                      <div>
                        <strong>{lead.name}</strong>
                        <small>{lead.phone}</small>
                      </div>
                    </div>
                    <Badge stage={lead.stage} />
                  </div>
                  <div className="mobile-card-data">
                    <span>
                      Budget
                      <BudgetValue lead={lead} compact />
                    </span>
                    <span>
                      Agent<strong>{lead.agent}</strong>
                    </span>
                  </div>
                  <div className={lead.overdue ? 'mobile-due overdue' : 'mobile-due'}>
                    <Icon name="calendar" size={14} /> {formatDateTime(lead.nextFollowUpISO)}
                  </div>
                </button>
              ))}
            </div>
            <div className="pagination">
              <span>
                Showing {(current - 1) * PAGE_SIZE + 1}–{Math.min(current * PAGE_SIZE, totalShown)} of{' '}
                {totalShown} leads
              </span>
              <div>
                <button disabled={current === 1} onClick={() => setPage(current - 1)}>
                  Previous
                </button>
                <button className="active" aria-current="page">
                  {current} / {pages}
                </button>
                <button disabled={current === pages} onClick={() => setPage(current + 1)}>
                  Next
                </button>
              </div>
            </div>
          </>
        )}
      </section>
      {archivedOpen && (
        <Dialog title="Archived leads" wide onClose={() => setArchivedOpen(false)}>
          <ArchivedLeads onRestored={onRestored} />
        </Dialog>
      )}
      {importOpen && (
        <ImportLeadsDialog
          managers={role === 'Admin' ? hierarchyOf(agents).teams.map((team) => team.manager).filter((m) => m.active) : null}
          onClose={() => setImportOpen(false)}
          onImported={(message, close) => {
            if (close) setImportOpen(false)
            onImported(message)
          }}
        />
      )}
    </>
  )
}

/** Upload a CSV, preview what will happen, then import. */
function ImportLeadsDialog({
  managers,
  onClose,
  onImported,
}: {
  /** Admins choose which manager's team gets the leads; null for everyone else. */
  managers: TeamMember[] | null
  onClose: () => void
  /** Reports the result; `close` is false when there are skipped rows to review. */
  onImported: (message: string, close: boolean) => void
}) {
  const [rows, setRows] = useState<ReturnType<typeof parseLeadsCsv>['rows']>([])
  const [fileName, setFileName] = useState('')
  const [error, setError] = useState('')
  const [report, setReport] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const [managerId, setManagerId] = useState(managers?.length === 1 ? String(managers[0].id) : '')
  const readFile = async (file?: File) => {
    setError('')
    setReport([])
    setRows([])
    if (!file) return
    if (file.size > 2 * 1024 * 1024) return setError('The file is larger than 2 MB. Split it into smaller files.')
    const parsed = parseLeadsCsv(await file.text())
    setFileName(file.name)
    if (parsed.missingColumns.length) {
      return setError(
        `The file needs these columns: ${parsed.missingColumns.join(', ')}. Download the template to see the format.`,
      )
    }
    if (parsed.rows.length === 0) return setError('The file has no lead rows.')
    setRows(parsed.rows)
  }
  const templateHref = `data:text/csv;charset=utf-8,${encodeURIComponent(CSV_TEMPLATE)}`
  return (
    <>
      <button className="modal-scrim" onClick={onClose} aria-label="Close import" />
      <section className="desktop-modal" role="dialog" aria-modal="true" aria-label="Import leads">
        <div className="desktop-modal-head">
          <div>
            <span>IMPORT</span>
            <h2>Import leads from a spreadsheet</h2>
          </div>
          <button onClick={onClose} aria-label="Close">
            <Icon name="x" />
          </button>
        </div>
        <div className="desktop-modal-body">
          <p className="text-xs text-[var(--muted)]">
            Save your sheet as CSV. Required columns: <b>Name</b> and <b>Phone</b>. Optional: Email,
            Source, Budget, Currency, Nationality, Area. Leads whose phone already exists are skipped.{' '}
            <a className="link-btn" href={templateHref} download="svish-leads-template.csv">
              Download template
            </a>
          </p>
          <input
            type="file"
            accept=".csv,text/csv"
            aria-label="Choose CSV file"
            onChange={(event) => void readFile(event.target.files?.[0])}
          />
          {managers && (
            <label className="flex flex-col gap-1 text-xs">
              Team that gets these leads
              <select value={managerId} onChange={(event) => setManagerId(event.target.value)} aria-label="Manager’s team">
                <option value="">Choose a manager…</option>
                {managers.map((manager) => (
                  <option key={manager.id} value={String(manager.id)}>
                    {manager.name}’s team
                  </option>
                ))}
              </select>
            </label>
          )}
          {rows.length > 0 && (
            <p className="text-xs">
              <b>{rows.length}</b> rows found in {fileName}.
            </p>
          )}
          {error && <p className="login-error">{error}</p>}
          {report.length > 0 && (
            <ul className="max-h-40 list-disc overflow-y-auto pl-5 text-xs text-[var(--muted)]">
              {report.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          )}
        </div>
        <div className="desktop-modal-footer">
          <button className="outline-btn" onClick={onClose}>
            {report.length ? 'Close' : 'Cancel'}
          </button>
          <button
            className="primary-btn"
            disabled={rows.length === 0 || busy}
            onClick={async () => {
              if (managers && !managerId) return setError('Choose the manager whose team gets these leads.')
              setBusy(true)
              const result = await importLeadsAction(rows, managers ? managerId : null)
              setBusy(false)
              if (!result.ok) return setError(result.error)
              const { created, duplicates, errors } = result.data
              const summary = `${created} lead${created === 1 ? '' : 's'} imported${
                duplicates.length ? ` · ${duplicates.length} duplicates skipped` : ''
              }${errors.length ? ` · ${errors.length} rows with errors` : ''}`
              if (duplicates.length || errors.length) {
                setRows([])
                setReport([
                  summary,
                  ...duplicates.map((item) => `Already exists: ${item}`),
                  ...errors.map((item) => `Row ${item.row}: ${item.message}`),
                ])
                if (created > 0) onImported(summary, false)
                return
              }
              onImported(summary, true)
            }}
          >
            {busy ? 'Importing…' : `Import ${rows.length || ''} leads`}
          </button>
        </div>
      </section>
    </>
  )
}

const BEDROOM_OPTIONS = ['Studio', '1 BR', '2 BR', '3 BR', '4 BR', '5+ BR', 'Villa / townhouse', 'Office / retail']

function LeadDrawer({
  lead,
  role,
  currentUser,
  agents,
  onClose,
  onSave,
  onOpenLead,
}: {
  lead?: Lead
  role: Role
  currentUser: { id: string | number; name: string }
  agents: TeamMember[]
  onClose: () => void
  /** Resolves to an error message, or null when saved. */
  onSave: (lead: Lead) => Promise<string | null>
  /** Opens an existing lead (from the duplicate warning). */
  onOpenLead: (leadId: string) => void
}) {
  const [name, setName] = useState(lead?.name ?? '')
  const {
    phoneIso,
    legacyCode,
    countryCode,
    localNumber,
    residence,
    choosePhoneCountry,
    chooseResidence,
  } = useCountryPair({ phone: lead?.phone, residence: lead?.residence })
  const [phone, setPhone] = useState(localNumber)
  const [whatsappSame, setWhatsappSame] = useState(!lead?.whatsapp)
  const [whatsapp, setWhatsapp] = useState(lead?.whatsapp ?? '')
  const [email, setEmail] = useState(lead?.email ?? '')
  const [nationalityIso, setNationalityIso] = useState(
    countryForNationality(lead?.nationality)?.iso ?? '',
  )
  const [language, setLanguage] = useState(lead?.language ?? 'English')
  const [purpose, setPurpose] = useState<Lead['purpose']>(lead?.purpose ?? 'Investment')
  const [financing, setFinancing] = useState(lead?.financing ?? 'Unknown')
  const [goldenVisa, setGoldenVisa] = useState(lead?.goldenVisa ?? false)
  const [budgetMin, setBudgetMin] = useState(lead?.budgetMin ? String(lead.budgetMin) : '')
  const [budget, setBudget] = useState(lead?.budget ? String(lead.budget) : '')
  const [currency, setCurrency] = useState<Lead['currency']>(lead?.currency ?? 'AED')
  const [bedrooms, setBedrooms] = useState(lead?.bedrooms && lead.bedrooms !== 'Not specified' ? lead.bedrooms : '1 BR')
  const [selectedAreas, setSelectedAreas] = useState<string[]>(
    lead && lead.area !== 'Not specified' ? lead.area.split(',').map((a) => a.trim()).filter(Boolean) : [],
  )
  const [source, setSource] = useState(lead?.source ?? 'Bayut')
  const [sourceDetail, setSourceDetail] = useState(lead?.sourceDetail ?? '')
  const [agentId, setAgentId] = useState<string | number | null>(
    // Admins own no leads, so they always choose; managers and agents keep it by default.
    role === 'Agent' ? currentUser.id : (lead?.agentId ?? (role === 'Admin' ? null : currentUser.id)),
  )
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const duplicates = useDuplicateCheck(`${countryCode} ${phone}`, email, lead?.id)
  // Adding a likely duplicate needs a second, deliberate click.
  const [duplicateConfirmed, setDuplicateConfirmed] = useState(false)
  const languageOptions = languages.includes(language) ? languages : [language, ...languages]
  const areaOptions = [...new Set([...areas, ...selectedAreas])]

  const save = async () => {
    const min = budgetMin ? Number(budgetMin) : null
    const max = budget ? Number(budget) : 0
    if (!name.trim()) return setError('Enter the client’s name.')
    if (phone.replace(/\D/g, '').length < 5) return setError('Enter a valid phone number.')
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return setError('Enter a valid email address.')
    if (!whatsappSame && whatsapp.replace(/\D/g, '').length < 5) {
      return setError('Enter the WhatsApp number, or tick “Same as phone number”.')
    }
    if ((min !== null && !(min >= 0)) || !(max >= 0)) return setError('Budgets must be positive numbers.')
    if (min && max && min > max) return setError('The minimum budget is higher than the maximum.')
    if (!lead && duplicates.length > 0 && !duplicateConfirmed) {
      setDuplicateConfirmed(true)
      return setError('This looks like an existing lead (see above). Press “Add lead” again to add it anyway.')
    }
    const nationality = countryByIso(nationalityIso)?.name ?? lead?.nationality ?? ''
    const agent = agents.find((member) => sameId(member.id, agentId)) ?? null
    if (role === 'Admin' && !agentId) return setError('Choose a manager or agent to own this lead.')
    const base: Lead =
      lead ??
      ({
        id: `new-${crypto.randomUUID()}`,
        stage: 'New',
        nextFollowUp: 'Not scheduled',
        nextFollowUpISO: null,
        lastContacted: 'No activity yet',
        overdue: false,
      } as Lead)
    setSaving(true)
    setError('')
    const result = await onSave({
      ...base,
      name: name.trim(),
      phone: `${countryCode} ${phone.trim()}`.trim(),
      whatsapp: whatsappSame ? '' : whatsapp.trim(),
      email: email.trim(),
      nationality,
      flag: nationalityFlag(nationality),
      residence,
      language,
      purpose,
      financing,
      goldenVisa,
      budget: max,
      budgetMin: min,
      currency,
      bedrooms,
      area: selectedAreas.join(', '),
      source,
      sourceDetail,
      // Nobody chosen: the lead stays with whoever adds it.
      agent: agent?.name ?? currentUser.name,
      agentId: agent?.id ?? currentUser.id,
    })
    setSaving(false)
    if (result) setError(result)
  }
  return (
    <>
      <button className="drawer-scrim" onClick={onClose} aria-label="Close" />
      <aside className="drawer" role="dialog" aria-modal="true" aria-label={lead ? 'Edit lead' : 'Add lead'}>
        <div className="drawer-head">
          <div>
            <span>{lead ? 'EDIT CONTACT' : 'NEW CONTACT'}</span>
            <h2>{lead ? lead.name : 'Add a new lead'}</h2>
          </div>
          <button onClick={onClose} aria-label="Close">
            <Icon name="x" />
          </button>
        </div>
        <div className="drawer-body">
          <FormSection title="Contact" note="How can we reach them?">
            <div className="field full">
              <label htmlFor="lead-name">Full name</label>
              <input
                id="lead-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Priya Sharma"
              />
            </div>
            <div className="field full">
              <label>Phone number</label>
              <div className="phone-input">
                <CountryPicker
                  label="Country code"
                  display="dial"
                  value={phoneIso}
                  fallbackLabel={legacyCode}
                  onChange={choosePhoneCountry}
                />
                <input
                  placeholder="Phone number"
                  type="tel"
                  inputMode="tel"
                  value={phone}
                  onChange={(event) => setPhone(event.target.value)}
                />
              </div>
            </div>
            <div className="field full">
              <label htmlFor="lead-whatsapp">WhatsApp number</label>
              {!whatsappSame && (
                <input
                  id="lead-whatsapp"
                  type="tel"
                  inputMode="tel"
                  value={whatsapp}
                  onChange={(event) => setWhatsapp(event.target.value)}
                  placeholder={`${countryCode || '+971'} 50 000 0000`}
                />
              )}
              <label className="check-label">
                <input
                  type="checkbox"
                  checked={whatsappSame}
                  onChange={(event) => setWhatsappSame(event.target.checked)}
                />{' '}
                Same as phone number
              </label>
            </div>
            <div className="field full">
              <label htmlFor="lead-email">Email address</label>
              <input
                id="lead-email"
                type="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                placeholder="name@example.com"
              />
            </div>
          </FormSection>
          <FormSection title="Profile" note="Client background and preferences.">
            <div className="field">
              <label>Nationality</label>
              <CountryPicker
                label="Nationality"
                display="name"
                value={nationalityIso}
                fallbackLabel={lead?.nationality && !nationalityIso ? lead.nationality : 'Select'}
                onChange={setNationalityIso}
              />
            </div>
            <div className="field">
              <label>Country of residence</label>
              <CountryPicker
                label="Country of residence"
                display="name"
                value={countryByName(residence)?.iso ?? ''}
                fallbackLabel={residence}
                onChange={(iso) => chooseResidence(countryByIso(iso)!.name)}
              />
            </div>
            <div className="field">
              <label htmlFor="lead-language">Preferred language</label>
              <select id="lead-language" value={language} onChange={(event) => setLanguage(event.target.value)}>
                {languageOptions.map((item) => (
                  <option key={item}>{item}</option>
                ))}
              </select>
            </div>
          </FormSection>
          <FormSection title="Requirements" note="What are they looking for?">
            <div className="field full">
              <label>Purpose</label>
              <div className="segmented">
                {(['Investment', 'End-use', 'Both'] as Lead['purpose'][]).map((option) => (
                  <button
                    type="button"
                    className={purpose === option ? 'active' : ''}
                    onClick={() => setPurpose(option)}
                    key={option}
                  >
                    {option}
                  </button>
                ))}
              </div>
            </div>
            <div className="field">
              <label htmlFor="lead-financing">Financing</label>
              <select id="lead-financing" value={financing} onChange={(event) => setFinancing(event.target.value)}>
                <option>Cash</option>
                <option>Mortgage</option>
                <option>Unknown</option>
              </select>
            </div>
            <div className="field toggle-field">
              <label>Golden Visa interest</label>
              <button
                type="button"
                role="switch"
                aria-checked={goldenVisa}
                aria-label="Golden Visa interest"
                className={`toggle ${goldenVisa ? 'active' : ''}`}
                onClick={() => setGoldenVisa(!goldenVisa)}
              >
                <i />
              </button>
            </div>
            <div className="field">
              <label htmlFor="lead-budget-min">Budget min</label>
              <input
                id="lead-budget-min"
                type="number"
                min={0}
                inputMode="numeric"
                value={budgetMin}
                onChange={(event) => setBudgetMin(event.target.value)}
                placeholder="Optional"
              />
            </div>
            <div className="field">
              <label htmlFor="lead-budget">Budget max</label>
              <input
                id="lead-budget"
                type="number"
                min={0}
                inputMode="numeric"
                value={budget}
                onChange={(event) => setBudget(event.target.value)}
                placeholder="e.g. 2500000"
              />
            </div>
            <div className="field">
              <label htmlFor="lead-currency">Currency</label>
              <select
                id="lead-currency"
                value={currency}
                onChange={(event) => setCurrency(event.target.value as Lead['currency'])}
              >
                {['AED', 'USD', 'GBP', 'EUR', 'INR', 'LKR'].map((item) => (
                  <option key={item}>{item}</option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="lead-bedrooms">Bedrooms</label>
              <select id="lead-bedrooms" value={bedrooms} onChange={(event) => setBedrooms(event.target.value)}>
                {(BEDROOM_OPTIONS.includes(bedrooms) ? BEDROOM_OPTIONS : [bedrooms, ...BEDROOM_OPTIONS]).map(
                  (item) => (
                    <option key={item}>{item}</option>
                  ),
                )}
              </select>
            </div>
            <div className="field full">
              <label>Preferred areas</label>
              <div className="tag-picker">
                {areaOptions.map((a) => (
                  <button
                    type="button"
                    aria-pressed={selectedAreas.includes(a)}
                    className={selectedAreas.includes(a) ? 'selected' : ''}
                    onClick={() =>
                      setSelectedAreas((current) =>
                        current.includes(a) ? current.filter((item) => item !== a) : [...current, a],
                      )
                    }
                    key={a}
                  >
                    {a}
                    {selectedAreas.includes(a) && <Icon name="x" size={12} />}
                  </button>
                ))}
              </div>
            </div>
          </FormSection>
          <FormSection title="Source & assignment" note="Where did this lead come from?">
            <div className="field">
              <label htmlFor="lead-source">Lead source</label>
              <select id="lead-source" value={source} onChange={(event) => setSource(event.target.value)}>
                {sources.map((s) => (
                  <option key={s}>{s}</option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="lead-source-detail">Campaign or listing reference</label>
              <input
                id="lead-source-detail"
                value={sourceDetail}
                onChange={(event) => setSourceDetail(event.target.value)}
                placeholder="Optional"
              />
            </div>
            {role !== 'Agent' && (
              <div className="field full">
                <label>Assigned to</label>
                <AgentPicker value={agentId} agents={agents} onChange={(member) => setAgentId(member.id)} />
              </div>
            )}
          </FormSection>
          {duplicates.length > 0 && (
            <DuplicateNotice
              matches={duplicates}
              onOpen={(id) => {
                onClose()
                onOpenLead(id)
              }}
            />
          )}
        </div>
        <div className="drawer-footer">
          {error && (
            <p role="alert" className="mr-auto text-[length:calc(11px*var(--text-scale))] font-medium text-[var(--red-text)]">
              {error}
            </p>
          )}
          <button className="outline-btn" onClick={onClose}>
            Cancel
          </button>
          <button className="primary-btn" onClick={() => void save()} disabled={saving}>
            {saving ? 'Saving…' : lead ? 'Save changes' : 'Add lead'}
          </button>
        </div>
      </aside>
    </>
  )
}

function FormSection({
  title,
  note,
  children,
}: {
  title: string
  note: string
  children: React.ReactNode
}) {
  return (
    <section className="form-section">
      <div className="form-section-title">
        <h3>{title}</h3>
        <p>{note}</p>
      </div>
      <div className="form-grid">{children}</div>
    </section>
  )
}

const ACTIVITY_ICONS: Record<ActivityKind, string> = {
  note: 'edit',
  call: 'phone',
  whatsapp: 'message',
  email: 'message',
  meeting: 'calendar',
  viewing: 'calendar',
}

/** "now" in Dubai as a datetime-local value ("2026-12-08T14:30"). */
const nowLocalInput = () => {
  const { date, time } = dueFromISO(new Date().toISOString())
  return `${date}T${time}`
}

function LeadDetail({
  lead,
  role,
  agents,
  tasks,
  setTasks,
  currentUserId,
  onBack,
  onEdit,
  onSaveLead,
  onLocalUpdate,
  onArchived,
  notify,
  properties,
  viewings,
  setViewings,
  templates,
  userName,
  dealProps,
  allLeads,
  onLeadsMerged,
  followUpSequence,
}: {
  lead: Lead
  role: Role
  agents: TeamMember[]
  tasks: TaskItem[]
  dealProps: DealsShared
  /** The automatic follow-up steps (for the line on the timeline). */
  followUpSequence: FollowUpSequence | null
  /** Every lead this person sees, to spot duplicates of this one. */
  allLeads: Lead[]
  onLeadsMerged: (lead: Lead, duplicateId: Lead['id']) => void
  properties: PropertyItem[]
  viewings: ViewingItem[]
  setViewings: React.Dispatch<React.SetStateAction<ViewingItem[]>>
  templates: TemplateItem[]
  userName: string
  setTasks: React.Dispatch<React.SetStateAction<TaskItem[]>>
  currentUserId: string | number
  onBack: () => void
  onEdit: () => void
  /** Saves the lead; resolves true when saved. */
  onSaveLead: (next: Lead, message: string) => Promise<boolean>
  /** Updates the lead on screen after the server already changed it. */
  onLocalUpdate: (next: Lead) => void
  onArchived: (lead: Lead) => void
  notify: (message: string) => void
}) {
  const { detail, setDetail, error: detailError, loading, reload } = useLeadDetail(lead.id)
  /** Colleagues who can be @mentioned on this lead, and every name to highlight in notes. */
  const mentionPeople = useMentionable(lead, agents, currentUserId)
  const memberNames = useMemo(
    () => [...agents.map((member) => member.name), ...mentionPeople.map((person) => person.name)],
    [agents, mentionPeople],
  )
  const [tab, setTab] = useState('Timeline')
  const [composerOpen, setComposerOpen] = useState(false)
  const [emailOpen, setEmailOpen] = useState(false)
  // Timeline form
  const [activityType, setActivityType] = useState<ActivityKind>('call')
  const [callOutcomeKey, setCallOutcomeKey] = useState<CallOutcome>('answered')
  const [activityWhen, setActivityWhen] = useState(nowLocalInput)
  const [activity, setActivity] = useState('')
  const [activityFollowUp, setActivityFollowUp] = useState<DueValue>({ date: '', time: '' })
  const [activityError, setActivityError] = useState('')
  const [savingActivity, setSavingActivity] = useState(false)
  // Notes, documents
  const [documentType, setDocumentType] = useState('passport')
  const [documentFile, setDocumentFile] = useState<File | null>(null)
  const [documentStatus, setDocumentStatus] = useState('')
  const fileInput = useRef<HTMLInputElement>(null)
  // Properties
  const [propertyOpen, setPropertyOpen] = useState(false)
  const [editingProperty, setEditingProperty] = useState<LeadProperty | null>(null)
  const [propertyName, setPropertyName] = useState('')
  const [propertyDetail, setPropertyDetail] = useState('')
  const [propertyPrice, setPropertyPrice] = useState('')
  const [propertyError, setPropertyError] = useState('')
  // Tasks
  const [taskTitle, setTaskTitle] = useState('')
  const [taskDue, setTaskDue] = useState<DueValue>({ date: '', time: '' })
  const [taskError, setTaskError] = useState('')
  // Outcome
  const [lostOpen, setLostOpen] = useState(false)
  const [lostReason, setLostReason] = useState('')
  const [followUp, setFollowUp] = useState<DueValue>(dueFromISO(lead.nextFollowUpISO))
  useEffect(() => setFollowUp(dueFromISO(lead.nextFollowUpISO)), [lead.nextFollowUpISO])

  const leadTasks = tasks.filter((task) => sameId(task.leadId, lead.id))
  const canManage = role !== 'Agent'
  const openPropertyEditor = (property: LeadProperty | null) => {
    setEditingProperty(property)
    setPropertyName(property?.name ?? '')
    setPropertyDetail(property?.detail ?? '')
    setPropertyPrice(property?.price ?? '')
    setPropertyError('')
    setPropertyOpen(true)
  }

  const saveFollowUp = async (value: DueValue) => {
    setFollowUp(value)
    if (!value.date) return
    const iso = dueToISO(value)
    await onSaveLead(
      { ...lead, nextFollowUpISO: iso, nextFollowUp: formatDateTime(iso), overdue: false },
      `Next follow-up set for ${formatDueLabel(value)}`,
    )
  }

  const addActivity = async () => {
    if (!activity.trim() && activityType !== 'call') return setActivityError('Add notes about what happened.')
    const [day, time] = activityWhen.split('T')
    const occurredAt = day && time ? dueToISO({ date: day, time }) : new Date().toISOString()
    const nextISO = activityFollowUp.date ? dueToISO(activityFollowUp) : null
    setSavingActivity(true)
    const notes = activityType === 'call' ? callNotes(callOutcomeKey, activity) : activity
    const result = await saveActivityAction(lead.id, activityType, notes, nextISO, occurredAt)
    setSavingActivity(false)
    if (!result.ok) return setActivityError(result.error)
    const { automation, ...saved } = result.data
    setActivityError('')
    setActivity('')
    setActivityFollowUp({ date: '', time: '' })
    setActivityWhen(nowLocalInput())
    setDetail((current) =>
      current ? { ...current, activities: withTimelineEntries(current.activities, saved, automation) } : current,
    )
    const last =
      !lead.lastContactedISO || saved.occurredAt > lead.lastContactedISO ? saved.occurredAt : lead.lastContactedISO
    onLocalUpdate(
      withAutomation(
        {
          ...lead,
          lastContactedISO: last,
          lastContacted: formatRelative(last),
          firstContactISO: lead.firstContactISO ?? (activityType !== 'note' ? saved.occurredAt : null),
          ...(nextISO ? { nextFollowUpISO: nextISO, nextFollowUp: formatDateTime(nextISO), overdue: false } : {}),
        },
        automation,
      ),
    )
    setCallOutcomeKey('answered')
    notify(withStageNotice(`${ACTIVITY_LABELS[activityType]} logged`, automation))
  }

  return (
    <>
      <button className="back-btn" onClick={onBack}>
        ‹ Back to leads
      </button>
      <div className="detail-header">
        <div className="detail-person">
          <Avatar name={lead.name} size="lg" />
          <div>
            <div className="detail-name">
              <h1>
                {lead.flag} {lead.name}
              </h1>
              <span>Ref · {String(lead.id).replace(/-/g, '').slice(0, 8).toUpperCase()}</span>
            </div>
            <div className="detail-meta">
              <select
                aria-label="Stage"
                value={lead.stage}
                onChange={(e) => {
                  const stage = e.target.value as Stage
                  if (stage === 'Lost') return setLostOpen(true)
                  void onSaveLead({ ...lead, stage, lostReason: null }, `Moved ${lead.name} to ${stage}`)
                }}
              >
                {/* Won comes from "Convert to deal", never from this list. */}
                {ALL_STAGES.filter((s) => s !== 'Won' || lead.stage === 'Won').map((s) => (
                  <option key={s}>{s}</option>
                ))}
              </select>
              {role === 'Agent' ? (
                <span>
                  <Avatar name={lead.agent} size="sm" src={avatarOf(agents, lead.agentId)} /> {lead.agent}
                </span>
              ) : (
                <label className="detail-assignment">
                  <span>Assigned to</span>
                  <AgentPicker
                    value={lead.agentId}
                    agents={agents}
                    onChange={(member) => void onSaveLead(withAgent(lead, member), `${lead.name} assigned to ${member.name}`)}
                  />
                </label>
              )}
              <span>{lead.source}</span>
              <LeadScoreBadge score={leadScore(lead, viewings)} />
              {lead.stage === 'Lost' && lead.lostReason && <span>Lost · {lead.lostReason}</span>}
            </div>
          </div>
        </div>
        <div className="detail-actions">
          <ContactButton kind="call" label="Call" href={`tel:${lead.phone.replace(/\s/g, '')}`} />
          <ContactButton kind="whatsapp" label="WhatsApp" onClick={() => setComposerOpen(true)} />
          {lead.email.trim() && <ContactButton kind="email" label="Email" onClick={() => setEmailOpen(true)} />}
          <div className="flex flex-col gap-1">
            <span className="text-[length:calc(10px*var(--text-scale))] font-semibold tracking-wide text-[var(--muted)]">
              NEXT FOLLOW-UP {lead.overdue && <b className="text-[var(--red-text)]">· OVERDUE</b>}
            </span>
            <DueDateTimePicker value={followUp} onChange={(value) => void saveFollowUp(value)} compact />
          </div>
        </div>
      </div>
      <div className="mb-3 empty:hidden">
        <DuplicateLeads
          lead={lead}
          leads={allLeads}
          canMerge={role !== 'Agent'}
          onMerged={(kept, duplicateId) => {
            onLeadsMerged(kept, duplicateId)
            void reload()
          }}
        />
      </div>
      <div className="detail-grid">
        <div className="detail-left">
          <InfoCard title="Contact information" onEdit={onEdit}>
            <Info label="Phone" value={lead.phone} />
            <Info label="Email" value={lead.email || 'Not added'} />
            <Info label="WhatsApp" value={lead.whatsapp || lead.phone} />
          </InfoCard>
          <InfoCard title="Profile" onEdit={onEdit}>
            <Info label="Nationality" value={`${lead.flag} ${lead.nationality}`} />
            <Info label="Country of residence" value={lead.residence} />
            <Info label="Preferred language" value={lead.language} />
            <Info label="Last contacted" value={formatRelative(lead.lastContactedISO)} />
          </InfoCard>
          <InfoCard title="Requirements" onEdit={onEdit}>
            <Info label="Purpose" value={lead.purpose} />
            <Info
              label="Budget"
              value={lead.budget ? formatBudget(lead.budget, lead.currency, lead.budgetMin) : 'Not added'}
            />
            <Info label="Financing" value={lead.financing} />
            <Info label="Bedrooms" value={lead.bedrooms} />
            <Info label="Preferred areas" value={lead.area} />
            <Info label="Golden Visa" value={lead.goldenVisa ? 'Interested' : 'Not specified'} />
          </InfoCard>
          <InfoCard title="Interested properties">
            {loading && !detail && (
              <div className="col-span-full">
                <ListSkeleton rows={2} label="Loading properties" />
              </div>
            )}
            {detail?.properties.length === 0 && (
              <p className="col-span-full text-xs text-[var(--muted)]">No properties added yet.</p>
            )}
            {detail?.properties.map((property) => (
              <div className="property-card" key={property.id}>
                <div className="property-image">SR</div>
                <div className="property-info">
                  <strong>{property.name}</strong>
                  <span>{property.detail || 'No details added'}</span>
                  <b>{property.price || 'Price on request'}</b>
                </div>
                <button
                  className="icon-btn property-edit"
                  onClick={() => openPropertyEditor(property)}
                  aria-label={`Edit ${property.name}`}
                  title="Edit property"
                >
                  <Icon name="edit" size={15} />
                </button>
              </div>
            ))}
            <button className="text-btn" onClick={() => openPropertyEditor(null)} disabled={!detail}>
              <Icon name="plus" size={14} /> Add property or project
            </button>
          </InfoCard>
          <InfoCard title="Matching properties">
            <div className="col-span-full">
              <MatchingProperties
                lead={lead}
                properties={properties}
                templates={templates}
                userName={userName}
                notify={notify}
                onAdded={(property) =>
                  setDetail((current) =>
                    current ? { ...current, properties: [...current.properties, property] } : current,
                  )
                }
              />
            </div>
          </InfoCard>
          <InfoCard title="Deals">
            <div className="col-span-full">
              <LeadDeals {...dealProps} lead={lead} />
            </div>
          </InfoCard>
          <InfoCard title="Compliance (KYC)">
            <div className="col-span-full">
              {detail ? (
                <KycPanel
                  lead={lead}
                  record={detail.kyc}
                  notify={notify}
                  onDocumentSaved={(document) =>
                    setDetail((current) => (current ? { ...current, documents: [document, ...current.documents] } : current))
                  }
                  onSaved={(record) => {
                    setDetail((current) => (current ? { ...current, kyc: record } : current))
                    dealProps.setDeals((items) =>
                      items.map((deal) => (sameId(deal.leadId, lead.id) ? { ...deal, kycComplete: kycComplete(record) } : deal)),
                    )
                  }}
                />
              ) : (
                <ListSkeleton rows={2} label="Loading checks" />
              )}
            </div>
          </InfoCard>
          <ConvertToDeal
            {...dealProps}
            lead={lead}
            className=""
            wrapperClassName="convert-deal"
            hint={<span>Client committed? Record the deal: the lead becomes Won.</span>}
          />
          <div className="danger-zone">
            {canManage && (
              <button
                onClick={async () => {
                  if (!window.confirm(`Archive ${lead.name}? The lead will be hidden from all lists.`)) return
                  const result = await archiveLeadAction(lead.id)
                  if (!result.ok) return notify(result.error)
                  onArchived(lead)
                }}
              >
                Archive lead
              </button>
            )}
            {lead.stage === 'Lost' ? (
              <button
                onClick={() =>
                  void onSaveLead({ ...lead, stage: 'Contacted', lostReason: null }, `${lead.name} reopened`)
                }
              >
                Reopen lead
              </button>
            ) : (
              <button onClick={() => setLostOpen(true)}>Mark as lost</button>
            )}
          </div>
        </div>
        <section className="panel activity-panel">
          <div className="activity-tabs" role="tablist">
            {['Timeline', 'Viewings', 'Tasks', 'Documents'].map((t) => (
              <button
                role="tab"
                aria-selected={tab === t}
                className={tab === t ? 'active' : ''}
                onClick={() => setTab(t)}
                key={t}
              >
                {t}
                {t === 'Tasks' && <span>{leadTasks.filter((task) => !task.done).length}</span>}
              </button>
            ))}
          </div>
          {detailError && (
            <p role="alert" className="m-3 text-xs text-[var(--red-text)]">
              {detailError}{' '}
              <button className="link-btn" onClick={() => void reload()}>
                Try again
              </button>
            </p>
          )}
          {tab === 'Timeline' && (
            <>
              <div className="add-activity">
                <div>
                  <span className="flex gap-3">
                    <select
                      aria-label="Activity type"
                      value={activityType}
                      onChange={(event) => setActivityType(event.target.value as ActivityKind)}
                    >
                      {(Object.keys(ACTIVITY_LABELS) as ActivityKind[]).map((kind) => (
                        <option value={kind} key={kind}>
                          {ACTIVITY_LABELS[kind]}
                        </option>
                      ))}
                    </select>
                    {activityType === 'call' && (
                      <select
                        aria-label="Call result"
                        value={callOutcomeKey}
                        onChange={(event) => setCallOutcomeKey(event.target.value as CallOutcome)}
                      >
                        {CALL_OUTCOMES.map((item) => (
                          <option value={item.key} key={item.key}>
                            {item.label}
                          </option>
                        ))}
                      </select>
                    )}
                  </span>
                  <input
                    type="datetime-local"
                    aria-label="When it happened"
                    value={activityWhen}
                    max={nowLocalInput()}
                    onChange={(event) => setActivityWhen(event.target.value)}
                  />
                </div>
                <NoteInput
                  aria-label="Notes"
                  placeholder="What happened? e.g. Discussed 2BR options in Dubai Marina…"
                  value={activity}
                  onChange={setActivity}
                  people={mentionPeople}
                />
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[length:calc(11px*var(--text-scale))] text-[var(--muted)]">Next follow-up (optional)</span>
                  <DueDateTimePicker value={activityFollowUp} onChange={setActivityFollowUp} compact />
                </div>
                {activityError && (
                  <p role="alert" className="text-[length:calc(11px*var(--text-scale))] font-medium text-[var(--red-text)]">
                    {activityError}
                  </p>
                )}
                <button className="primary-btn" onClick={() => void addActivity()} disabled={savingActivity}>
                  {savingActivity ? 'Saving…' : 'Add activity'}
                </button>
              </div>
              <FollowUpStatus
                lead={lead}
                sequence={followUpSequence}
                done={detail?.followUps}
                onChanged={(followUps) => setDetail((current) => (current ? { ...current, followUps } : current))}
              />
              <div className="timeline">
                {loading && !detail && <TimelineSkeleton />}
                {detail?.activities.length === 0 && (
                  <EmptyState title="No activity yet" text="Log calls, WhatsApp messages and viewings here." />
                )}
                {detail?.activities.map((a) => (
                  <div className="timeline-item" key={a.id}>
                    <div className="timeline-icon">
                      <Icon name={ACTIVITY_ICONS[a.type]} size={16} />
                    </div>
                    <div>
                      <div className="timeline-title">
                        <strong>{ACTIVITY_LABELS[a.type]}</strong>
                        <span>{formatDateTime(a.occurredAt)}</span>
                      </div>
                      <p className="whitespace-pre-wrap">
                        <NoteText text={a.notes} names={memberNames} />
                      </p>
                      <small>{a.author}</small>
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}
          {tab === 'Viewings' && (
            <div className="tab-content">
              <ViewingsPanel
                lead={lead}
                viewings={viewings}
                setViewings={setViewings}
                properties={properties}
                templates={templates}
                userName={userName}
                onLeadChanged={onLocalUpdate}
                notify={notify}
              />
            </div>
          )}
          {tab === 'Tasks' && (
            <div className="tab-content">
              <div className="inline-add !grid-cols-[minmax(0,1fr)_auto_auto] items-start">
                <input
                  placeholder="Add a task..."
                  aria-label="Task title"
                  value={taskTitle}
                  onChange={(event) => setTaskTitle(event.target.value)}
                />
                <DueDateTimePicker value={taskDue} onChange={setTaskDue} compact />
                <button
                  className="primary-btn"
                  onClick={async () => {
                    if (!taskTitle.trim()) return setTaskError('Enter a task title.')
                    if (!taskDue.date) return setTaskError('Pick a due date.')
                    const due = dueToISO(taskDue)
                    const result = await saveTaskAction(lead.id, taskTitle, due)
                    if (!result.ok) return setTaskError(result.error)
                    setTaskError('')
                    setTasks((items) => [
                      ...items,
                      {
                        id: result.data,
                        title: taskTitle.trim(),
                        lead: lead.name,
                        leadId: lead.id,
                        assigneeId: currentUserId,
                        group: groupForDue(taskDue),
                        due: formatDueLabel(taskDue),
                        dueAt: due,
                        done: false,
                      },
                    ])
                    setTaskTitle('')
                    setTaskDue({ date: '', time: '' })
                  }}
                >
                  <Icon name="plus" /> Add
                </button>
              </div>
              {taskError && (
                <p role="alert" className="-mt-2.5 mb-3 text-[length:calc(11px*var(--text-scale))] font-medium text-[var(--red-text)]">
                  {taskError}
                </p>
              )}
              {leadTasks.length === 0 && <EmptyState title="No tasks for this lead yet" />}
              {leadTasks.map((t) => (
                <label className="detail-task" key={t.id}>
                  <TaskTick
                    checked={t.done}
                    onChange={async () => {
                      const flip = (item: TaskItem) =>
                        sameId(item.id, t.id) ? { ...item, done: !t.done } : item
                      setTasks((items) => regroupTasks(items.map(flip)))
                      const result = await setTaskStatusAction(t.id, !t.done)
                      if (!result.ok) {
                        notify(result.error)
                        setTasks((items) => items.map((item) => (sameId(item.id, t.id) ? t : item)))
                      }
                    }}
                  />
                  <span>
                    <strong>{t.title}</strong>
                    <small>{formatDateTime(t.dueAt, 'No due date')}</small>
                  </span>
                </label>
              ))}
            </div>
          )}
          {tab === 'Documents' && (
            <div className="tab-content">
              <div className="document-upload">
                <Icon name="upload" size={30} />
                <h3>Upload client document</h3>
                <p>
                  {role === 'Agent'
                    ? 'After upload, only managers and the admin can open this document.'
                    : 'Upload and securely review client files.'}
                </p>
                <select
                  aria-label="Document type"
                  value={documentType}
                  onChange={(event) => setDocumentType(event.target.value)}
                >
                  {Object.entries(DOCUMENT_TYPE_LABELS)
                    .filter(([value]) => value !== 'project-file')
                    .map(([value, label]) => (
                      <option value={value} key={value}>
                        {label}
                      </option>
                    ))}
                </select>
                <input
                  ref={fileInput}
                  type="file"
                  accept=".pdf,.doc,.docx,image/*"
                  aria-label="Choose secure client document"
                  onChange={(event) => setDocumentFile(event.target.files?.[0] ?? null)}
                />
                <button
                  type="button"
                  className="primary-btn"
                  disabled={!documentFile}
                  onClick={async () => {
                    if (!documentFile) return
                    const formData = new FormData()
                    formData.set('file', documentFile)
                    formData.set('leadId', String(lead.id))
                    formData.set('documentType', documentType)
                    setDocumentStatus('Uploading…')
                    const result = await uploadProtectedDocumentAction(formData)
                    if (!result.ok) return setDocumentStatus(result.error)
                    setDocumentStatus('Uploaded securely')
                    setDocumentFile(null)
                    if (fileInput.current) fileInput.current.value = ''
                    setDetail((current) =>
                      current ? { ...current, documents: [result.data, ...current.documents] } : current,
                    )
                  }}
                >
                  Upload securely
                </button>
                {documentStatus && <small>{documentStatus}</small>}
              </div>
              <div className="mt-3 flex flex-col gap-2">
                {detail?.documents.length === 0 && (
                  <p className="text-xs text-[var(--muted)]">No documents uploaded yet.</p>
                )}
                {detail?.documents.map((doc) => (
                  <div key={doc.id} className="flex items-center gap-3 rounded-lg border border-[var(--line)] p-3">
                    <Icon name="document" size={18} />
                    <div className="min-w-0 flex-1">
                      <strong className="block truncate text-xs">{doc.title}</strong>
                      <small className="text-[length:calc(10px*var(--text-scale))] text-[var(--muted)]">
                        {DOCUMENT_TYPE_LABELS[doc.documentType] ?? doc.documentType} · {fileSize(doc.fileSize)} ·{' '}
                        {doc.uploadedBy} · {formatDateTime(doc.createdAt)}
                      </small>
                    </div>
                    {doc.url ? (
                      <a className="text-btn" href={doc.url} target="_blank" rel="noopener noreferrer">
                        Open
                      </a>
                    ) : (
                      <span className="text-[length:calc(10px*var(--text-scale))] text-[var(--muted)]">Manager access</span>
                    )}
                  </div>
                ))}
              </div>
              <p className="privacy-note">
                <Icon name="lock" size={15} /> Only managers and the admin can open documents. Agents can
                upload but not reopen files.
              </p>
            </div>
          )}
        </section>
      </div>
      {propertyOpen && (
        <>
          <button
            className="modal-scrim"
            onClick={() => setPropertyOpen(false)}
            aria-label="Close property editor"
          />
          <section className="desktop-modal property-editor" role="dialog" aria-modal="true">
            <div className="desktop-modal-head">
              <div>
                <span>INTERESTED PROPERTY</span>
                <h2>{editingProperty ? 'Edit property or project' : 'Add property or project'}</h2>
              </div>
              <button onClick={() => setPropertyOpen(false)} aria-label="Close">
                <Icon name="x" />
              </button>
            </div>
            <div className="desktop-modal-body">
              <label>
                Property or project name
                <input
                  autoFocus
                  value={propertyName}
                  onChange={(event) => setPropertyName(event.target.value)}
                  placeholder="e.g. Creek Beach · Savanna"
                />
              </label>
              <label>
                Property details
                <input
                  value={propertyDetail}
                  onChange={(event) => setPropertyDetail(event.target.value)}
                  placeholder="e.g. 2 BR · 1,148 sq ft · Emaar"
                />
              </label>
              <label>
                Asking price
                <input
                  value={propertyPrice}
                  onChange={(event) => setPropertyPrice(event.target.value)}
                  placeholder="e.g. AED 2,480,000"
                />
              </label>
              {propertyError && <p className="login-error">{propertyError}</p>}
            </div>
            <div className="desktop-modal-footer">
              {editingProperty && (
                <button
                  className="outline-btn mr-auto"
                  onClick={async () => {
                    const result = await deleteLeadPropertyAction(lead.id, editingProperty.id)
                    if (!result.ok) return setPropertyError(result.error)
                    setDetail((current) =>
                      current
                        ? { ...current, properties: current.properties.filter((p) => p.id !== editingProperty.id) }
                        : current,
                    )
                    setPropertyOpen(false)
                  }}
                >
                  Remove
                </button>
              )}
              <button className="outline-btn" onClick={() => setPropertyOpen(false)}>
                Cancel
              </button>
              <button
                className="primary-btn"
                onClick={async () => {
                  if (!propertyName.trim()) return setPropertyError('Enter the property or project name.')
                  const result = await saveLeadPropertyAction(lead.id, {
                    id: editingProperty?.id,
                    name: propertyName,
                    detail: propertyDetail,
                    price: propertyPrice,
                  })
                  if (!result.ok) return setPropertyError(result.error)
                  setDetail((current) =>
                    current
                      ? {
                          ...current,
                          properties: editingProperty
                            ? current.properties.map((p) => (p.id === editingProperty.id ? result.data : p))
                            : [...current.properties, result.data],
                        }
                      : current,
                  )
                  setPropertyOpen(false)
                }}
              >
                {editingProperty ? 'Save changes' : 'Add property'}
              </button>
            </div>
          </section>
        </>
      )}
      {composerOpen && (
        <WhatsAppComposer
          lead={lead}
          templates={templates}
          agentName={userName}
          onClose={() => setComposerOpen(false)}
          onLogged={(activity, automation) => {
            setDetail((current) =>
              current ? { ...current, activities: withTimelineEntries(current.activities, activity, automation) } : current,
            )
            onLocalUpdate(
              withAutomation(
                { ...lead, lastContactedISO: activity.occurredAt, lastContacted: formatRelative(activity.occurredAt) },
                automation,
              ),
            )
            if (automation?.stage) notify(`Moved to ${automation.stage}`)
          }}
        />
      )}
      {emailOpen && (
        <EmailComposer
          lead={lead}
          agentName={userName}
          onClose={() => setEmailOpen(false)}
          onLogged={(activity, automation) => {
            setDetail((current) =>
              current ? { ...current, activities: withTimelineEntries(current.activities, activity, automation) } : current,
            )
            onLocalUpdate(
              withAutomation(
                { ...lead, lastContactedISO: activity.occurredAt, lastContacted: formatRelative(activity.occurredAt) },
                automation,
              ),
            )
            if (automation?.stage) notify(`Moved to ${automation.stage}`)
          }}
        />
      )}
      {lostOpen && (
        <>
          <button className="modal-scrim" onClick={() => setLostOpen(false)} aria-label="Close" />
          <section className="desktop-modal" role="dialog" aria-modal="true">
            <div className="desktop-modal-head">
              <div>
                <span>LEAD OUTCOME</span>
                <h2>Mark {lead.name} as lost</h2>
              </div>
              <button onClick={() => setLostOpen(false)} aria-label="Close">
                <Icon name="x" />
              </button>
            </div>
            <div className="desktop-modal-body">
              <label className="full">
                Lost reason
                <select value={lostReason} onChange={(event) => setLostReason(event.target.value)}>
                  <option value="">Select a reason</option>
                  {LOST_REASONS.map((reason) => (
                    <option key={reason}>{reason}</option>
                  ))}
                </select>
              </label>
            </div>
            <div className="desktop-modal-footer">
              <button className="outline-btn" onClick={() => setLostOpen(false)}>
                Cancel
              </button>
              <button
                className="primary-btn"
                disabled={!lostReason}
                onClick={async () => {
                  const saved = await onSaveLead(
                    { ...lead, stage: 'Lost', lostReason },
                    `Lead marked lost · ${lostReason}`,
                  )
                  if (!saved) return
                  setLostReason('')
                  setLostOpen(false)
                }}
              >
                Mark as lost
              </button>
            </div>
          </section>
        </>
      )}
    </>
  )
}

function InfoCard({
  title,
  children,
  onEdit,
}: {
  title: string
  children: React.ReactNode
  /** Shows a header edit button when provided. */
  onEdit?: () => void
}) {
  return (
    <section className="panel info-card">
      <div className="panel-head">
        <h2>{title}</h2>
        {onEdit && (
          <button className="icon-btn" onClick={onEdit} aria-label={`Edit ${title}`}>
            <Icon name="edit" size={16} />
          </button>
        )}
      </div>
      <div className="info-grid">{children}</div>
    </section>
  )
}
function Info({ label, value }: { label: string; value: string }) {
  return (
    <div className="info-item">
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  )
}

function PipelinePage({
  leads,
  agents,
  role,
  onOpen,
  onAdd,
  onMove,
  dealProps,
}: {
  leads: Lead[]
  agents: TeamMember[]
  role: Role
  onOpen: (l: Lead) => void
  onAdd: () => void
  onMove: (lead: Lead, stage: Stage) => void
  dealProps: DealsShared
}) {
  /** A lead dropped on Won: it is won by converting it into a deal. */
  const [converting, setConverting] = useState<Lead | null>(null)
  const [agentId, setAgentId] = useState('')
  const [source, setSource] = useState('All sources')
  const [dragging, setDragging] = useState<string | null>(null)
  const [over, setOver] = useState<Stage | null>(null)
  const agentOptions = assignableMembers(agents)
  const filtered = leads.filter(
    (lead) =>
      (!agentId || sameId(lead.agentId, agentId)) && (source === 'All sources' || lead.source === source),
  )
  const drop = (stage: Stage) => {
    const lead = filtered.find((item) => String(item.id) === dragging)
    setDragging(null)
    setOver(null)
    if (!lead || lead.stage === stage) return
    if (stage === 'Won') setConverting(lead)
    else onMove(lead, stage)
  }
  return (
    <>
      <PageHeader title="Pipeline" description="Drag a card to move it to another stage.">
        {role !== 'Agent' && (
          <select
            className="header-select"
            value={agentId}
            onChange={(event) => setAgentId(event.target.value)}
            aria-label="Filter by agent"
          >
            <option value="">All agents</option>
            {agentOptions.map((m) => (
              <option value={String(m.id)} key={m.id}>
                {ownerLabel(m, agentOptions)}
              </option>
            ))}
          </select>
        )}
        <select
          className="header-select"
          value={source}
          onChange={(event) => setSource(event.target.value)}
          aria-label="Filter by source"
        >
          <option>All sources</option>
          {sources.map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
      </PageHeader>
      <div className="kanban">
        {OPEN_BOARD_STAGES.map((stage) => {
          const list = filtered.filter((l) => l.stage === stage)
          return (
            <section
              className={`kanban-col ${over === stage ? 'outline outline-2 outline-[var(--gold)]' : ''}`}
              key={stage}
              onDragOver={(event) => {
                if (!dragging) return
                event.preventDefault()
                setOver(stage)
              }}
              onDragLeave={() => setOver((current) => (current === stage ? null : current))}
              onDrop={(event) => {
                event.preventDefault()
                drop(stage)
              }}
            >
              <div className="kanban-head">
                <div>
                  <i style={{ background: stageColors[stage] }} />
                  <strong>{stage}</strong>
                  <span>{list.length}</span>
                </div>
                <small>
                  ≈ {formatMoney(list.reduce((sum, l) => sum + toAED(l.budget, l.currency), 0))}
                </small>
              </div>
              <div className="kanban-cards">
                {list.length === 0 && (
                  <p className="px-2 py-4 text-center text-[length:calc(11px*var(--text-scale))] text-[var(--muted)]">Drop leads here</p>
                )}
                {list.map((lead) => (
                  <button
                    draggable
                    onDragStart={(event) => {
                      event.dataTransfer.effectAllowed = 'move'
                      event.dataTransfer.setData('text/plain', String(lead.id))
                      setDragging(String(lead.id))
                    }}
                    onDragEnd={() => {
                      setDragging(null)
                      setOver(null)
                    }}
                    className={`kanban-card ${dragging === String(lead.id) ? 'opacity-50' : ''}`}
                    onClick={() => onOpen(lead)}
                    key={lead.id}
                  >
                    <div className="kanban-card-head">
                      <span className="flag">{lead.flag}</span>
                      {lead.overdue && <span className="overdue-dot">Overdue</span>}
                    </div>
                    <strong>{lead.name}</strong>
                    <span>{lead.area}</span>
                    <b>{lead.budget ? formatMoney(lead.budget, lead.currency) : 'No budget'}</b>
                    <div>
                      <span className="purpose-tag">{lead.purpose}</span>
                      {lead.agentId && <Avatar name={lead.agent} size="sm" src={avatarOf(agents, lead.agentId)} />}
                    </div>
                  </button>
                ))}
              </div>
              <button className="add-card" onClick={onAdd}>
                <Icon name="plus" size={15} /> Add lead
              </button>
            </section>
          )
        })}
      </div>
      {converting && (
        <DealForm {...dealProps} deal={null} lead={converting} converting onClose={() => setConverting(null)} />
      )}
    </>
  )
}

function TasksPage({
  tasks,
  setTasks,
  leads,
  currentUserId,
  onOpenLead,
  onMoved,
  notify,
}: {
  tasks: TaskItem[]
  setTasks: React.Dispatch<React.SetStateAction<TaskItem[]>>
  leads: Lead[]
  currentUserId: string | number
  onOpenLead: (leadId: string | number) => void
  onMoved: (moved: { tasks: Array<{ id: string; dueAt: string }>; leads: Lead[] }) => void
  notify: (message: string) => void
}) {
  const [menuId, setMenuId] = useState<string | number | null>(null)
  const [editing, setEditing] = useState<TaskItem | null>(null)
  const [isNew, setIsNew] = useState(false)
  const [dueValue, setDueValue] = useState<DueValue>({ date: '', time: '' })
  const [taskError, setTaskError] = useState('')
  const [listError, setListError] = useState('')
  const [savingTask, setSavingTask] = useState(false)
  const openEditor = (task: TaskItem, creating = false) => {
    setEditing(task)
    setIsNew(creating)
    setDueValue(dueFromISO(task.dueAt))
    setTaskError('')
  }
  const startNew = () => {
    const due = defaultTaskDue()
    openEditor(
      {
        id: `new-${Date.now()}`,
        title: '',
        lead: 'General',
        leadId: null,
        assigneeId: currentUserId,
        group: groupForDue(due),
        due: formatDueLabel(due),
        dueAt: dueToISO(due),
        done: false,
      },
      true,
    )
  }
  const saveTask = async () => {
    if (!editing) return
    if (!editing.title.trim()) return setTaskError('Enter a task title.')
    if (!dueValue.date) return setTaskError('Pick a due date.')
    const dueAt = dueToISO(dueValue)
    const leadId = editing.leadId ?? null
    const leadName = leads.find((lead) => sameId(lead.id, leadId))?.name ?? 'General'
    setSavingTask(true)
    const result = isNew
      ? await saveTaskAction(leadId, editing.title, dueAt)
      : await updateTaskAction(editing.id, leadId, editing.title, dueAt, editing.done)
    setSavingTask(false)
    if (!result.ok) return setTaskError(result.error)
    const saved: TaskItem = {
      ...editing,
      id: isNew && typeof result.data === 'string' ? result.data : editing.id,
      title: editing.title.trim(),
      lead: leadName,
      leadId,
      dueAt,
      due: formatDateTime(dueAt),
    }
    setTasks((items) =>
      regroupTasks(isNew ? [saved, ...items] : items.map((item) => (sameId(item.id, saved.id) ? saved : item))),
    )
    setEditing(null)
  }
  /** Completes or reopens a task, showing the change at once and undoing it if saving fails. */
  const toggleDone = async (task: TaskItem) => {
    setTasks((items) =>
      regroupTasks(items.map((item) => (sameId(item.id, task.id) ? { ...item, done: !task.done } : item))),
    )
    const result = await setTaskStatusAction(task.id, !task.done)
    if (!result.ok) {
      setListError(result.error)
      setTasks((items) => items.map((item) => (sameId(item.id, task.id) ? task : item)))
    } else setListError('')
  }
  const remaining = tasks.filter(
    (task) => !task.done && (task.group === 'Overdue' || task.group === 'Today'),
  ).length
  const comingUp = tasks
    .filter((task) => !task.done && task.group !== 'Overdue' && task.dueAt)
    .sort((a, b) => (a.dueAt ?? '').localeCompare(b.dueAt ?? ''))
    .slice(0, 4)
  return (
    <>
      <PageHeader title="Tasks" description="Your day, clearly organised.">
        <button className="primary-btn" onClick={startNew}>
          <Icon name="plus" /> Add task
        </button>
      </PageHeader>
      {listError && (
        <p role="alert" className="mb-3 rounded-md bg-[var(--tone-red-bg)] px-3 py-2 text-xs text-[var(--tone-red-fg)]">
          {listError}
        </p>
      )}
      <div className="tasks-layout">
        <div className="tasks-main">
          {(['Overdue', 'Today', 'Upcoming', 'Completed'] as const).map((group) => (
            <section className="panel task-group" key={group}>
              <div className="task-group-head">
                <div>
                  <i className={group.toLowerCase()} />
                  <h2>{group}</h2>
                  <span>{tasks.filter((t) => t.group === group).length}</span>
                </div>
                {group === 'Today' && <small>{longDayLabel()}</small>}
                {group === 'Overdue' && (
                  <MoveOverdue
                    tasks={tasks}
                    leads={leads}
                    userId={currentUserId}
                    onMoved={onMoved}
                    notify={notify}
                    className="outline-btn move-overdue-btn"
                  />
                )}
              </div>
              {tasks
                .filter((t) => t.group === group)
                .map((task) => (
                  <div className={`task-row ${task.done ? 'done' : ''}`} key={task.id}>
                    <TaskTick
                      checked={task.done}
                      onChange={() => void toggleDone(task)}
                      label={task.done ? `Reopen “${task.title}”` : `Mark “${task.title}” done`}
                    />
                    <div>
                      <strong>{task.title}</strong>
                      {task.leadId != null ? (
                        <button onClick={() => onOpenLead(task.leadId!)}>
                          {task.lead} <Icon name="chevron" size={12} />
                        </button>
                      ) : (
                        <small className="text-[var(--muted)]">General</small>
                      )}
                    </div>
                    <span className={group === 'Overdue' ? 'danger' : ''}>
                      <Icon name="calendar" size={14} />
                      {formatDateTime(task.dueAt, 'No due date')}
                    </span>
                    <button
                      className="icon-btn"
                      onClick={() => setMenuId(menuId === task.id ? null : task.id)}
                      aria-label={`Options for ${task.title}`}
                    >
                      <Icon name="more" />
                    </button>
                    {menuId === task.id && (
                      <div className="task-options">
                        <button
                          onClick={() => {
                            openEditor(task)
                            setMenuId(null)
                          }}
                        >
                          <Icon name="edit" /> Edit details
                        </button>
                        <button
                          onClick={() => {
                            void toggleDone(task)
                            setMenuId(null)
                          }}
                        >
                          <Icon name="check" /> {task.done ? 'Reopen task' : 'Mark complete'}
                        </button>
                        <button
                          onClick={async () => {
                            setMenuId(null)
                            const result = await deleteTaskAction(task.id)
                            if (!result.ok) return setListError(result.error)
                            setListError('')
                            setTasks((items) => items.filter((item) => !sameId(item.id, task.id)))
                          }}
                          className="danger"
                        >
                          <Icon name="x" /> Delete task
                        </button>
                      </div>
                    )}
                  </div>
                ))}
            </section>
          ))}
        </div>
        <aside className="panel task-summary">
          <h2>Today at a glance</h2>
          <div className="summary-ring">
            <strong>{remaining}</strong>
            <span>tasks left</span>
          </div>
          <div className="summary-legend">
            <span>
              <i className="red" />
              {tasks.filter((task) => task.group === 'Overdue').length} overdue
            </span>
            <span>
              <i className="gold" />
              {tasks.filter((task) => task.group === 'Today').length} due today
            </span>
            <span>
              <i className="green" />
              {tasks.filter((task) => task.group === 'Completed').length} completed
            </span>
          </div>
          <hr />
          <h3>Coming up</h3>
          {comingUp.length === 0 && <p className="text-xs text-[var(--muted)]">Nothing scheduled.</p>}
          {comingUp.map((task) => (
            <div className="mini-event" key={task.id}>
              <span>{formatDateTime(task.dueAt).split(', ').pop()}</span>
              <div>
                <strong>{task.title}</strong>
                <small>
                  {formatDateTime(task.dueAt).split(', ').slice(0, -1).join(', ')} · {task.lead}
                </small>
              </div>
            </div>
          ))}
        </aside>
      </div>
      {editing && (
        <>
          <button
            className="modal-scrim"
            onClick={() => setEditing(null)}
            aria-label="Close task editor"
          />
          <section className="desktop-modal task-editor" role="dialog" aria-modal="true">
            <div className="desktop-modal-head">
              <div>
                <span>TASK DETAILS</span>
                <h2>{isNew ? 'Add task' : 'Edit task'}</h2>
              </div>
              <button onClick={() => setEditing(null)}>
                <Icon name="x" />
              </button>
            </div>
            <div className="desktop-modal-body">
              <label>
                Task title
                <input
                  autoFocus
                  value={editing.title}
                  onChange={(event) => setEditing({ ...editing, title: event.target.value })}
                  placeholder="What needs to be done?"
                />
              </label>
              <label>
                Related lead
                <select
                  value={editing.leadId != null ? String(editing.leadId) : ''}
                  onChange={(event) =>
                    setEditing({
                      ...editing,
                      leadId: leads.find((lead) => String(lead.id) === event.target.value)?.id ?? null,
                    })
                  }
                >
                  <option value="">General (no lead)</option>
                  {[...leads]
                    .sort((a, b) => a.name.localeCompare(b.name))
                    .map((lead) => (
                      <option value={String(lead.id)} key={lead.id}>
                        {lead.name} · {lead.phone}
                      </option>
                    ))}
                </select>
              </label>
              <label>
                Due
                <DueDateTimePicker value={dueValue} onChange={setDueValue} />
              </label>
              {!isNew && (
                <label className="flex-row items-center gap-2">
                  <input
                    type="checkbox"
                    checked={editing.done}
                    onChange={(event) => setEditing({ ...editing, done: event.target.checked })}
                  />
                  Completed
                </label>
              )}
            </div>
            <div className="desktop-modal-footer">
              {taskError && (
                <p role="alert" className="mr-auto text-[length:calc(11px*var(--text-scale))] font-medium text-[var(--red-text)]">
                  {taskError}
                </p>
              )}
              <button className="outline-btn" onClick={() => setEditing(null)}>
                Cancel
              </button>
              <button className="primary-btn" onClick={saveTask} disabled={savingTask}>
                {savingTask ? 'Saving…' : 'Save task'}
              </button>
            </div>
          </section>
        </>
      )}
    </>
  )
}

function TeamPage({
  role,
  currentUserId,
  onAvatarChanged,
  members,
  openTasks,
  onAddUser,
  onUpdateMember,
  onSetManager,
}: {
  role: Role
  currentUserId: string | number
  onAvatarChanged: (memberId: string | number, avatarUrl: string | null) => void
  members: TeamMember[]
  /** Open tasks per member id. */
  openTasks: Map<string, number>
  onAddUser: (name: string, email: string, role: Role, managerId: string | number | null) => Promise<string | null>
  onUpdateMember: (member: TeamMember) => void
  /** Puts an agent under a manager (or none). */
  onSetManager: (agent: TeamMember, manager: TeamMember | null) => Promise<void>
}) {
  const [inviteOpen, setInviteOpen] = useState(false)
  const [inviteName, setInviteName] = useState('')
  const [inviteEmail, setInviteEmail] = useState('')
  const [inviteRole, setInviteRole] = useState<Role>('Agent')
  const [inviteManager, setInviteManager] = useState('')
  const [selectedMember, setSelectedMember] = useState<TeamMember | null>(null)
  const [inviteError, setInviteError] = useState('')
  const [busyId, setBusyId] = useState<string | null>(null)
  const tree = hierarchyOf(members)
  const me = members.find((member) => sameId(member.id, currentUserId))
  const myTeam = role === 'Manager' ? tree.teams.find((team) => sameId(team.manager.id, currentUserId)) : undefined
  const setManager = async (agent: TeamMember, manager: TeamMember | null) => {
    setBusyId(String(agent.id))
    await onSetManager(agent, manager)
    setBusyId(null)
  }

  const card = (member: TeamMember, actions?: React.ReactNode) => (
    <section className="team-card" key={member.id} data-member={member.name}>
      <div className="team-card-head">
        <Avatar name={member.name} size="lg" src={member.avatarUrl} />
        <span className={`status ${member.active ? 'active' : ''}`}>{member.active ? 'Active' : 'Inactive'}</span>
      </div>
      <h2>{member.name}</h2>
      <span className="role-pill">{member.role}</span>
      <div className="language-list">
        {member.languages.map((l) => (
          <span key={l}>{l}</span>
        ))}
      </div>
      <div className="team-stats">
        <div>
          <strong>{member.openLeads}</strong>
          <span>Open leads</span>
        </div>
        <div>
          <strong>{openTasks.get(String(member.id)) ?? 0}</strong>
          <span>Open tasks</span>
        </div>
      </div>
      {actions}
      <button className="outline-btn" onClick={() => setSelectedMember(member)}>
        View profile <Icon name="arrow" size={14} />
      </button>
    </section>
  )
  /** Admins move an agent to any manager (or none). */
  const managerSelect = (agent: TeamMember) => (
    <label className="team-manager-select">
      <span>Works under</span>
      <select
        aria-label={`Manager for ${agent.name}`}
        value={String(tree.teams.find((team) => team.agents.includes(agent))?.manager.id ?? '')}
        disabled={busyId === String(agent.id)}
        onChange={(event) =>
          void setManager(agent, tree.teams.find((team) => String(team.manager.id) === event.target.value)?.manager ?? null)
        }
      >
        <option value="">No manager</option>
        {tree.teams.map((team) => (
          <option key={team.manager.id} value={String(team.manager.id)}>
            {team.manager.name}
          </option>
        ))}
      </select>
    </label>
  )
  const teamAction = (agent: TeamMember, label: string, manager: TeamMember | null) => (
    <button
      className="team-move-btn"
      disabled={busyId === String(agent.id)}
      onClick={() => {
        if (!manager && !window.confirm(`Remove ${agent.name} from your team? Their leads stay with you.`)) return
        void setManager(agent, manager)
      }}
    >
      {label}
    </button>
  )

  return (
    <>
      <PageHeader title="Team" description="Manage your brokerage team and lead capacity.">
        {role === 'Admin' && (
          <button className="primary-btn" onClick={() => setInviteOpen(true)}>
            <Icon name="plus" /> Add user
          </button>
        )}
      </PageHeader>
      {role === 'Admin' && (
        <>
          <TeamSection title="Admin" note="Above every team. Admins don’t own leads.">
            {tree.admins.map((member) => card(member))}
          </TeamSection>
          {tree.teams.map((team) => (
            <TeamSection
              key={team.manager.id}
              title={`${team.manager.name}’s team`}
              note={`Manager and ${team.agents.length} agent${team.agents.length === 1 ? '' : 's'}`}
            >
              {card(team.manager)}
              {team.agents.map((agent) => card(agent, managerSelect(agent)))}
            </TeamSection>
          ))}
          <TeamSection
            title="Not under a manager"
            note="Agents who can’t see any leads until they join a manager’s team. New sign-ups start here."
          >
            {tree.unmanaged.length === 0 && <EmptyState title="Every agent works under a manager" />}
            {tree.unmanaged.map((agent) => card(agent, managerSelect(agent)))}
          </TeamSection>
        </>
      )}
      {role === 'Manager' && (
        <>
          <TeamSection
            title="Your team"
            note="You choose who works under you. An agent works under one manager at a time."
          >
            {me && card(me)}
            {myTeam?.agents.map((agent) => card(agent, teamAction(agent, 'Remove from my team', null)))}
          </TeamSection>
          <TeamSection title="Agents without a manager" note="Add one to your team to give them leads.">
            {tree.unmanaged.length === 0 && <EmptyState title="No agents are waiting for a manager" />}
            {tree.unmanaged.map((agent) => card(agent, me ? teamAction(agent, 'Add to my team', me) : null))}
          </TeamSection>
        </>
      )}
      {role === 'Agent' && <div className="team-grid">{members.map((member) => card(member))}</div>}
      {inviteOpen && (
        <>
          <button
            className="modal-scrim"
            onClick={() => setInviteOpen(false)}
            aria-label="Close invite"
          />
          <section className="desktop-modal" role="dialog" aria-modal="true">
            <div className="desktop-modal-head">
              <div>
                <span>TEAM ACCESS</span>
                <h2>Add staff member</h2>
              </div>
              <button onClick={() => setInviteOpen(false)}>
                <Icon name="x" />
              </button>
            </div>
            <div className="desktop-modal-body">
              <label>
                Full name
                <input
                  autoFocus
                  value={inviteName}
                  onChange={(event) => setInviteName(event.target.value)}
                  placeholder="Staff member name"
                />
              </label>
              <label>
                Work email
                <input
                  type="email"
                  value={inviteEmail}
                  onChange={(event) => setInviteEmail(event.target.value)}
                  placeholder="name@svishrealty.com"
                />
              </label>
              <label>
                Role
                <select
                  value={inviteRole}
                  onChange={(event) => setInviteRole(event.target.value as Role)}
                >
                  <option>Agent</option>
                  <option>Manager</option>
                  <option>Admin</option>
                </select>
              </label>
              {inviteRole === 'Agent' && (
                <label>
                  Works under
                  <select value={inviteManager} onChange={(event) => setInviteManager(event.target.value)}>
                    <option value="">No manager yet</option>
                    {tree.teams.map((team) => (
                      <option key={team.manager.id} value={String(team.manager.id)}>
                        {team.manager.name}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {inviteRole === 'Manager' && <p className="text-[length:calc(11px*var(--text-scale))] text-[var(--muted)]">A new manager starts with a team of their own.</p>}
            </div>
            <div className="desktop-modal-footer">
              {inviteError && (
                <p role="alert" className="mr-auto text-[length:calc(11px*var(--text-scale))] font-medium text-[var(--red-text)]">
                  {inviteError}
                </p>
              )}
              <button className="outline-btn" onClick={() => setInviteOpen(false)}>
                Cancel
              </button>
              <button
                className="primary-btn"
                onClick={async () => {
                  if (!inviteName.trim()) return setInviteError('Enter the staff member’s name.')
                  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(inviteEmail.trim())) {
                    return setInviteError('Enter a valid email address.')
                  }
                  const error = await onAddUser(
                    inviteName.trim(),
                    inviteEmail.trim(),
                    inviteRole,
                    inviteRole === 'Agent' && inviteManager ? inviteManager : null,
                  )
                  if (error) return setInviteError(error)
                  setInviteError('')
                  setInviteName('')
                  setInviteEmail('')
                  setInviteOpen(false)
                }}
              >
                Create user
              </button>
            </div>
          </section>
        </>
      )}
      {selectedMember && (
        <>
          <button
            className="modal-scrim"
            onClick={() => setSelectedMember(null)}
            aria-label="Close profile"
          />
          <section className="desktop-modal team-profile-modal" role="dialog" aria-modal="true">
            <div className="desktop-modal-head">
              <div>
                <span>TEAM PROFILE</span>
                <h2>{selectedMember.name}</h2>
              </div>
              <button onClick={() => setSelectedMember(null)}>
                <Icon name="x" />
              </button>
            </div>
            <div className="team-profile-body">
              {role === 'Admin' || sameId(selectedMember.id, currentUserId) ? (
                <ProfilePhotoEditor
                  memberId={selectedMember.id}
                  name={selectedMember.name}
                  avatarUrl={selectedMember.avatarUrl}
                  avatarClassName="avatar avatar-lg"
                  onChange={(avatarUrl) => {
                    setSelectedMember({ ...selectedMember, avatarUrl })
                    onAvatarChanged(selectedMember.id, avatarUrl)
                  }}
                />
              ) : (
                <Avatar name={selectedMember.name} size="lg" src={selectedMember.avatarUrl} />
              )}
              <div>
                <span>Email</span>
                <strong>{selectedMember.email}</strong>
              </div>
              <div>
                <span>Languages</span>
                <strong>{selectedMember.languages.join(', ')}</strong>
              </div>
              <div>
                <span>Open leads</span>
                <strong>{selectedMember.openLeads}</strong>
              </div>
              <label>
                Role
                <select
                  value={selectedMember.role}
                  disabled={role !== 'Admin'}
                  onChange={(event) =>
                    setSelectedMember({
                      ...selectedMember,
                      role: event.target.value as Role,
                    })
                  }
                >
                  <option>Agent</option>
                  <option>Manager</option>
                  <option>Admin</option>
                </select>
              </label>
              <label className="profile-active-row">
                <span>Active account</span>
                <input
                  type="checkbox"
                  checked={selectedMember.active}
                  disabled={role !== 'Admin'}
                  onChange={(event) =>
                    setSelectedMember({ ...selectedMember, active: event.target.checked })
                  }
                />
              </label>
              {role === 'Admin' && !sameId(selectedMember.id, currentUserId) && (
                <SignOutEverywhere memberId={selectedMember.id} name={selectedMember.name} className="outline-btn" />
              )}
            </div>
            <div className="desktop-modal-footer">
              <button className="outline-btn" onClick={() => setSelectedMember(null)}>
                Close
              </button>
              {role === 'Admin' && (
                <button
                  className="primary-btn"
                  onClick={() => {
                    onUpdateMember(selectedMember)
                    setSelectedMember(null)
                  }}
                >
                  Save profile
                </button>
              )}
            </div>
          </section>
        </>
      )}
    </>
  )
}

/** One level of the hierarchy on the Team page. */
function TeamSection({ title, note, children }: { title: string; note: string; children: React.ReactNode }) {
  return (
    <section className="team-section" aria-label={title}>
      <div className="team-section-head">
        <h2>{title}</h2>
        <p>{note}</p>
      </div>
      <div className="team-grid">{children}</div>
    </section>
  )
}

function SettingsPage({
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

export default function App({
  initialSession,
  initialData,
  initialMfa = null,
  demoLoginEnabled = false,
  firebaseEnabled = false,
}: {
  initialSession: AppSession | null
  initialData: CRMInitialData | null
  /** An admin who signed in but hasn't given their two-step code yet. */
  initialMfa?: MfaPending | null
  demoLoginEnabled?: boolean
  firebaseEnabled?: boolean
}) {
  const [session, setSession] = useState<AppSession | null>(initialSession)
  const [mfaPending, setMfaPending] = useState<MfaPending | null>(initialMfa)
  const [teamMembers, setTeamMembers] = useState<TeamMember[]>(initialData?.teamMembers ?? [])
  const [leads, setLeads] = useState<Lead[]>(initialData?.leads ?? [])
  const [tasks, setTasks] = useState<TaskItem[]>(() => regroupTasks(initialData?.tasks ?? []))
  const [activityDaily, setActivityDaily] = useState(initialData?.activityDaily ?? [])
  const [properties, setProperties] = useState<PropertyItem[]>(initialData?.properties ?? [])
  const [viewings, setViewings] = useState<ViewingItem[]>(initialData?.viewings ?? [])
  const [templates, setTemplates] = useState<TemplateItem[]>(initialData?.templates ?? [])
  const [teams, setTeams] = useState<TeamItem[]>(initialData?.teams ?? [])
  const [deals, setDeals] = useState<DealItem[]>(initialData?.deals ?? [])
  const [stageRules, setStageRules] = useState<StageRuleSettings>(initialData?.stageRules ?? DEFAULT_STAGE_RULES)
  const [stageHistory, setStageHistory] = useState<StageChange[]>(initialData?.stageHistory ?? [])
  const [targets, setTargets] = useState<TargetItem[]>(initialData?.targets ?? [])
  /** Won/lost leads older than the window, left on the server (Leads → Older closed). */
  const [olderClosed, setOlderClosed] = useState(initialData?.olderClosedLeads ?? 0)
  /** Notes in which colleagues mentioned this person (for the bell). */
  const [mentions, setMentions] = useState<MentionItem[]>(initialData?.mentions ?? [])
  const [followUpSequence, setFollowUpSequence] = useState<FollowUpSequence | null>(initialData?.followUpSequence ?? null)
  /** When the data on screen was last loaded from the server ("Updated 2 min ago"). */
  const [lastSynced, setLastSynced] = useState(() => Date.now())
  /** Settings opened on a tab from a link (e.g. Security from a new sign-in alert). */
  const [settingsOpen, setSettingsOpen] = useState<{ tab: string; sessionId?: string | null; at: number } | null>(null)
  const [page, setPage] = useState<Page>('dashboard')
  const [leadsTab, setLeadsTab] = useState('All')
  const [collapsed, setCollapsed] = useState(false)
  const [mobileOpen, setMobileOpen] = useState(false)
  const [selectedId, setSelectedId] = useState<string | number | null>(null)
  const [drawer, setDrawer] = useState(false)
  const [drawerLead, setDrawerLead] = useState<Lead | null>(null)
  const [desktopNotice, setDesktopNotice] = useState('')
  const [isMobile, setIsMobile] = useState(false)
  const [readIds, setReadIds] = useState<Set<string>>(new Set())
  const [deletedIds, setDeletedIds] = useState<Set<string>>(new Set())
  const [clock, setClock] = useState(0)
  const [pendingChanges, setPendingChanges] = useState(0)
  const [online, setOnline] = useState(true)
  /** A lead or screen to open, from a tapped notification. */
  const [openTarget, setOpenTarget] = useState<(OpenTarget & { at: number }) | null>(null)
  const noticeTimer = useRef<number | undefined>(undefined)

  const role: Role = session?.role ?? 'Agent'
  const userKey = session ? String(session.id) : ''

  // Demo logins apply the automatic stage rules in the browser, to the leads shown here.
  useEffect(() => {
    if (session?.demo) syncDemoData(leads, viewings)
  }, [session, leads, viewings])

  useEffect(() => {
    const query = window.matchMedia('(max-width: 767px)')
    document.documentElement.dataset.desktopTheme =
      localStorage.getItem('svish-desktop-theme')?.toLowerCase() || 'system'
    const update = () => setIsMobile(query.matches)
    update()
    query.addEventListener('change', update)
    return () => query.removeEventListener('change', update)
  }, [])

  // Read/unread state for notifications is remembered per person on this device.
  useEffect(() => {
    setReadIds(userKey ? readAlertIds(userKey) : new Set())
    setDeletedIds(userKey ? deletedAlertIds(userKey) : new Set())
  }, [userKey])

  const showNotice = useCallback((message: string) => {
    setDesktopNotice(message)
    window.clearTimeout(noticeTimer.current)
    noticeTimer.current = window.setTimeout(() => setDesktopNotice(''), 3000)
  }, [])

  /** Reloads everything from the server (not for demo sessions). */
  const refresh = useCallback(async () => {
    if (!session || session.demo) return false
    // Offline (or the server restarting): keep showing what we have.
    const result = await refreshCRMDataAction().catch(() => null)
    if (!result?.ok) return false
    setLeads(result.data.leads)
    setTasks(regroupTasks(result.data.tasks))
    setTeamMembers(result.data.teamMembers)
    setActivityDaily(result.data.activityDaily)
    setProperties(result.data.properties)
    setViewings(result.data.viewings)
    setTemplates(result.data.templates)
    setTeams(result.data.teams)
    setDeals(result.data.deals)
    setStageRules(result.data.stageRules)
    setStageHistory(result.data.stageHistory)
    setTargets(result.data.targets)
    setOlderClosed(result.data.olderClosedLeads)
    setMentions(result.data.mentions)
    setFollowUpSequence(result.data.followUpSequence)
    setLastSynced(Date.now())
    return true
  }, [session])

  // Changes made offline wait on this device and are sent when the connection is back.
  useEffect(() => {
    setQueueOwner(session && !session.demo ? String(session.id) : '')
    setPendingChanges(readQueue().length)
    if (!session || session.demo) return
    let syncing = false
    const sync = async () => {
      setOnline(navigator.onLine)
      if (syncing || !navigator.onLine || readQueue().length === 0) return
      syncing = true
      const result = await syncOfflineQueue()
      syncing = false
      if (result.synced) {
        showNotice(`${result.synced} change${result.synced === 1 ? '' : 's'} made offline ${result.synced === 1 ? 'was' : 'were'} saved`)
        void refresh()
      }
      if (result.failed.length) showNotice(`Not saved: ${result.failed.join('; ')}`)
    }
    const update = () => setPendingChanges(readQueue().length)
    const offline = () => setOnline(false)
    window.addEventListener(QUEUE_EVENT, update)
    window.addEventListener('online', sync)
    window.addEventListener('offline', offline)
    void sync()
    return () => {
      window.removeEventListener(QUEUE_EVENT, update)
      window.removeEventListener('online', sync)
      window.removeEventListener('offline', offline)
    }
  }, [session, refresh, showNotice])

  // The installed app opens without a connection (production builds only).
  useEffect(() => {
    if (session && !session.demo) registerServiceWorker()
  }, [session])

  // Push notifications: keep this device linked to whoever is signed in, and open
  // the lead or screen a tapped notification points to.
  const sessionKey = session && !session.demo ? String(session.id) : ''
  useEffect(() => {
    if (!sessionKey) return
    void refreshPushSubscription()
    const fromUrl = parseOpenTarget(window.location.href)
    if (fromUrl) {
      setOpenTarget({ ...fromUrl, at: Date.now() })
      window.history.replaceState(null, '', '/')
    }
    const onMessage = async (event: MessageEvent) => {
      if (event.data?.type !== 'svish-open' || typeof event.data.url !== 'string') return
      const target = parseOpenTarget(event.data.url)
      if (!target) return
      // A brand-new lead may not be on screen yet.
      await refresh()
      setOpenTarget({ ...target, at: Date.now() })
    }
    navigator.serviceWorker?.addEventListener('message', onMessage)
    return () => navigator.serviceWorker?.removeEventListener('message', onMessage)
  }, [sessionKey, refresh])

  useEffect(() => {
    if (!openTarget || isMobile) return
    if (openTarget.leadId) setSelectedId(openTarget.leadId)
    else if (openTarget.security) {
      setPage('settings')
      setSelectedId(null)
      setSettingsOpen({ tab: 'Security', sessionId: openTarget.security.sessionId, at: Date.now() })
    } else if (openTarget.page) {
      setPage(openTarget.page)
      setSelectedId(null)
    }
    setOpenTarget(null)
  }, [openTarget, isMobile])

  // Shortcuts from the installed app's icon (manifest "shortcuts"): /?open=…
  // The phone layout handles its own; this is the desktop app.
  useEffect(() => {
    if (!session || window.matchMedia('(max-width: 767px)').matches) return
    const params = new URLSearchParams(window.location.search)
    const open = params.get('open')
    // Security links (new sign-in alerts) are opened by the notification handler above.
    if (!open || open === 'security') return
    params.delete('open')
    const rest = params.toString()
    window.history.replaceState(null, '', `${window.location.pathname}${rest ? `?${rest}` : ''}`)
    setSelectedId(null)
    if (open === 'add-lead') {
      setDrawerLead(null)
      setDrawer(true)
    } else setPage(open === 'tasks' ? 'tasks' : open === 'log-call' ? 'leads' : 'dashboard')
  }, [session])

  // Keep data fresh: when the app comes back into view, and every minute while open.
  useEffect(() => {
    if (!session || session.demo) return
    const onVisible = () => {
      if (document.visibilityState === 'visible') void refresh()
    }
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('focus', onVisible)
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void refresh()
    }, 60_000)
    return () => {
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('focus', onVisible)
      window.clearInterval(timer)
    }
  }, [session, refresh])

  // Re-sort tasks and reminders as time passes (e.g. a task becoming overdue).
  useEffect(() => {
    const timer = window.setInterval(() => {
      setTasks((items) => regroupTasks(items))
      setClock((value) => value + 1)
    }, 60_000)
    return () => window.clearInterval(timer)
  }, [])

  // Demo agents only see their own sample leads and tasks (real data is filtered by the server).
  const visibleLeads = useMemo(
    () =>
      session?.demo && role === 'Agent' ? leads.filter((lead) => sameId(lead.agentId, session.id)) : leads,
    [leads, role, session],
  )
  const visibleTasks = useMemo(
    () =>
      session?.demo && role === 'Agent' ? tasks.filter((task) => sameId(task.assigneeId, session.id)) : tasks,
    [tasks, role, session],
  )
  // Demo agents only see viewings of their own leads (real data is filtered by the server).
  const visibleViewings = useMemo(
    () =>
      session?.demo && role === 'Agent'
        ? viewings.filter((v) => visibleLeads.some((lead) => sameId(lead.id, v.leadId)))
        : viewings,
    [viewings, visibleLeads, role, session],
  )
  // Demo agents only see deals on their own leads (real data is filtered by the server).
  const visibleDeals = useMemo(
    () =>
      session?.demo && role === 'Agent'
        ? deals.filter((deal) => visibleLeads.some((lead) => sameId(lead.id, deal.leadId)))
        : deals,
    [deals, visibleLeads, role, session],
  )
  const selected = selectedId != null ? (visibleLeads.find((lead) => sameId(lead.id, selectedId)) ?? null) : null

  /**
   * Makes sure a lead is in the screen's list: older closed leads are not loaded
   * up front, so one opened from a deal, task or the Older closed tab is fetched.
   */
  const ensureLead = useCallback(
    async (target: Lead | string | number) => {
      const id = typeof target === 'object' ? target.id : target
      if (leads.some((lead) => sameId(lead.id, id))) return true
      if (typeof target === 'object') {
        setLeads((items) => (items.some((item) => sameId(item.id, id)) ? items : [...items, target]))
        return true
      }
      const result = await loadLeadAction(String(id))
      if (!result.ok) return false
      setLeads((items) => (items.some((item) => sameId(item.id, result.data.id)) ? items : [...items, result.data]))
      return true
    },
    [leads],
  )
  // A lead opened by id that isn't loaded yet (an older closed one): fetch it.
  useEffect(() => {
    if (selectedId == null || !session || leads.some((lead) => sameId(lead.id, selectedId))) return
    let live = true
    void ensureLead(selectedId).then((found) => {
      if (live && !found) {
        showNotice('This lead is no longer available to you')
        setSelectedId(null)
      }
    })
    return () => {
      live = false
    }
  }, [selectedId, session, leads, ensureLead])
  const openTaskCount = visibleTasks.filter(
    (task) => !task.done && (task.group === 'Overdue' || task.group === 'Today'),
  ).length
  const myAvatar = session ? avatarOf(teamMembers, session.id) : null
  const alerts = useMemo(
    () =>
      buildAlerts(visibleLeads, visibleTasks, new Date(), visibleViewings, visibleDeals, mentions).filter(
        (alert) => !deletedIds.has(alert.id),
      ),
    // `clock` re-evaluates reminders every minute.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [visibleLeads, visibleTasks, visibleViewings, visibleDeals, mentions, role, clock, deletedIds],
  )
  /** Deletes a notification (swiped away) for this person on this device. */
  const deleteAlert = (id: string) => {
    setDeletedIds((current) => {
      const next = new Set(current)
      next.add(id)
      if (userKey) saveDeletedAlertIds(userKey, next)
      return next
    })
  }
  const markRead = (ids: string[]) => {
    setReadIds((current) => {
      const next = new Set(current)
      for (const id of ids) next.add(id)
      if (userKey) saveReadAlertIds(userKey, next)
      return next
    })
  }

  /**
   * Saves a lead and shows the saved version; resolves true when it worked. A
   * change to a lead already on screen shows at once and is put back if saving fails.
   */
  const persistLead = async (next: Lead, successMessage: string) => {
    const before = leads.find((item) => sameId(item.id, next.id))
    if (before) setLeads((items) => items.map((item) => (sameId(item.id, next.id) ? next : item)))
    const result = await saveLeadAction({ ...next, teamId: next.teamId ?? session?.teamId ?? null })
    if (!result.ok) {
      if (before) setLeads((items) => items.map((item) => (sameId(item.id, next.id) ? before : item)))
      showNotice(result.error)
      return false
    }
    const saved = result.data
    setLeads((items) =>
      items.some((item) => sameId(item.id, next.id))
        ? items.map((item) => (sameId(item.id, next.id) ? saved : item))
        : [saved, ...items],
    )
    if (sameId(selectedId, next.id)) setSelectedId(saved.id)
    showNotice(successMessage)
    return true
  }
  /** After "Move all overdue to tomorrow": the moved tasks and follow-ups, as saved. */
  const applyMoved = (moved: { tasks: Array<{ id: string; dueAt: string }>; leads: Lead[] }) => {
    setTasks((items) =>
      regroupTasks(
        items.map((task) => {
          const change = moved.tasks.find((item) => sameId(item.id, task.id))
          return change ? { ...task, dueAt: change.dueAt, due: formatDateTime(change.dueAt) } : task
        }),
      ),
    )
    setLeads((items) => items.map((lead) => moved.leads.find((item) => sameId(item.id, lead.id)) ?? lead))
  }
  /** Updates a lead on screen after the server already changed it (e.g. an activity moved its follow-up). */
  const updateLeadLocally = (next: Lead) =>
    setLeads((items) => items.map((item) => (sameId(item.id, next.id) ? next : item)))

  /** Shared props for the deal screens (desktop pages and lead cards). */
  /** Demo only: a lead with a live deal is Won; one whose deals are all gone goes back to Negotiation. */
  const syncDemoLeadStage = (leadId: string, leadDeals: DealItem[]) => {
    const live = leadDeals.some((item) => item.stage !== 'cancelled')
    setLeads((items) =>
      items.map((item) =>
        !sameId(item.id, leadId)
          ? item
          : live
            ? { ...item, stage: 'Won', lostReason: null }
            : item.stage === 'Won'
              ? { ...item, stage: 'Negotiation' }
              : item,
      ),
    )
  }
  const dealProps: DealsShared = {
    deals: visibleDeals,
    setDeals,
    leads: visibleLeads,
    properties,
    members: teamMembers,
    role,
    onDealSaved: ({ deal, lead, property }) => {
      if (lead) updateLeadLocally(lead)
      else if (session?.demo) {
        // Demo data has no server: mirror its rule (a live deal wins the lead).
        const others = deals.filter((item) => item.id !== deal.id && item.leadId === deal.leadId)
        syncDemoLeadStage(deal.leadId, [...others, deal])
      }
      if (property) setProperties((items) => items.map((item) => (item.id === property.id ? { ...item, status: property.status } : item)))
    },
    onDealDeleted: (deal, lead) => {
      if (lead) updateLeadLocally(lead)
      else if (session?.demo) syncDemoLeadStage(deal.leadId, deals.filter((item) => item.id !== deal.id && item.leadId === deal.leadId))
    },
    onOpenLead: (id) => setSelectedId(id),
    notify: showNotice,
  }

  const persistBulk = async (
    ids: Array<string | number>,
    change: { agent?: TeamMember; stage?: Stage },
  ) => {
    const targets = leads.filter((lead) => ids.some((id) => sameId(id, lead.id)))
    const results = await Promise.all(
      targets.map((lead) => {
        let next = lead
        if (change.agent) next = withAgent(next, change.agent)
        if (change.stage) next = { ...next, stage: change.stage }
        return saveLeadAction(next)
      }),
    )
    const savedById = new Map<string, Lead>()
    results.forEach((result, index) => {
      if (result.ok) savedById.set(String(targets[index].id), result.data)
    })
    setLeads((items) => items.map((item) => savedById.get(String(item.id)) ?? item))
    const failed = targets.length - savedById.size
    const what =
      change.stage ? `moved to ${change.stage}` : `assigned to ${change.agent?.name}`
    showNotice(
      failed === 0
        ? `${savedById.size} lead${savedById.size === 1 ? '' : 's'} ${what}`
        : `${savedById.size} saved, ${failed} could not be updated`,
    )
  }

  /** Archives the leads ticked on the Leads page. */
  const archiveMany = async (ids: Array<string | number>) => {
    const result = await archiveLeadsAction(ids.map(String))
    if (!result.ok) return showNotice(result.error)
    const done = new Set(result.data)
    setLeads((items) => items.filter((item) => !done.has(String(item.id))))
    setTasks((items) =>
      items.map((task) => (task.leadId != null && done.has(String(task.leadId)) ? { ...task, lead: 'General', leadId: null } : task)),
    )
    const skipped = ids.length - done.size
    showNotice(`${done.size} lead${done.size === 1 ? '' : 's'} archived${skipped ? ` · ${skipped} could not be archived` : ''}`)
  }

  const removeArchived = (lead: Lead) => {
    setLeads((items) => items.filter((item) => !sameId(item.id, lead.id)))
    setTasks((items) => items.map((task) => (sameId(task.leadId, lead.id) ? { ...task, lead: 'General', leadId: null } : task)))
    setSelectedId(null)
    showNotice(`${lead.name} archived`)
  }

  /** An archived lead brought back: show it again, then (real accounts) reload its tasks and viewings. */
  const restoreLead = (lead: Lead) => {
    setLeads((items) => [lead, ...items.filter((item) => !sameId(item.id, lead.id))])
    showNotice(`${lead.name} restored`)
    if (!session?.demo) void refresh()
  }

  /** After merging a duplicate into `lead`: show the result, then (real accounts) reload from the server. */
  const onLeadsMerged = (lead: Lead, duplicateId: Lead['id']) => {
    const moved = <T extends { leadId?: string | number | null }>(item: T) => sameId(item.leadId, duplicateId)
    setLeads((items) => items.filter((item) => !sameId(item.id, duplicateId)).map((item) => (sameId(item.id, lead.id) ? lead : item)))
    setTasks((items) => regroupTasks(items.map((task) => (moved(task) ? { ...task, leadId: lead.id, lead: lead.name } : task))))
    setViewings((items) => items.map((v) => (moved(v) ? { ...v, leadId: String(lead.id), leadName: lead.name } : v)))
    setDeals((items) => items.map((deal) => (moved(deal) ? { ...deal, leadId: String(lead.id), leadName: lead.name } : deal)))
    setStageHistory((items) => items.filter((change) => !sameId(change.leadId, duplicateId)))
    showNotice(`Duplicate merged into ${lead.name}`)
    if (!session?.demo) void refresh()
  }

  /** Adds a staff member; resolves to an error message, or null on success. */
  const addTeamUser = async (name: string, email: string, userRole: Role, managerId: string | number | null) => {
    const result = await addStaffAction(name, email, userRole, managerId)
    if (!result.ok) {
      showNotice(result.error)
      return result.error
    }
    setTeamMembers((items) => [...items, result.data])
    showNotice(`${name} added · they can now sign in with ${email}`)
    return null
  }
  /** Shows a new (or removed) profile picture everywhere at once. */
  const changeAvatar = (memberId: string | number, avatarUrl: string | null) =>
    setTeamMembers((items) => items.map((item) => (sameId(item.id, memberId) ? { ...item, avatarUrl } : item)))

  /** Puts an agent under a manager (or none); their clients are handed over on the server. */
  const setAgentManager = async (agent: TeamMember, manager: TeamMember | null) => {
    const result = await setAgentManagerAction(agent.id, manager?.id ?? null)
    if (!result.ok) return showNotice(result.error)
    setTeamMembers((items) => items.map((item) => (sameId(item.id, agent.id) ? { ...item, ...result.data } : item)))
    if (session?.demo) {
      // Demo: clients stay with the old manager, as on the server.
      const oldManager = hierarchyOf(teamMembers).teams.find((team) => team.agents.some((a) => sameId(a.id, agent.id)))?.manager
      if (oldManager) {
        setLeads((items) =>
          items.map((lead) => (sameId(lead.agentId, agent.id) ? { ...lead, agentId: oldManager.id, agent: oldManager.name } : lead)),
        )
      }
    } else await refresh()
    showNotice(manager ? `${agent.name} now works under ${manager.name}` : `${agent.name} no longer works under a manager`)
  }

  const updateTeamMember = async (member: TeamMember) => {
    const result = await updateStaffAction(member.id, member.role, member.active)
    if (!result.ok) {
      showNotice(result.error)
      return
    }
    setTeamMembers((items) =>
      items.map((item) => (sameId(item.id, member.id) ? { ...item, ...result.data } : item)),
    )
    showNotice(`${member.name}’s access updated`)
  }

  /** Shows the CRM for a signed-in staff account. */
  const startSession = (data: CRMInitialData & { session: AppSession }) => {
    setDemoMode(false)
    setSession(data.session)
    setTeamMembers(data.teamMembers)
    setLeads(data.leads)
    setTasks(regroupTasks(data.tasks))
    setActivityDaily(data.activityDaily)
    setProperties(data.properties)
    setViewings(data.viewings)
    setTemplates(data.templates)
    setTeams(data.teams)
    setDeals(data.deals)
    setStageRules(data.stageRules)
    setStageHistory(data.stageHistory)
    setTargets(data.targets)
    setOlderClosed(data.olderClosedLeads)
    setMentions(data.mentions)
    setFollowUpSequence(data.followUpSequence)
    setLastSynced(Date.now())
    setPage('dashboard')
    setSelectedId(null)
  }
  /** Signs in to the sample-data demo (browser only). */
  const demoLogin = (demoRole: Role) => {
    const member = team.find((item) => item.role === demoRole && item.active)
    if (!member) return
    const sampleLeads = demoLeads()
    setDemoMode(true, member.name)
    setSession({ id: member.id, name: member.name, email: member.email, role: member.role, teamId: null, demo: true })
    // As on the server: a manager sees their own team and the agents nobody manages.
    const tree = hierarchyOf(team)
    setTeamMembers(
      demoRole === 'Manager'
        ? team.filter((item) => sameId(item.teamId, member.teamId) || tree.unmanaged.includes(item))
        : team,
    )
    setLeads(sampleLeads)
    setTasks(demoTasks(sampleLeads))
    setActivityDaily([])
    const sampleProperties = demoProperties()
    setProperties(sampleProperties)
    setViewings(demoViewings(sampleLeads, sampleProperties))
    const sampleDeals = demoDeals(sampleLeads, sampleProperties)
    seedDemoDeals(sampleDeals)
    setDeals(sampleDeals)
    setTemplates(DEFAULT_TEMPLATES)
    setStageRules(resetDemoStageRules())
    setStageHistory(demoStageHistory(sampleLeads))
    setTargets(demoTargets(team, monthKey()))
    setOlderClosed(0)
    setMentions([])
    setFollowUpSequence(demoFollowUpSequence())
    setLastSynced(Date.now())
    setTeams(
      tree.teams.map(({ manager }) => ({ id: String(manager.teamId), name: `${manager.name}’s team`, assignmentMode: 'off' })),
    )
    setPage('dashboard')
    setSelectedId(null)
  }
  const logout = async () => {
    const waiting = readQueue().length
    if (
      waiting &&
      !window.confirm(
        `${waiting} change${waiting === 1 ? '' : 's'} made offline ${waiting === 1 ? 'has' : 'have'} not been saved yet. Sign out and discard ${waiting === 1 ? 'it' : 'them'}?`,
      )
    ) {
      return
    }
    clearQueue()
    setQueueOwner('')
    // Don't leave this person's client list on the device.
    void clearOfflineCopies()
    if (session?.demo) setDemoMode(false)
    else {
      // Stop this person's notifications on this device.
      await disablePush().catch(() => undefined)
      await fetch('/api/app-auth/logout', { method: 'POST' }).catch(() => undefined)
    }
    setSession(null)
    setLeads([])
    setTasks([])
    setTeamMembers([])
    setProperties([])
    setViewings([])
    setDeals([])
    setSelectedId(null)
    setPage('dashboard')
  }
  const openAddLead = () => {
    setDrawerLead(null)
    setDrawer(true)
  }
  const navigate = (next: Page, tab?: string) => {
    setPage(next)
    setSelectedId(null)
    if (tab) setLeadsTab(tab)
  }

  if (!session && mfaPending) {
    return (
      <TwoStepSignIn
        pending={mfaPending}
        onSignedIn={(data) => {
          setMfaPending(null)
          startSession(data)
        }}
        onCancel={() => {
          setMfaPending(null)
          void fetch('/api/app-auth/logout', { method: 'POST' }).catch(() => undefined)
        }}
      />
    )
  }
  if (!session) {
    /** Turns a verified Firebase ID token into an app session. */
    const exchangeToken = async (idToken: string): Promise<LoginFeedback> => {
      const response = await fetch('/api/app-auth/session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken }),
      })
      const result = (await response.json()) as SignInResult
      if (!result.ok) return result.pending ? { info: result.error } : { error: result.error }
      if ('mfa' in result) setMfaPending({ step: result.mfa, name: result.name })
      else startSession(result.data)
      return null
    }
    const asFeedback = (error: unknown, fallback: string): LoginFeedback => ({
      error: error instanceof Error ? error.message : fallback,
    })
    return (
      <Login
        onDemoLogin={demoLoginEnabled ? demoLogin : undefined}
        onLogin={
          firebaseEnabled
            ? async (email, password) => {
                try {
                  const result = await signInWithEmail(email, password)
                  if ('unverified' in result) {
                    return {
                      info: 'Please verify your email first. We’ve sent a new verification link to your inbox.',
                    }
                  }
                  return await exchangeToken(result.idToken)
                } catch (error) {
                  return asFeedback(error, 'Sign-in failed.')
                }
              }
            : undefined
        }
        onSignUp={
          firebaseEnabled
            ? async (name, email, password) => {
                try {
                  await signUpWithEmail(name, email, password)
                  return {
                    info: 'Account created. Check your inbox to verify your email, then sign in. An administrator will approve your access.',
                  }
                } catch (error) {
                  return asFeedback(error, 'The account could not be created.')
                }
              }
            : undefined
        }
        onResetPassword={
          firebaseEnabled
            ? async (email) => {
                try {
                  await sendPasswordReset(email)
                  return { info: 'If an account exists for this email, a reset link is on its way.' }
                } catch (error) {
                  return asFeedback(error, 'The reset email could not be sent.')
                }
              }
            : undefined
        }
        onGoogleLogin={
          firebaseEnabled
            ? async () => {
                try {
                  const idToken = await signInWithGoogle()
                  if (!idToken) return null // window closed
                  return await exchangeToken(idToken)
                } catch (error) {
                  return asFeedback(error, 'Google sign-in failed.')
                }
              }
            : undefined
        }
      />
    )
  }
  if (isMobile) {
    return (
      <MobileApp
        leads={visibleLeads}
        tasks={visibleTasks}
        setTasks={setTasks}
        role={role}
        userId={session.id}
        userName={session.name}
        userEmail={session.email}
        avatarUrl={myAvatar}
        onAvatarChanged={changeAvatar}
        teamMembers={teamMembers}
        activityDaily={activityDaily}
        alerts={alerts}
        readIds={readIds}
        onReadAlerts={markRead}
        onDeleteAlert={deleteAlert}
        onAddUser={addTeamUser}
        onUpdateTeamMember={updateTeamMember}
        onSetManager={setAgentManager}
        onPersistLead={persistLead}
        onLocalLeadUpdate={updateLeadLocally}
        onArchived={removeArchived}
        onRefresh={refresh}
        onLogout={logout}
        properties={properties}
        setProperties={setProperties}
        viewings={visibleViewings}
        setViewings={setViewings}
        templates={templates}
        setTemplates={setTemplates}
        teams={teams}
        setTeams={setTeams}
        stageRules={stageRules}
        onStageRulesSaved={setStageRules}
        stageHistory={stageHistory}
        targets={targets}
        onTargetsSaved={setTargets}
        onLeadsMerged={onLeadsMerged}
        followUpSequence={followUpSequence}
        lastSynced={lastSynced}
        onMoved={applyMoved}
        onLeadRestored={restoreLead}
        olderClosed={olderClosed}
        onEnsureLead={ensureLead}
        dealProps={dealProps}
        pendingChanges={pendingChanges}
        demo={Boolean(session.demo)}
        openTarget={openTarget}
        onOpenTargetHandled={() => setOpenTarget(null)}
      />
    )
  }
  return (
    <div className="app-shell">
      <Sidebar
        page={page}
        setPage={(p) => navigate(p)}
        role={role}
        userId={session.id}
        userName={session.name}
        userEmail={session.email}
        avatarUrl={myAvatar}
        onAvatarChanged={changeAvatar}
        taskCount={openTaskCount}
        onLogout={logout}
        collapsed={collapsed}
        setCollapsed={setCollapsed}
        mobileOpen={mobileOpen}
        setMobileOpen={setMobileOpen}
      />
      <div className={`app-main ${collapsed ? 'wide' : ''}`}>
        <Topbar
          role={role}
          userName={session.name}
          avatarUrl={myAvatar}
          setMobileOpen={setMobileOpen}
          alerts={alerts}
          readIds={readIds}
          onRead={markRead}
          onDelete={deleteAlert}
          onOpenAlert={(alert) => {
            if (alert.leadId != null) setSelectedId(alert.leadId)
          }}
        />
        {(!online || pendingChanges > 0) && !session.demo && (
          <p role="status" className="mx-6 mt-3 rounded-md bg-[var(--tone-amber-bg)] px-3 py-2 text-xs text-[var(--tone-amber-fg)]">
            {!online ? 'You’re offline. Calls, notes and task ticks are kept on this device. ' : ''}
            {pendingChanges > 0
              ? `${pendingChanges} change${pendingChanges === 1 ? '' : 's'} waiting to sync.`
              : 'Other changes need a connection.'}
          </p>
        )}
        {session.demo && (
          <p className="mx-6 mt-3 rounded-md bg-[var(--tone-amber-bg)] px-3 py-2 text-xs text-[var(--tone-amber-fg)]">
            Demo mode · sample data only, nothing is saved. Sign in with your account for real data.
          </p>
        )}
        <main className="content">
          {selected ? (
            <LeadDetail
              key={String(selected.id)}
              lead={selected}
              role={role}
              agents={teamMembers}
              tasks={visibleTasks}
              setTasks={setTasks}
              currentUserId={session.id}
              onBack={() => setSelectedId(null)}
              onEdit={() => {
                setDrawerLead(selected)
                setDrawer(true)
              }}
              onSaveLead={persistLead}
              onLocalUpdate={updateLeadLocally}
              onArchived={removeArchived}
              notify={showNotice}
              properties={properties}
              viewings={visibleViewings}
              setViewings={setViewings}
              templates={templates}
              userName={session.name}
              dealProps={dealProps}
              allLeads={visibleLeads}
              onLeadsMerged={onLeadsMerged}
              followUpSequence={followUpSequence}
            />
          ) : (
            <>
              {page === 'dashboard' && (
                <Dashboard
                  role={role}
                  userName={session.name}
                  leads={visibleLeads}
                  viewings={visibleViewings}
                  agents={teamMembers}
                  onOpenLead={(lead) => setSelectedId(lead.id)}
                  onNavigate={navigate}
                  onAddLead={openAddLead}
                  targetsPanel={
                    <TargetsPanel
                      members={teamMembers}
                      targets={targets}
                      deals={visibleDeals}
                      viewings={visibleViewings}
                      role={role}
                      currentUserId={session.id}
                      teamId={teamMembers.find((member) => sameId(member.id, session.id))?.teamId ?? session.teamId}
                      onSaved={(saved) => {
                        setTargets(saved)
                        showNotice('Targets saved')
                      }}
                    />
                  }
                />
              )}
              {page === 'leads' && (
                <LeadsPage
                  leads={visibleLeads}
                  viewings={visibleViewings}
                  role={role}
                  currentUserId={session.id}
                  agents={teamMembers}
                  initialTab={leadsTab}
                  onOpen={(lead) => {
                    // Older closed leads come from the server page: keep the one opened.
                    void ensureLead(lead)
                    setSelectedId(lead.id)
                  }}
                  onAdd={openAddLead}
                  onBulk={persistBulk}
                  onImported={(message) => {
                    showNotice(message)
                    void refresh()
                  }}
                  onRestored={restoreLead}
                  onBulkArchive={archiveMany}
                  olderClosed={olderClosed}
                />
              )}
              {page === 'pipeline' && (
                <PipelinePage
                  leads={visibleLeads}
                  agents={teamMembers}
                  role={role}
                  onOpen={(lead) => setSelectedId(lead.id)}
                  onAdd={openAddLead}
                  onMove={(lead, stage) => {
                    if (stage === 'Lost' || stage === 'Won') return
                    void persistLead({ ...lead, stage }, `Moved ${lead.name} to ${stage}`)
                  }}
                  dealProps={dealProps}
                />
              )}
              {page === 'properties' && (
                <>
                  <PageHeader title="Properties" description="Your inventory, matched to the right leads." />
                  <PropertiesView
                    properties={properties}
                    setProperties={setProperties}
                    leads={visibleLeads}
                    role={role}
                    userId={session.id}
                    userName={session.name}
                    userEmail={session.email}
                    templates={templates}
                    onOpenLead={(id) => setSelectedId(id)}
                    notify={showNotice}
                  />
                </>
              )}
              {page === 'deals' && (
                <>
                  <PageHeader title="Deals" description="Reservations to completion, with commission and client payments." />
                  <DealsView {...dealProps} />
                </>
              )}
              {page === 'reports' && (
                <>
                  <PageHeader title="Reports" description="Where business comes from, and how fast the team responds." />
                  <ReportsView
                    leads={visibleLeads}
                    viewings={visibleViewings}
                    deals={visibleDeals}
                    activityDaily={activityDaily}
                    role={role}
                    stageHistory={stageHistory}
                    olderClosed={olderClosed}
                  />
                </>
              )}
              {page === 'tasks' && (
                <TasksPage
                  tasks={visibleTasks}
                  setTasks={setTasks}
                  leads={visibleLeads}
                  currentUserId={session.id}
                  onMoved={applyMoved}
                  notify={showNotice}
                  onOpenLead={(leadId) => {
                    if (visibleLeads.some((lead) => sameId(lead.id, leadId))) setSelectedId(leadId)
                    else showNotice('This task is not linked to a lead you can open')
                  }}
                />
              )}
              {page === 'team' && role !== 'Agent' && (
                <TeamPage
                  role={role}
                  currentUserId={session.id}
                  onAvatarChanged={changeAvatar}
                  members={teamMembers}
                  openTasks={openTasksByAssignee(tasks)}
                  onAddUser={addTeamUser}
                  onUpdateMember={updateTeamMember}
                  onSetManager={setAgentManager}
                />
              )}
              {page === 'settings' && (
                <SettingsPage
                  userEmail={session.email}
                  demo={Boolean(session.demo)}
                  role={role}
                  templates={templates}
                  onTemplatesSaved={setTemplates}
                  teams={teams}
                  onTeamsChanged={setTeams}
                  stageRules={stageRules}
                  onStageRulesSaved={setStageRules}
                  open={settingsOpen}
                />
              )}
            </>
          )}
        </main>
      </div>
      {drawer && (
        <LeadDrawer
          key={drawerLead ? String(drawerLead.id) : 'new'}
          role={role}
          currentUser={{ id: session.id, name: session.name }}
          agents={teamMembers}
          lead={drawerLead ?? undefined}
          onClose={() => setDrawer(false)}
          onOpenLead={(id) => setSelectedId(id)}
          onSave={async (lead) => {
            const result = await saveLeadAction({ ...lead, teamId: lead.teamId ?? session.teamId })
            if (!result.ok) return result.error
            const saved = result.data
            setLeads((items) =>
              items.some((item) => sameId(item.id, lead.id))
                ? items.map((item) => (sameId(item.id, lead.id) ? saved : item))
                : [saved, ...items],
            )
            setDrawer(false)
            setDrawerLead(null)
            showNotice(drawerLead ? 'Lead information updated' : `${saved.name} added`)
            return null
          }}
        />
      )}
      {desktopNotice && (
        <div className="desktop-toast" role="status">
          {desktopNotice}
        </div>
      )}
    </div>
  )
}
