'use client'

import Image from 'next/image'
import { useEffect, useMemo, useState } from 'react'
import {
  addStaffAction,
  deleteTaskAction,
  saveActivityAction,
  saveLeadAction,
  savePrivateNoteAction,
  saveTaskAction,
  setDemoMode,
  setTaskStatusAction,
  updateStaffAction,
  updateTaskAction,
  uploadProtectedDocumentAction,
} from '@/lib/crm-actions'
import type { AppSession, CRMInitialData } from '@/lib/crm-data'
import { askSvish, type AskSvishMessage } from '@/lib/ask-svish-client'
import { Icon } from './Icon'
import {
  dateKey,
  DueDateTimePicker,
  dueFromISO,
  dueToISO,
  type DueValue,
  formatDueLabel,
  groupForDue,
} from './DueDateTimePicker'
import ThemeSwitch from './ThemeSwitch'
import {
  sendPasswordReset,
  signInWithEmail,
  signInWithGoogle,
  signUpWithEmail,
} from '@/lib/firebase-client'
import { countryByIso, countryByName } from '../data/countries'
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
  initialLeads,
  initialTasks,
  Lead,
  Role,
  sources,
  Stage,
  stageColors,
  TaskItem,
  team,
  type TeamMember,
} from '../data/mockData'

type Page = 'dashboard' | 'leads' | 'pipeline' | 'tasks' | 'team' | 'settings' | 'more'

/** Response from the sign-in API route. */
type SignInResult =
  | { ok: false; error: string; pending?: boolean; unverified?: boolean }
  | { ok: true; data: CRMInitialData & { session: AppSession } }
/** What a login-screen handler reports back: an error, a notice, or nothing (success/cancel). */
type LoginFeedback = { error?: string; info?: string } | null
type InterestedProperty = {
  id: number
  name: string
  detail: string
  price: string
}

/** Sample property shown on a lead until properties are added for it. */
const defaultInterestedProperties: InterestedProperty[] = [
  {
    id: 1,
    name: 'Marina Vista · Tower 2',
    detail: '2 BR · 1,148 sq ft · Emaar',
    price: 'AED 2,480,000',
  },
]

const money = (value: number, currency = 'AED') =>
  new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 }).format(value) +
  ` ${currency}`

const toAED = (value: number, currency: Lead['currency']) =>
  currency === 'AED' ? value : Math.round(value / (currency === 'INR' ? 22.6 : 89.4))

function BudgetValue({ lead, compact = false }: { lead: Lead; compact?: boolean }) {
  return (
    <span className={`budget-value ${compact ? 'compact' : ''}`}>
      <strong>{money(lead.budget, lead.currency)}</strong>
      {lead.currency !== 'AED' && (
        <small>≈ {money(toAED(lead.budget, lead.currency), 'AED')}</small>
      )}
    </span>
  )
}

function AgentPicker({
  value,
  agents,
  onChange,
  id,
}: {
  value: string
  agents: typeof team
  onChange: (agent: string) => void
  id: string
}) {
  const sortedAgents = agents
    .filter((member) => member.role === 'Agent' && member.active)
    .sort((a, b) => a.name.localeCompare(b.name))
  return (
    <div className="agent-picker">
      <Icon name="search" size={15} />
      <input
        list={id}
        value={value === 'Unassigned' ? '' : value}
        onChange={(event) => onChange(event.target.value || 'Unassigned')}
        placeholder="Search agents by name"
        aria-label="Search and reassign agent"
      />
      <datalist id={id}>
        {sortedAgents.map((member) => (
          <option value={member.name} key={member.id} />
        ))}
      </datalist>
      {value !== 'Unassigned' && (
        <button type="button" onClick={() => onChange('Unassigned')}>
          Revoke
        </button>
      )}
    </div>
  )
}

function Avatar({ name, size = 'md' }: { name: string; size?: 'sm' | 'md' | 'lg' }) {
  const initials = name
    .split(' ')
    .map((part) => part[0])
    .slice(0, 2)
    .join('')
  return <span className={`avatar avatar-${size}`}>{initials}</span>
}

function Badge({ stage }: { stage: Stage }) {
  return (
    <span
      className="stage-badge"
      style={{ color: stageColors[stage], background: `${stageColors[stage]}14` }}
    >
      <i style={{ background: stageColors[stage] }} />
      {stage}
    </span>
  )
}

function Brand({ compact = false }: { compact?: boolean }) {
  return (
    <div className={`brand ${compact ? 'brand-compact' : ''}`}>
      <Image
        src="/svish-realty-logo.png"
        alt="Svish Realty"
        width={300}
        height={112}
        priority
        unoptimized
      />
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
            <Brand />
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
            <p className="mt-3 rounded-md bg-emerald-50 px-3 py-2 text-xs text-emerald-800">{info}</p>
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
              <div className="mt-4 flex items-center gap-3 text-[10px] text-[#8d95a2]">
                <span className="h-px flex-1 bg-[#e3e6eb]" />
                or
                <span className="h-px flex-1 bg-[#e3e6eb]" />
              </div>
              <button
                type="button"
                className="mt-4 flex h-[46px] w-full items-center justify-center gap-3 rounded-[7px] border border-[#dadce0] bg-white text-[13px] font-medium text-[#3c4043] transition-colors hover:bg-[#f8f9fa] disabled:opacity-60"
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
              <div className="flex items-center gap-3 text-[9px] font-semibold tracking-[0.12em] text-[#8d95a2]">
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
                    <span className="text-[9px] font-medium text-[#8d95a2]">{option.access}</span>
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
  userName,
  userEmail,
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
  userName: string
  userEmail: string
  taskCount: number
  onLogout: () => void
  collapsed: boolean
  setCollapsed: (v: boolean) => void
  mobileOpen: boolean
  setMobileOpen: (v: boolean) => void
}) {
  const [accountOpen, setAccountOpen] = useState(false)
  const nav: Array<[Page, string, string]> = [
    ['dashboard', 'Dashboard', 'grid'],
    ['leads', 'Leads', 'users'],
    ['pipeline', 'Pipeline', 'pipeline'],
    ['tasks', 'Tasks', 'check'],
    ...(role !== 'Agent' ? [['team', 'Team', 'briefcase'] as [Page, string, string]] : []),
    ...(role === 'Admin' ? [['settings', 'Settings', 'settings'] as [Page, string, string]] : []),
    ['more', 'More', 'more'],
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
          <Brand compact={collapsed} />
          <button className="collapse-btn" onClick={() => setCollapsed(!collapsed)}>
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
              {id === 'tasks' && <em>{taskCount}</em>}
            </button>
          ))}
        </nav>
        <div className="sidebar-help">
          <div className="help-icon">?</div>
          <div>
            <strong>Need help?</strong>
            <span>View the team guide</span>
          </div>
        </div>
        <div className="sidebar-user">
          <Avatar name={userName} />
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
                <Avatar name={userName} />
                <span>
                  <strong>{userName}</strong>
                  <small>{userEmail}</small>
                </span>
              </div>
              <button onClick={onLogout}>
                <Icon name="logout" /> Log out
              </button>
            </div>
          )}
        </div>
      </aside>
    </>
  )
}

function Topbar({
  role,
  userName,
  setMobileOpen,
}: {
  role: Role
  userName: string
  setMobileOpen: (v: boolean) => void
}) {
  const [notificationsOpen, setNotificationsOpen] = useState(false)
  const [notifications, setNotifications] = useState([
    {
      id: 1,
      title: 'Follow-up due',
      detail: 'Call Aarav Malhotra before 2:30 PM',
      time: '12 min ago',
      read: false,
    },
    {
      id: 2,
      title: 'Viewing confirmed',
      detail: 'Marina Gate viewing confirmed for 4:00 PM',
      time: '1 hr ago',
      read: false,
    },
    {
      id: 3,
      title: 'Lead assigned',
      detail: 'Ishaan Patel was assigned to your team',
      time: 'Yesterday',
      read: false,
    },
    {
      id: 4,
      title: 'Task completed',
      detail: 'Payment plan comparison was completed',
      time: 'Yesterday',
      read: true,
    },
  ])
  return (
    <header className="topbar">
      <button className="mobile-menu" onClick={() => setMobileOpen(true)}>
        <Icon name="menu" />
      </button>
      <div className="topbar-actions">
        <ThemeSwitch />
        <button
          className="icon-btn notification"
          onClick={() => setNotificationsOpen(!notificationsOpen)}
          aria-expanded={notificationsOpen}
        >
          <Icon name="bell" />
          {notifications.some((item) => !item.read) && <i />}
        </button>
        {notificationsOpen && (
          <section className="desktop-notifications">
            <header>
              <div>
                <h2>Notifications</h2>
                <span>{notifications.filter((item) => !item.read).length} unread</span>
              </div>
              <button
                onClick={() =>
                  setNotifications(notifications.map((item) => ({ ...item, read: true })))
                }
              >
                Mark all read
              </button>
            </header>
            {notifications.slice(0, 4).map((item) => (
              <button
                className={item.read ? '' : 'unread'}
                onClick={() =>
                  setNotifications(
                    notifications.map((entry) =>
                      entry.id === item.id ? { ...entry, read: true } : entry,
                    ),
                  )
                }
                key={item.id}
              >
                <span>
                  <Icon name="bell" />
                </span>
                <div>
                  <strong>{item.title}</strong>
                  <p>{item.detail}</p>
                  <small>{item.time}</small>
                </div>
              </button>
            ))}
          </section>
        )}
        <div className="top-avatar">
          <Avatar name={userName} />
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

function Dashboard({
  role,
  userName,
  leads,
  agents,
  onOpenLead,
  onAssign,
}: {
  role: Role
  userName: string
  leads: Lead[]
  agents: typeof team
  onOpenLead: (lead: Lead) => void
  onAssign: (lead: Lead, agent: string) => void
}) {
  const [greeting, setGreeting] = useState('Hello')
  useEffect(() => {
    const updateGreeting = () => {
      const hour = new Date().getHours()
      setGreeting(hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening')
    }
    updateGreeting()
    const timer = window.setInterval(updateGreeting, 60_000)
    return () => window.clearInterval(timer)
  }, [])
  const followups = leads.filter((l) => l.nextFollowUp.startsWith('Today')).slice(0, 4)
  const sourceCounts = sources.map((source) => ({
    source,
    count: leads.filter((l) => l.source === source).length,
  }))
  const maxSource = Math.max(...sourceCounts.map((s) => s.count))
  const agentCounts = agents
    .filter((m) => m.role === 'Agent')
    .map((m) => ({ ...m, count: leads.filter((l) => l.agent === m.name).length }))
  const stageCounts = (Object.keys(stageColors) as Stage[])
    .filter((s) => s !== 'Lost')
    .map((stage) => ({ stage, count: leads.filter((l) => l.stage === stage).length }))
  return (
    <>
      <PageHeader
        title={`${greeting}, ${userName.split(' ')[0]}`}
        description="Here’s what needs your attention today."
      >
        <button className="date-btn">
          <Icon name="calendar" /> May 20 – May 26
        </button>
      </PageHeader>
      <div className="stat-grid">
        {[
          ['New leads this week', '18', '+12%', 'users', 'navy'],
          ['Follow-ups due today', '7', '2 overdue', 'phone', 'red'],
          ['Viewings this week', '9', '3 today', 'calendar', 'gold'],
          ['Deals in progress', '6', 'AED 18.4M', 'briefcase', 'green'],
        ].map(([label, value, note, icon, color]) => (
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
      <div className="dashboard-grid">
        <section className="panel followups-panel">
          <div className="panel-head">
            <div>
              <h2>Follow-ups due today</h2>
              <p>Stay on top of your client conversations.</p>
            </div>
            <button className="text-btn">
              View all <Icon name="arrow" size={15} />
            </button>
          </div>
          <div className="followup-list">
            {followups.map((lead) => (
              <button className="followup-row" key={lead.id} onClick={() => onOpenLead(lead)}>
                <Avatar name={lead.name} />
                <div className="followup-person">
                  <strong>{lead.name}</strong>
                  <span>{lead.phone}</span>
                </div>
                <Badge stage={lead.stage} />
                <div className="followup-time">
                  <span>{lead.nextFollowUp.replace('Today, ', '')}</span>
                  {lead.overdue && <em>OVERDUE</em>}
                </div>
                <div className="quick-actions">
                  <a href={`tel:${lead.phone}`} onClick={(e) => e.stopPropagation()}>
                    <Icon name="phone" size={16} />
                  </a>
                  <a
                    className="whatsapp"
                    href={`https://wa.me/${lead.phone.replace(/\D/g, '')}`}
                    target="_blank"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <Icon name="message" size={16} />
                  </a>
                </div>
              </button>
            ))}
          </div>
        </section>
        <section className="panel source-panel">
          <div className="panel-head">
            <div>
              <h2>Leads by source</h2>
              <p>Last 30 days</p>
            </div>
            <button className="icon-btn">
              <Icon name="more" />
            </button>
          </div>
          <div className="source-chart">
            {sourceCounts.map((item, i) => (
              <div className="source-bar" key={item.source}>
                <div>
                  <span>{item.source}</span>
                  <strong>{item.count}</strong>
                </div>
                <div className="bar-track">
                  <i
                    style={{
                      width: `${(item.count / maxSource) * 100}%`,
                      background: i === 0 ? '#0F1F3D' : i === 1 ? '#B8923A' : '#AAB3C2',
                    }}
                  />
                </div>
              </div>
            ))}
          </div>
          <div className="chart-total">
            <strong>{leads.length}</strong>
            <span>Total leads</span>
            <em>+8.2%</em>
          </div>
        </section>
        <section className="panel pipeline-snapshot">
          <div className="panel-head">
            <div>
              <h2>Pipeline snapshot</h2>
              <p>Live overview across all active leads.</p>
            </div>
            <button className="text-btn">
              Open pipeline <Icon name="arrow" size={15} />
            </button>
          </div>
          <div className="pipeline-bar">
            {stageCounts.map((s) => (
              <i key={s.stage} style={{ flex: s.count || 1, background: stageColors[s.stage] }} />
            ))}
          </div>
          <div className="pipeline-legend">
            {stageCounts.map((s) => (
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
                <p>Open lead distribution</p>
              </div>
              <button className="text-btn">View team</button>
            </div>
            {agentCounts.map((agent) => (
              <div className="agent-row" key={agent.id}>
                <Avatar name={agent.name} />
                <div>
                  <strong>{agent.name}</strong>
                  <span>{agent.languages.slice(0, 2).join(' · ')}</span>
                </div>
                <div className="agent-meter">
                  <i style={{ width: `${agent.count * 11}%` }} />
                </div>
                <b>{agent.count}</b>
              </div>
            ))}
          </section>
        )}
        {role !== 'Agent' && (
          <section className="panel unassigned-panel">
            <div className="panel-head">
              <div>
                <h2>Unassigned leads</h2>
                <p>Waiting for an owner</p>
              </div>
              <span className="count-pill">
                {leads.filter((l) => l.agent === 'Unassigned').length}
              </span>
            </div>
            {leads
              .filter((l) => l.agent === 'Unassigned')
              .map((lead) => (
                <div className="unassigned-row" key={lead.id}>
                  <span className="flag">{lead.flag}</span>
                  <div>
                    <strong>{lead.name}</strong>
                    <span>
                      {lead.source} · {money(lead.budget, lead.currency)}
                    </span>
                  </div>
                  <select
                    className="inline-agent-select"
                    value={lead.agent}
                    onChange={(event) => onAssign(lead, event.target.value)}
                  >
                    <option>Unassigned</option>
                    {agents
                      .filter((member) => member.role === 'Agent' && member.active)
                      .map((member) => (
                        <option key={member.id}>{member.name}</option>
                      ))}
                  </select>
                </div>
              ))}
          </section>
        )}
      </div>
    </>
  )
}

function LeadsPage({
  leads,
  role,
  currentUserName,
  agents,
  onOpen,
  onAdd,
}: {
  leads: Lead[]
  role: Role
  currentUserName: string
  agents: typeof team
  onOpen: (l: Lead) => void
  onAdd: () => void
}) {
  const [tab, setTab] = useState('All')
  const [query, setQuery] = useState('')
  const [stage, setStage] = useState('All stages')
  const activeAgents = agents.filter((member) => member.role === 'Agent' && member.active)
  const shown = leads.filter((l) => {
    const matchesTab =
      tab === 'All' ||
      (tab === 'My leads' && l.agent === currentUserName) ||
      (tab === 'Unassigned' && l.agent === 'Unassigned') ||
      (tab === 'Overdue follow-up' && l.overdue)
    return (
      matchesTab &&
      (l.name.toLowerCase().includes(query.toLowerCase()) || l.phone.includes(query)) &&
      (stage === 'All stages' || l.stage === stage)
    )
  })
  return (
    <>
      <PageHeader
        title="Leads"
        description={`${leads.length} leads · ${leads.filter((l) => l.overdue).length} need attention`}
      >
        <button className="outline-btn">
          <Icon name="upload" /> Import CSV
        </button>
        <button className="primary-btn" onClick={onAdd}>
          <Icon name="plus" /> Add lead
        </button>
      </PageHeader>
      <section className="panel leads-panel">
        <div className="saved-tabs">
          {[
            'All',
            'My leads',
            ...(role !== 'Agent' ? ['Unassigned'] : []),
            'Overdue follow-up',
          ].map((t) => (
            <button key={t} className={tab === t ? 'active' : ''} onClick={() => setTab(t)}>
              {t}
              <span>
                {t === 'All'
                  ? leads.length
                  : t === 'My leads'
                    ? leads.filter((l) => l.agent === currentUserName).length
                    : t === 'Unassigned'
                      ? leads.filter((l) => l.agent === 'Unassigned').length
                      : leads.filter((l) => l.overdue).length}
              </span>
            </button>
          ))}
        </div>
        <div className="filterbar">
          <div className="search-box">
            <Icon name="search" />
            <input
              placeholder="Search by name or phone..."
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
          <select value={stage} onChange={(e) => setStage(e.target.value)}>
            <option>All stages</option>
            {Object.keys(stageColors).map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
          <select>
            <option>All sources</option>
            {sources.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </div>
        {role !== 'Agent' && (
          <div className="bulkbar">
            <span>Select leads to bulk assign or change stage</span>
            <select
              className="bulk-agent-select"
              defaultValue={activeAgents[0]?.name ?? 'Unassigned'}
            >
              <option>Unassigned</option>
              {activeAgents.map((member) => (
                <option key={member.id}>{member.name}</option>
              ))}
            </select>
            <button>Assign</button>
            <button>Change stage</button>
          </div>
        )}
        <div className="table-wrap">
          <table className="leads-table">
            <thead>
              <tr>
                {role !== 'Agent' && (
                  <th>
                    <input type="checkbox" />
                  </th>
                )}
                <th>NAME</th>
                <th>PHONE</th>
                <th>SOURCE</th>
                <th>STAGE</th>
                <th>BUDGET</th>
                <th>PURPOSE</th>
                <th>ASSIGNED AGENT</th>
                <th>NEXT FOLLOW-UP</th>
                <th>LAST CONTACTED</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {shown.slice(0, 10).map((lead) => (
                <tr key={lead.id} onClick={() => onOpen(lead)}>
                  {role !== 'Agent' && (
                    <td onClick={(e) => e.stopPropagation()}>
                      <input type="checkbox" />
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
                      {lead.agent !== 'Unassigned' && <Avatar name={lead.agent} size="sm" />}
                      <span>{lead.agent}</span>
                    </div>
                  </td>
                  <td>
                    <span className={lead.overdue ? 'due overdue' : 'due'}>
                      {lead.overdue && <i />}
                      {lead.nextFollowUp}
                    </span>
                  </td>
                  <td className="muted">{lead.lastContacted}</td>
                  <td>
                    <Icon name="more" />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="mobile-lead-list">
          {shown.slice(0, 10).map((lead) => (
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
                <Icon name="calendar" size={14} /> {lead.nextFollowUp}
              </div>
            </button>
          ))}
        </div>
        <div className="pagination">
          <span>
            Showing 1–{Math.min(10, shown.length)} of {shown.length} leads
          </span>
          <div>
            <button disabled>Previous</button>
            <button className="active">1</button>
            <button>2</button>
            <button>3</button>
            <button>Next</button>
          </div>
        </div>
      </section>
    </>
  )
}

function LeadDrawer({
  lead,
  role,
  currentUserName,
  agents,
  onClose,
  onSave,
}: {
  lead?: Lead
  role: Role
  currentUserName: string
  agents: typeof team
  onClose: () => void
  onSave: (lead: Lead) => void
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
  const [email, setEmail] = useState(lead?.email ?? '')
  const [nationality, setNationality] = useState(lead?.nationality ?? 'Indian')
  const [language, setLanguage] = useState(lead?.language ?? 'English')
  const [purpose, setPurpose] = useState<Lead['purpose']>(lead?.purpose ?? 'Investment')
  const [financing, setFinancing] = useState(lead?.financing ?? 'Unknown')
  const [goldenVisa, setGoldenVisa] = useState(lead?.goldenVisa ?? false)
  const [budget, setBudget] = useState(String(lead?.budget ?? ''))
  const [currency, setCurrency] = useState<Lead['currency']>(lead?.currency ?? 'AED')
  const [bedrooms, setBedrooms] = useState(lead?.bedrooms ?? '1 BR')
  const [selectedAreas, setSelectedAreas] = useState<string[]>(lead ? [lead.area] : [])
  const [source, setSource] = useState(lead?.source ?? 'Bayut')
  const [sourceDetail, setSourceDetail] = useState(lead?.sourceDetail ?? '')
  const [agent, setAgent] = useState(
    role === 'Agent' ? currentUserName : (lead?.agent ?? 'Unassigned'),
  )
  const save = () => {
    if (!name.trim() || !phone.trim() || !budget) return
    const seed = lead ?? initialLeads[0]
    const flag =
      nationality === 'Indian'
        ? '🇮🇳'
        : nationality === 'Sri Lankan'
          ? '🇱🇰'
          : nationality === 'British'
            ? '🇬🇧'
            : nationality === 'Russian'
              ? '🇷🇺'
              : '🇦🇪'
    onSave({
      ...seed,
      // A new lead starts fresh rather than inheriting the template lead's status.
      ...(lead
        ? {}
        : {
            stage: 'New' as Stage,
            nextFollowUp: 'Not scheduled',
            nextFollowUpISO: null,
            lastContacted: 'Just now',
            overdue: false,
          }),
      id: lead?.id ?? Date.now(),
      name: name.trim(),
      phone: `${countryCode} ${phone.trim()}`,
      email,
      nationality,
      flag,
      residence,
      language,
      purpose,
      financing,
      goldenVisa,
      budget: Number(budget),
      currency,
      bedrooms,
      area: selectedAreas[0] ?? lead?.area ?? 'Dubai Marina',
      source,
      sourceDetail,
      agent,
    })
  }
  return (
    <>
      <button className="drawer-scrim" onClick={onClose} />
      <aside className="drawer">
        <div className="drawer-head">
          <div>
            <span>{lead ? 'EDIT CONTACT' : 'NEW CONTACT'}</span>
            <h2>{lead ? lead.name : 'Add a new lead'}</h2>
          </div>
          <button onClick={onClose}>
            <Icon name="x" />
          </button>
        </div>
        <div className="drawer-body">
          <FormSection title="Contact" note="How can we reach them?">
            <div className="field full">
              <label>Full name</label>
              <input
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
                  value={phone}
                  onChange={(event) => setPhone(event.target.value)}
                />
              </div>
            </div>
            <div className="field full">
              <label>WhatsApp number</label>
              <input placeholder={`${countryCode || '+971'} 00000 00000`} />
              <label className="check-label">
                <input type="checkbox" defaultChecked /> Same as phone number
              </label>
            </div>
            <div className="field full">
              <label>Email address</label>
              <input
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
              <select value={nationality} onChange={(event) => setNationality(event.target.value)}>
                <option>Indian</option>
                <option>Sri Lankan</option>
                <option>British</option>
                <option>Russian</option>
                <option>Emirati</option>
              </select>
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
              <label>Preferred language</label>
              <select value={language} onChange={(event) => setLanguage(event.target.value)}>
                <option>English</option>
                <option>Hindi</option>
                <option>Sinhala</option>
                <option>Tamil</option>
                <option>Russian</option>
              </select>
            </div>
            <div className="field">
              <label>Timezone</label>
              <select>
                <option>GST (Dubai)</option>
                <option>IST (India)</option>
                <option>SLST (Sri Lanka)</option>
              </select>
            </div>
          </FormSection>
          <FormSection title="Requirements" note="What are they looking for?">
            <div className="field full">
              <label>Purpose</label>
              <div className="segmented">
                {(['Investment', 'End-use', 'Both'] as Lead['purpose'][]).map((option) => (
                  <button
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
              <label>Financing</label>
              <select value={financing} onChange={(event) => setFinancing(event.target.value)}>
                <option>Cash</option>
                <option>Mortgage</option>
                <option>Unknown</option>
              </select>
            </div>
            <div className="field toggle-field">
              <label>Golden Visa interest</label>
              <button
                className={`toggle ${goldenVisa ? 'active' : ''}`}
                onClick={() => setGoldenVisa(!goldenVisa)}
              >
                <i />
              </button>
            </div>
            <div className="field">
              <label>Budget min</label>
              <input placeholder="1,000,000" />
            </div>
            <div className="field">
              <label>Budget max</label>
              <input
                type="number"
                value={budget}
                onChange={(event) => setBudget(event.target.value)}
              />
            </div>
            <div className="field">
              <label>Currency</label>
              <select
                value={currency}
                onChange={(event) => setCurrency(event.target.value as Lead['currency'])}
              >
                <option>AED</option>
                <option>USD</option>
                <option>INR</option>
                <option>LKR</option>
                <option>GBP</option>
                <option>EUR</option>
              </select>
            </div>
            <div className="field">
              <label>Bedrooms</label>
              <select value={bedrooms} onChange={(event) => setBedrooms(event.target.value)}>
                <option>Studio</option>
                <option>1 BR</option>
                <option>2 BR</option>
                <option>3 BR</option>
                <option>4 BR</option>
              </select>
            </div>
            <div className="field full">
              <label>Preferred areas</label>
              <div className="tag-picker">
                {areas.map((a) => (
                  <button
                    className={selectedAreas.includes(a) ? 'selected' : ''}
                    onClick={() =>
                      setSelectedAreas((current) =>
                        current.includes(a)
                          ? current.filter((item) => item !== a)
                          : [...current, a],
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
              <label>Lead source</label>
              <select value={source} onChange={(event) => setSource(event.target.value)}>
                {sources.map((s) => (
                  <option key={s}>{s}</option>
                ))}
              </select>
            </div>
            <div className="field">
              <label>Campaign or listing reference</label>
              <input
                value={sourceDetail}
                onChange={(event) => setSourceDetail(event.target.value)}
                placeholder="Optional"
              />
            </div>
            {role !== 'Agent' && (
              <div className="field full">
                <label>Assigned agent</label>
                <AgentPicker
                  id={`drawer-agent-${lead?.id ?? 'new'}`}
                  value={agent}
                  agents={agents}
                  onChange={setAgent}
                />
              </div>
            )}
          </FormSection>
        </div>
        <div className="drawer-footer">
          <button className="outline-btn" onClick={onClose}>
            Cancel
          </button>
          <button className="primary-btn" onClick={save}>
            {lead ? 'Save changes' : 'Add lead'}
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

function LeadDetail({
  lead,
  role,
  agents,
  onBack,
  onStage,
  onAssignment,
  onEdit,
  properties,
  onSaveProperty,
  tasks,
  setTasks,
}: {
  lead: Lead
  role: Role
  agents: typeof team
  onBack: () => void
  onStage: (s: Stage) => void
  onAssignment: (agent: string) => void
  onEdit: () => void
  properties: InterestedProperty[]
  /** Adds the property, or replaces the existing one with the same id. */
  onSaveProperty: (property: InterestedProperty) => void
  tasks: TaskItem[]
  setTasks: React.Dispatch<React.SetStateAction<TaskItem[]>>
}) {
  const [tab, setTab] = useState('Timeline')
  const [activityType, setActivityType] = useState('Note')
  const [activity, setActivity] = useState('')
  const [privateNote, setPrivateNote] = useState('')
  const [noteSaved, setNoteSaved] = useState(false)
  const [noteStatus, setNoteStatus] = useState('')
  const [documentType, setDocumentType] = useState('passport')
  const [documentFile, setDocumentFile] = useState<File | null>(null)
  const [documentStatus, setDocumentStatus] = useState('')
  const [activities, setActivities] = useState([
    {
      type: 'phone',
      title: 'Call completed',
      copy: 'Discussed 2BR options in Dubai Marina. Client prefers a high floor with a sea view.',
      when: 'Today, 10:42 AM',
      by: 'Kavindi Perera',
    },
    {
      type: 'message',
      title: 'WhatsApp message sent',
      copy: 'Shared Marina Gate II brochure and payment plan.',
      when: 'Yesterday, 4:18 PM',
      by: 'Kavindi Perera',
    },
    {
      type: 'pipeline',
      title: 'Stage changed',
      copy: 'Contacted → Qualified',
      when: 'May 18, 2:10 PM',
      by: 'Kavindi Perera',
    },
    {
      type: 'users',
      title: 'Lead assigned',
      copy: 'Assigned to Kavindi Perera',
      when: 'May 17, 9:30 AM',
      by: 'Suhail Sadikeen',
    },
  ])
  const [propertyOpen, setPropertyOpen] = useState(false)
  // null while adding a new property; the property's id while editing one.
  const [editingPropertyId, setEditingPropertyId] = useState<number | null>(null)
  const [propertyName, setPropertyName] = useState('')
  const [propertyDetail, setPropertyDetail] = useState('')
  const [propertyPrice, setPropertyPrice] = useState('')
  const openPropertyEditor = (property: InterestedProperty | null) => {
    setEditingPropertyId(property?.id ?? null)
    setPropertyName(property?.name ?? '')
    setPropertyDetail(property?.detail ?? '')
    setPropertyPrice(property?.price ?? '')
    setPropertyOpen(true)
  }
  const [taskTitle, setTaskTitle] = useState('')
  const [taskDue, setTaskDue] = useState<DueValue>({ date: '', time: '' })
  const [taskError, setTaskError] = useState('')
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
              <span>ID · SV-{String(lead.id).padStart(4, '0')}</span>
            </div>
            <div className="detail-meta">
              <select value={lead.stage} onChange={(e) => onStage(e.target.value as Stage)}>
                {Object.keys(stageColors).map((s) => (
                  <option key={s}>{s}</option>
                ))}
              </select>
              {role === 'Agent' ? (
                <span>
                  <Avatar name={lead.agent} size="sm" /> {lead.agent}
                </span>
              ) : (
                <label className="detail-assignment">
                  <span>Agent access</span>
                  <AgentPicker
                    id={`detail-agent-${lead.id}`}
                    value={lead.agent}
                    agents={agents}
                    onChange={onAssignment}
                  />
                </label>
              )}
              <span>{lead.source}</span>
            </div>
          </div>
        </div>
        <div className="detail-actions">
          <a className="call-btn" href={`tel:${lead.phone}`}>
            <Icon name="phone" /> Call
          </a>
          <a
            className="wa-btn"
            href={`https://wa.me/${lead.phone.replace(/\D/g, '')}`}
            target="_blank"
          >
            <Icon name="message" /> WhatsApp
          </a>
          <label>
            <Icon name="calendar" />
            <span>
              Next follow-up<small>{lead.nextFollowUp}</small>
            </span>
            <input type="date" />
          </label>
        </div>
      </div>
      <div className="detail-grid">
        <div className="detail-left">
          <InfoCard title="Contact information" onEdit={onEdit}>
            <Info label="Phone" value={lead.phone} />
            <Info label="Email" value={lead.email} />
            <Info label="WhatsApp" value={lead.phone} />
          </InfoCard>
          <InfoCard title="Profile" onEdit={onEdit}>
            <Info label="Nationality" value={`${lead.flag} ${lead.nationality}`} />
            <Info label="Country of residence" value={lead.residence} />
            <Info label="Preferred language" value={lead.language} />
            <Info label="Timezone" value="GST · Dubai" />
          </InfoCard>
          <InfoCard title="Requirements" onEdit={onEdit}>
            <Info label="Purpose" value={lead.purpose} />
            <Info
              label="Budget"
              value={`${money(lead.budget, lead.currency)}${
                lead.currency === 'AED'
                  ? ''
                  : ` (≈ ${money(toAED(lead.budget, lead.currency), 'AED')})`
              }`}
            />
            <Info label="Financing" value={lead.financing} />
            <Info label="Bedrooms" value={lead.bedrooms} />
            <Info label="Preferred areas" value={lead.area} />
            <Info label="Golden Visa" value={lead.goldenVisa ? 'Interested' : 'Not specified'} />
          </InfoCard>
          <InfoCard title="Interested properties">
            {properties.map((property) => (
              <div className="property-card" key={property.id}>
                <div className="property-image">SR</div>
                <div className="property-info">
                  <strong>{property.name}</strong>
                  <span>{property.detail}</span>
                  <b>{property.price}</b>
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
            <button className="text-btn" onClick={() => openPropertyEditor(null)}>
              <Icon name="plus" size={14} /> Add property or project
            </button>
          </InfoCard>
          <div className="danger-zone">
            <button>Archive lead</button>
            <button>Mark as lost</button>
          </div>
        </div>
        <section className="panel activity-panel">
          <div className="activity-tabs">
            {['Timeline', 'Tasks', 'Notes', 'Documents'].map((t) => (
              <button className={tab === t ? 'active' : ''} onClick={() => setTab(t)} key={t}>
                {t}
                {t === 'Tasks' && (
                  <span>{tasks.filter((task) => task.lead === lead.name && !task.done).length}</span>
                )}
              </button>
            ))}
          </div>
          {tab === 'Timeline' && (
            <>
              <div className="add-activity">
                <div>
                  <select
                    value={activityType}
                    onChange={(event) => setActivityType(event.target.value)}
                  >
                    <option>Note</option>
                    <option>Call</option>
                    <option>WhatsApp</option>
                    <option>Email</option>
                    <option>Meeting</option>
                    <option>Viewing</option>
                  </select>
                  <input type="datetime-local" />
                </div>
                <textarea
                  placeholder="Add a note or log an activity..."
                  value={activity}
                  onChange={(e) => setActivity(e.target.value)}
                />
                <button
                  className="primary-btn"
                  onClick={async () => {
                    if (!activity.trim()) return
                    const result = await saveActivityAction(lead.id, activityType, activity)
                    if (!result.ok) return
                    setActivities([
                      {
                        type:
                          activityType === 'Call'
                            ? 'phone'
                            : activityType === 'WhatsApp' || activityType === 'Email'
                              ? 'message'
                              : activityType === 'Meeting' || activityType === 'Viewing'
                                ? 'calendar'
                                : 'edit',
                        title: `${activityType} logged`,
                        copy: activity,
                        when: 'Just now',
                        by: 'You',
                      },
                      ...activities,
                    ])
                    setActivity('')
                  }}
                >
                  Add activity
                </button>
              </div>
              <div className="timeline">
                {activities.map((a, i) => (
                  <div className="timeline-item" key={i}>
                    <div className="timeline-icon">
                      <Icon name={a.type} size={16} />
                    </div>
                    <div>
                      <div className="timeline-title">
                        <strong>{a.title}</strong>
                        <span>{a.when}</span>
                      </div>
                      <p>{a.copy}</p>
                      <small>{a.by}</small>
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}
          {tab === 'Tasks' && (
            <div className="tab-content">
              <div className="inline-add !grid-cols-[minmax(0,1fr)_auto_auto] items-start">
                <input
                  placeholder="Add a task..."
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
                        title: taskTitle,
                        lead: lead.name,
                        leadId: lead.id,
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
                <p role="alert" className="-mt-2.5 mb-3 text-[11px] font-medium text-[var(--red)]">
                  {taskError}
                </p>
              )}
              {tasks
                .filter((task) => task.lead === lead.name)
                .slice(0, 6)
                .map((t) => (
                  <label className="detail-task" key={t.id}>
                    <input
                      type="checkbox"
                      checked={t.done}
                      onChange={() => {
                        void setTaskStatusAction(t.id, !t.done)
                        setTasks((items) =>
                          items.map((item) =>
                            item.id === t.id
                              ? {
                                  ...item,
                                  done: !item.done,
                                  group: !item.done ? 'Completed' : 'Upcoming',
                                }
                              : item,
                          ),
                        )
                      }}
                    />
                    <span>
                      <strong>{t.title}</strong>
                      <small>{t.due}</small>
                    </span>
                  </label>
                ))}
            </div>
          )}
          {tab === 'Notes' && (
            <div className="tab-content private-notes">
              <div>
                <Icon name="lock" />
                <span>
                  <strong>Private notes</strong>
                  <small>
                    Only you can read these notes. They are not shared with managers or agents.
                  </small>
                </span>
              </div>
              <textarea
                value={privateNote}
                onChange={(event) => {
                  setPrivateNote(event.target.value)
                  setNoteSaved(false)
                  setNoteStatus('')
                }}
                placeholder="Keep private context, reminders, or personal observations about this lead…"
              />
              <button
                className="primary-btn"
                onClick={async () => {
                  if (!privateNote.trim()) return
                  const result = await savePrivateNoteAction(lead.id, privateNote)
                  if (result.ok) {
                    setNoteSaved(true)
                    setPrivateNote('')
                    setNoteStatus('Saved privately')
                  } else {
                    setNoteStatus(result.error)
                  }
                }}
              >
                {noteSaved ? 'Private note saved' : 'Save private note'}
              </button>
              {noteStatus && <small>{noteStatus}</small>}
            </div>
          )}
          {tab === 'Documents' && (
            <div className="tab-content">
              <div className="document-upload">
                <Icon name="upload" size={30} />
                <h3>Upload client document</h3>
                <p>
                  {role === 'Agent'
                    ? 'Upload only. After upload, this document can only be opened by managers or the admin.'
                    : 'Upload and securely review manager-only client files.'}
                </p>
                <select
                  value={documentType}
                  onChange={(event) => setDocumentType(event.target.value)}
                >
                  <option value="passport">Passport</option>
                  <option value="emirates-id">Emirates ID</option>
                  <option value="visa">Visa</option>
                  <option value="proof-of-funds">Proof of funds</option>
                  <option value="reservation-form">Reservation form</option>
                  <option value="spa">SPA</option>
                  <option value="other">Other</option>
                </select>
                <input
                  type="file"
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
                    const result = await uploadProtectedDocumentAction(formData)
                    setDocumentStatus(result.ok ? 'Uploaded securely' : result.error)
                    if (result.ok) setDocumentFile(null)
                  }}
                >
                  Upload securely
                </button>
                {documentStatus && <small>{documentStatus}</small>}
              </div>
              <p className="privacy-note">
                <Icon name="lock" size={15} /> Manager-only access. Agent uploads cannot be reopened
                after submission.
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
                <h2>{editingPropertyId === null ? 'Add property or project' : 'Edit property or project'}</h2>
              </div>
              <button onClick={() => setPropertyOpen(false)}>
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
            </div>
            <div className="desktop-modal-footer">
              <button className="outline-btn" onClick={() => setPropertyOpen(false)}>
                Cancel
              </button>
              <button
                className="primary-btn"
                onClick={() => {
                  if (!propertyName.trim()) return
                  onSaveProperty({
                    id: editingPropertyId ?? Date.now(),
                    name: propertyName.trim(),
                    detail: propertyDetail.trim() || 'Property details not added',
                    price: propertyPrice.trim() || 'Price on request',
                  })
                  setPropertyOpen(false)
                }}
              >
                {editingPropertyId === null ? 'Add property' : 'Save changes'}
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
  onOpen,
  onAdd,
}: {
  leads: Lead[]
  onOpen: (l: Lead) => void
  onAdd: () => void
}) {
  const stages = (Object.keys(stageColors) as Stage[]).filter((s) => s !== 'Lost')
  const [agent, setAgent] = useState('All agents')
  const [source, setSource] = useState('All sources')
  const filtered = leads.filter(
    (lead) =>
      (agent === 'All agents' || lead.agent === agent) &&
      (source === 'All sources' || lead.source === source),
  )
  return (
    <>
      <PageHeader title="Pipeline" description="Move leads forward and keep every deal visible.">
        <select
          className="header-select"
          value={agent}
          onChange={(event) => setAgent(event.target.value)}
        >
          <option>All agents</option>
          {team
            .filter((m) => m.role === 'Agent')
            .map((m) => (
              <option key={m.id}>{m.name}</option>
            ))}
        </select>
        <select
          className="header-select"
          value={source}
          onChange={(event) => setSource(event.target.value)}
        >
          <option>All sources</option>
          {sources.map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
      </PageHeader>
      <div className="kanban">
        {stages.map((stage) => {
          const list = filtered.filter((l) => l.stage === stage)
          return (
            <section className="kanban-col" key={stage}>
              <div className="kanban-head">
                <div>
                  <i style={{ background: stageColors[stage] }} />
                  <strong>{stage}</strong>
                  <span>{list.length}</span>
                </div>
                <small>
                  {money(
                    list.reduce(
                      (a, l) =>
                        a +
                        (l.currency === 'AED'
                          ? l.budget
                          : l.budget / (l.currency === 'INR' ? 22 : 90)),
                      0,
                    ),
                  )}
                </small>
              </div>
              <div className="kanban-cards">
                {list.map((lead) => (
                  <button
                    draggable
                    className="kanban-card"
                    onClick={() => onOpen(lead)}
                    key={lead.id}
                  >
                    <div className="kanban-card-head">
                      <span className="flag">{lead.flag}</span>
                      {lead.overdue && <span className="overdue-dot">Overdue</span>}
                      <Icon name="more" size={16} />
                    </div>
                    <strong>{lead.name}</strong>
                    <span>{lead.area}</span>
                    <b>{money(lead.budget, lead.currency)}</b>
                    <div>
                      <span className="purpose-tag">{lead.purpose}</span>
                      <Avatar name={lead.agent} size="sm" />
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
    </>
  )
}

function TasksPage({
  tasks,
  setTasks,
  leads,
  onOpenLead,
}: {
  tasks: TaskItem[]
  setTasks: React.Dispatch<React.SetStateAction<TaskItem[]>>
  leads: Lead[]
  onOpenLead: (name: string) => void
}) {
  const [menuId, setMenuId] = useState<string | number | null>(null)
  const [editing, setEditing] = useState<TaskItem | null>(null)
  const [dueValue, setDueValue] = useState<DueValue>({ date: '', time: '' })
  const [taskError, setTaskError] = useState('')
  const [listError, setListError] = useState('')
  const [savingTask, setSavingTask] = useState(false)
  const openEditor = (task: TaskItem) => {
    setEditing(task)
    setDueValue(dueFromISO(task.dueAt))
    setTaskError('')
  }
  const startNew = () => {
    const due = { date: dateKey(new Date()), time: '17:00' }
    openEditor({
      id: Date.now(),
      title: '',
      lead: 'General',
      group: groupForDue(due),
      due: formatDueLabel(due),
      dueAt: dueToISO(due),
      done: false,
    })
    setDueValue(due)
  }
  const changeDue = (next: DueValue) => {
    setDueValue(next)
    if (!editing) return
    setEditing({
      ...editing,
      due: formatDueLabel(next),
      dueAt: next.date ? dueToISO(next) : undefined,
      group: editing.group === 'Completed' ? 'Completed' : groupForDue(next),
    })
  }
  const saveTask = async () => {
    if (!editing) return
    if (!editing.title.trim()) return setTaskError('Enter a task title.')
    const isNew = !tasks.some((item) => item.id === editing.id)
    if (isNew && !dueValue.date) return setTaskError('Pick a due date.')
    let saved = editing
    const leadId = leads.find((lead) => lead.name === editing.lead)?.id ?? null
    setSavingTask(true)
    if (isNew) {
      const result = await saveTaskAction(leadId, editing.title, dueToISO(dueValue))
      setSavingTask(false)
      if (!result.ok) return setTaskError(result.error)
      saved = { ...editing, id: result.data, leadId }
    } else {
      const dueAt = dueValue.date ? dueToISO(dueValue) : editing.dueAt
      if (!dueAt) {
        setSavingTask(false)
        return setTaskError('Pick a due date.')
      }
      const result = await updateTaskAction(editing.id, leadId, editing.title, dueAt, editing.done)
      setSavingTask(false)
      if (!result.ok) return setTaskError(result.error)
      saved = { ...editing, leadId, dueAt }
    }
    setTasks((items) =>
      isNew ? [saved, ...items] : items.map((item) => (item.id === saved.id ? saved : item)),
    )
    setEditing(null)
  }
  /** Completes or reopens a task, showing the change at once and undoing it if saving fails. */
  const toggleDone = async (task: TaskItem) => {
    const flip = (item: TaskItem): TaskItem =>
      item.id === task.id
        ? {
            ...item,
            done: !task.done,
            group: !task.done
              ? 'Completed'
              : item.dueAt && new Date(item.dueAt) < new Date()
                ? 'Overdue'
                : 'Upcoming',
          }
        : item
    setTasks((items) => items.map(flip))
    const result = await setTaskStatusAction(task.id, !task.done)
    if (!result.ok) {
      setListError(result.error)
      setTasks((items) => items.map((item) => (item.id === task.id ? task : item)))
    } else setListError('')
  }
  const remaining = tasks.filter(
    (task) => !task.done && (task.group === 'Overdue' || task.group === 'Today'),
  ).length
  return (
    <>
      <PageHeader title="Tasks" description="Your day, clearly organised.">
        <button className="primary-btn" onClick={startNew}>
          <Icon name="plus" /> Add task
        </button>
      </PageHeader>
      {listError && (
        <p role="alert" className="mb-3 rounded-md bg-red-50 px-3 py-2 text-xs text-red-700">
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
                {group === 'Today' && <small>Tuesday, 20 May</small>}
              </div>
              {tasks
                .filter((t) => t.group === group)
                .map((task) => (
                  <div className={`task-row ${task.done ? 'done' : ''}`} key={task.id}>
                    <button className="task-check" onClick={() => void toggleDone(task)}>
                      {task.done && <Icon name="check" size={14} />}
                    </button>
                    <div>
                      <strong>{task.title}</strong>
                      <button onClick={() => onOpenLead(task.lead)}>
                        {task.lead} <Icon name="chevron" size={12} />
                      </button>
                    </div>
                    <span className={group === 'Overdue' ? 'danger' : ''}>
                      <Icon name="calendar" size={14} />
                      {task.due}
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
                            setTasks((items) => items.filter((item) => item.id !== task.id))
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
          <div className="mini-event">
            <span>11:30</span>
            <div>
              <strong>Viewing · Marina Gate</strong>
              <small>Anushka Fernando</small>
            </div>
          </div>
          <div className="mini-event">
            <span>15:00</span>
            <div>
              <strong>Client call</strong>
              <small>Dilani Jayawardena</small>
            </div>
          </div>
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
                <h2>{tasks.some((task) => task.id === editing.id) ? 'Edit task' : 'Add task'}</h2>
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
                  value={editing.lead}
                  onChange={(event) => setEditing({ ...editing, lead: event.target.value })}
                >
                  <option>General</option>
                  {leads.map((lead) => (
                    <option key={lead.id}>{lead.name}</option>
                  ))}
                </select>
              </label>
              <label>
                Due
                <DueDateTimePicker value={dueValue} onChange={changeDue} />
                {!dueValue.date && editing.due && editing.due !== 'No due date' && (
                  <small className="mt-1.5 block font-medium text-[var(--muted)]">
                    Currently: {editing.due}
                  </small>
                )}
              </label>
              <label>
                Section
                <select
                  value={editing.group}
                  onChange={(event) =>
                    setEditing({
                      ...editing,
                      group: event.target.value as TaskItem['group'],
                      done: event.target.value === 'Completed',
                    })
                  }
                >
                  <option>Overdue</option>
                  <option>Today</option>
                  <option>Upcoming</option>
                  <option>Completed</option>
                </select>
              </label>
            </div>
            <div className="desktop-modal-footer">
              {taskError && (
                <p role="alert" className="mr-auto text-[11px] font-medium text-[var(--red)]">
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
  members,
  onAddUser,
  onUpdateMember,
}: {
  role: Role
  members: typeof team
  onAddUser: (name: string, email: string, role: Role) => void
  onUpdateMember: (member: (typeof team)[number]) => void
}) {
  const [inviteOpen, setInviteOpen] = useState(false)
  const [inviteName, setInviteName] = useState('')
  const [inviteEmail, setInviteEmail] = useState('')
  const [inviteRole, setInviteRole] = useState<Role>('Agent')
  const [selectedMember, setSelectedMember] = useState<(typeof team)[number] | null>(null)
  return (
    <>
      <PageHeader title="Team" description="Manage your brokerage team and lead capacity.">
        {role === 'Admin' && (
          <button className="primary-btn" onClick={() => setInviteOpen(true)}>
            <Icon name="plus" /> Add user
          </button>
        )}
      </PageHeader>
      <div className="team-grid">
        {members.map((member) => (
          <section className="team-card" key={member.id}>
            <div className="team-card-head">
              <Avatar name={member.name} size="lg" />
              <span className={`status ${member.active ? 'active' : ''}`}>
                {member.active ? 'Active' : 'Inactive'}
              </span>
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
                <strong>{String(member.id).length % 2 ? 5 : 8}</strong>
                <span>Tasks due</span>
              </div>
            </div>
            <button className="outline-btn" onClick={() => setSelectedMember(member)}>
              View profile <Icon name="arrow" size={14} />
            </button>
          </section>
        ))}
      </div>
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
            </div>
            <div className="desktop-modal-footer">
              <button className="outline-btn" onClick={() => setInviteOpen(false)}>
                Cancel
              </button>
              <button
                className="primary-btn"
                onClick={() => {
                  if (!inviteName.trim() || !inviteEmail.includes('@')) return
                  onAddUser(inviteName.trim(), inviteEmail.trim(), inviteRole)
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
              <Avatar name={selectedMember.name} size="lg" />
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

function DesktopMorePage({ leads, role }: { leads: Lead[]; role: Role }) {
  const [selected, setSelected] = useState<string | null>(null)
  const [checkedIn, setCheckedIn] = useState(false)
  const [message, setMessage] = useState('')
  const [status, setStatus] = useState('')
  const [assistantPending, setAssistantPending] = useState(false)
  const [assistantConversationId, setAssistantConversationId] = useState('')
  const [assistantMessages, setAssistantMessages] = useState<AskSvishMessage[]>([
    {
      role: 'assistant',
      content:
        'Ask me about any lead, activity, follow-up, task, assignment, private note, or pipeline priority you are permitted to view.',
    },
  ])
  const groups = [
    {
      title: 'Workspace',
      items: [
        'Team chat',
        'Company announcements',
        "Today's work",
        'Calendar',
        'Meetings',
        'Attendance',
        'Notifications',
      ],
    },
    {
      title: 'Performance',
      items: ['Sales league', 'Reports', 'Targets', 'Commissions', 'Booking payments', 'My score'],
    },
    {
      title: 'Leads & content',
      items: ['Search & saved views', 'Documents', 'Developer Portfolio', 'Content dashboard'],
    },
    { title: 'Help', items: ['Ask Svish', 'Support'] },
  ]
  const descriptions: Record<string, string> = {
    'Team chat': 'Send an internal message visible only to your team.',
    'Company announcements':
      'Admins and managers can send company-wide or team-only announcements.',
    "Today's work": 'Review overdue follow-ups, tasks, and meetings for today.',
    Calendar: 'View scheduled follow-ups, meetings, and property viewings.',
    Meetings: 'Schedule and complete client meetings.',
    Attendance: 'Check in or out for the working day.',
    Notifications: 'Review recent CRM alerts and reminders.',
    'Sales league': 'Compare monthly team sales performance.',
    Reports: 'Review lead, activity, conversion, and deal reports.',
    Targets: 'Set and monitor personal sales targets.',
    Commissions: 'Review paid and pending commission statements.',
    'Booking payments': 'Track reservation deposits and booking payments.',
    'My score': 'Review follow-up speed, data quality, and conversion score.',
    'Search & saved views': 'Create and open reusable lead searches.',
    Documents: 'Upload and review private client documents.',
    'Developer Portfolio': 'Open a folder for each developer and upload project details inside it.',
    'Content dashboard': 'Create and publish property content.',
    'Ask Svish': 'Ask the CRM assistant about priorities and pipeline activity.',
    Support: 'Submit a request to the internal support team.',
  }
  const act = async () => {
    if (selected === 'Attendance') {
      setCheckedIn(!checkedIn)
      setStatus(checkedIn ? 'Checked out successfully.' : 'Checked in successfully.')
    } else if (selected === 'Ask Svish') {
      const question = message.trim()
      if (!question || assistantPending) return
      const nextMessages: AskSvishMessage[] = [
        ...assistantMessages,
        { role: 'user', content: question },
      ]
      setAssistantMessages(nextMessages)
      setMessage('')
      setAssistantPending(true)
      setStatus('')
      try {
        const result = await askSvish(question, assistantMessages, assistantConversationId)
        setAssistantConversationId(result.conversationId)
        setAssistantMessages([...nextMessages, { role: 'assistant', content: result.answer }])
      } catch (error) {
        setAssistantMessages([
          ...nextMessages,
          {
            role: 'assistant',
            content: error instanceof Error ? error.message : 'Ask Svish is unavailable right now.',
          },
        ])
      } finally {
        setAssistantPending(false)
      }
    } else if (
      selected === 'Support' ||
      selected === 'Team chat' ||
      selected === 'Company announcements'
    ) {
      if (!message.trim()) return
      setStatus(
        selected === 'Support'
          ? 'Support request submitted.'
          : selected === 'Company announcements'
            ? 'Announcement sent.'
            : 'Message sent.',
      )
      setMessage('')
    } else {
      setStatus(`${selected} updated.`)
    }
  }
  return (
    <>
      <PageHeader
        title="More"
        description="Access the complete CRM workspace and performance tools."
      />
      <div className="desktop-more-groups">
        {groups.map((group) => (
          <section className="panel" key={group.title}>
            <h2>{group.title}</h2>
            <div>
              {group.items.map((item) => (
                <button
                  onClick={() => {
                    setSelected(item)
                    setStatus('')
                  }}
                  key={item}
                >
                  <span>
                    <Icon
                      name={
                        item === 'Documents'
                          ? 'document'
                          : item === 'Calendar'
                            ? 'calendar'
                            : 'grid'
                      }
                    />
                  </span>
                  <strong>{item}</strong>
                  <Icon name="chevron" />
                </button>
              ))}
            </div>
          </section>
        ))}
      </div>
      {selected && (
        <>
          <button
            className="modal-scrim"
            onClick={() => setSelected(null)}
            aria-label="Close feature"
          />
          <section className="desktop-modal desktop-feature-modal" role="dialog" aria-modal="true">
            <div className="desktop-modal-head">
              <div>
                <span>FULL CRM</span>
                <h2>{selected}</h2>
              </div>
              <button onClick={() => setSelected(null)}>
                <Icon name="x" />
              </button>
            </div>
            <div className="desktop-feature-body">
              <p>{descriptions[selected]}</p>
              {selected === 'Ask Svish' && (
                <div className="desktop-assistant-chat" aria-live="polite">
                  {assistantMessages.map((entry, index) => (
                    <div className={entry.role === 'user' ? 'mine' : ''} key={index}>
                      {entry.content}
                    </div>
                  ))}
                  {assistantPending && <div>Reviewing your CRM records…</div>}
                </div>
              )}
              {['Support', 'Ask Svish', 'Team chat', 'Company announcements'].includes(selected) &&
                (selected !== 'Company announcements' || role !== 'Agent') && (
                  <textarea
                    value={message}
                    onChange={(event) => setMessage(event.target.value)}
                    placeholder={
                      selected === 'Support'
                        ? 'Describe how we can help…'
                        : selected === 'Ask Svish'
                          ? 'Ask about a lead, activity, task, or priority…'
                          : 'Write a message…'
                    }
                  />
                )}
              {selected === 'Company announcements' && role === 'Agent' && (
                <div className="feature-status">
                  Agents can read announcements but cannot publish them.
                </div>
              )}
              {selected === 'Reports' && (
                <div className="feature-metrics">
                  <article>
                    <strong>{leads.length}</strong>
                    <span>Total leads</span>
                  </article>
                  <article>
                    <strong>{leads.filter((lead) => lead.stage === 'Won').length}</strong>
                    <span>Won deals</span>
                  </article>
                  <article>
                    <strong>{leads.filter((lead) => lead.overdue).length}</strong>
                    <span>Overdue</span>
                  </article>
                </div>
              )}
              {selected === 'Sales league' && (
                <div className="feature-ranking">
                  {team
                    .filter((member) => member.role === 'Agent')
                    .map((member, index) => (
                      <div key={member.id}>
                        <b>#{index + 1}</b>
                        <span>{member.name}</span>
                        <strong>{member.openLeads} leads</strong>
                      </div>
                    ))}
                </div>
              )}
              {selected === 'Documents' && <input type="file" />}
              {selected === 'Booking payments' && (
                <div className="feature-form">
                  <label>
                    Lead or deal
                    <select>
                      {leads.map((lead) => (
                        <option key={lead.id}>
                          {lead.name} · {lead.area}
                        </option>
                      ))}
                    </select>
                  </label>
                  <input placeholder="Payment reference" />
                </div>
              )}
              {selected === 'Developer Portfolio' && (
                <div className="developer-folders">
                  {['Emaar', 'Sobha', 'DAMAC'].map((developer) => (
                    <label key={developer}>
                      <strong>{developer}</strong>
                      <span>Project details folder</span>
                      <input type="file" aria-label={`Upload ${developer} project details`} />
                    </label>
                  ))}
                </div>
              )}
              {status && <div className="feature-status">{status}</div>}
            </div>
            <div className="desktop-modal-footer">
              <button className="outline-btn" onClick={() => setSelected(null)}>
                Close
              </button>
              <button
                className="primary-btn"
                onClick={() => void act()}
                disabled={selected === 'Ask Svish' && assistantPending}
              >
                {selected === 'Attendance'
                  ? checkedIn
                    ? 'Check out'
                    : 'Check in'
                  : selected === 'Ask Svish'
                    ? assistantPending
                      ? 'Thinking…'
                      : 'Ask'
                    : 'Save'}
              </button>
            </div>
          </section>
        </>
      )}
    </>
  )
}

function SettingsPage({ userEmail }: { userEmail: string }) {
  const [settingsTab, setSettingsTab] = useState('Pipeline stages')
  const [passwordNotice, setPasswordNotice] = useState('')
  const [stages, setStages] = useState<
    Array<{ id: string; name: string; color: string; type: string }>
  >(
    (Object.keys(stageColors) as Stage[]).map((name) => ({
      id: name,
      name,
      color: stageColors[name],
      type: name === 'Won' ? 'WON' : name === 'Lost' ? 'LOST' : 'OPEN',
    })),
  )
  const [sourceList, setSourceList] = useState(sources)
  const [appearance, setAppearance] = useState<DesktopTheme>(readDesktopTheme)
  const [language, setLanguage] = useState('English')
  const [notifications, setNotifications] = useState({
    leads: true,
    followups: true,
    meetings: true,
    broadcasts: false,
  })
  const [idleLock, setIdleLock] = useState(false)
  const [biometricSupported, setBiometricSupported] = useState(false)
  const [biometricEnabled, setBiometricEnabled] = useState(
    () => localStorage.getItem('svish-biometric-enabled') === 'true',
  )
  const [biometricMessage, setBiometricMessage] = useState('')
  const [saved, setSaved] = useState(false)
  // Keep this selector in sync when the header switch changes the theme.
  useEffect(() => {
    const sync = (event: Event) => setAppearance((event as CustomEvent<DesktopTheme>).detail)
    window.addEventListener(THEME_CHANGE_EVENT, sync)
    return () => window.removeEventListener(THEME_CHANGE_EVENT, sync)
  }, [])
  useEffect(() => {
    const check = async () => {
      if (!window.isSecureContext || !('PublicKeyCredential' in window)) return
      try {
        setBiometricSupported(
          await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable(),
        )
      } catch {
        setBiometricSupported(false)
      }
    }
    void check()
  }, [])
  const setupDesktopBiometrics = async () => {
    if (!biometricSupported) {
      setBiometricMessage('Not supported on this device or browser.')
      return
    }
    if (biometricEnabled) {
      setBiometricEnabled(false)
      localStorage.removeItem('svish-biometric-enabled')
      localStorage.removeItem('svish-biometric-email')
      setBiometricMessage('Biometric unlock disabled.')
      return
    }
    try {
      const credential = await navigator.credentials.create({
        publicKey: {
          challenge: crypto.getRandomValues(new Uint8Array(32)),
          rp: { name: 'Svish Realty CRM' },
          user: {
            id: crypto.getRandomValues(new Uint8Array(16)),
            name: userEmail,
            displayName: 'Svish Realty Staff',
          },
          pubKeyCredParams: [{ type: 'public-key', alg: -7 }],
          authenticatorSelection: {
            authenticatorAttachment: 'platform',
            userVerification: 'required',
            residentKey: 'required',
          },
          timeout: 60000,
          attestation: 'none',
        },
      })
      if (credential) {
        setBiometricEnabled(true)
        localStorage.setItem('svish-biometric-enabled', 'true')
        localStorage.setItem('svish-biometric-email', userEmail)
        setBiometricMessage('Biometric unlock enabled on this device.')
      }
    } catch {
      setBiometricMessage('Setup was cancelled or blocked by this browser.')
    }
  }
  const saveSettings = () => {
    setSaved(true)
    window.setTimeout(() => setSaved(false), 2000)
  }
  return (
    <>
      <PageHeader title="Settings" description="Customise how your CRM works for the team." />
      <div className="settings-layout">
        <aside className="settings-nav">
          {['Pipeline stages', 'Lead sources', 'General', 'Notifications', 'Security'].map((t) => (
            <button
              className={settingsTab === t ? 'active' : ''}
              onClick={() => setSettingsTab(t)}
              key={t}
            >
              {t}
            </button>
          ))}
        </aside>
        <section className="panel settings-panel">
          <div className="settings-head">
            <div>
              <h2>{settingsTab}</h2>
              <p>
                {settingsTab === 'Pipeline stages'
                  ? 'Define the steps leads move through in your sales process.'
                  : settingsTab === 'Lead sources'
                    ? 'Track where enquiries and referrals come from.'
                    : 'Configure your workspace preferences.'}
              </p>
            </div>
            {['Pipeline stages', 'Lead sources'].includes(settingsTab) && (
              <button
                className="primary-btn"
                onClick={() =>
                  settingsTab === 'Pipeline stages'
                    ? setStages([
                        ...stages,
                        {
                          id: `stage-${Date.now()}`,
                          name: 'New stage',
                          color: '#711323',
                          type: 'OPEN',
                        },
                      ])
                    : setSourceList([...sourceList, 'New source'])
                }
              >
                <Icon name="plus" /> Add {settingsTab === 'Pipeline stages' ? 'stage' : 'source'}
              </button>
            )}
            {saved && <span className="settings-saved">Saved</span>}
          </div>
          {settingsTab === 'Pipeline stages' && (
            <div className="editable-list">
              {stages.map((stage) => (
                <div className="editable-row" key={stage.id}>
                  <span className="drag-handle">⠿</span>
                  <input
                    className="stage-color-input"
                    type="color"
                    value={stage.color}
                    onChange={(event) =>
                      setStages(
                        stages.map((item) =>
                          item.id === stage.id ? { ...item, color: event.target.value } : item,
                        ),
                      )
                    }
                  />
                  <input
                    value={stage.name}
                    onChange={(event) =>
                      setStages(
                        stages.map((item) =>
                          item.id === stage.id ? { ...item, name: event.target.value } : item,
                        ),
                      )
                    }
                  />
                  <select
                    className="stage-type-select"
                    value={stage.type}
                    onChange={(event) =>
                      setStages(
                        stages.map((item) =>
                          item.id === stage.id ? { ...item, type: event.target.value } : item,
                        ),
                      )
                    }
                  >
                    <option>OPEN</option>
                    <option>WON</option>
                    <option>LOST</option>
                  </select>
                  <button
                    className="icon-btn"
                    onClick={() => setStages(stages.filter((item) => item.id !== stage.id))}
                    aria-label={`Delete ${stage.name}`}
                  >
                    <Icon name="x" />
                  </button>
                </div>
              ))}
            </div>
          )}
          {settingsTab === 'Lead sources' && (
            <div className="editable-list">
              {sourceList.map((source, index) => (
                <div className="editable-row source-editable-row" key={`${source}-${index}`}>
                  <span className="drag-handle">⠿</span>
                  <span />
                  <input
                    value={source}
                    onChange={(event) =>
                      setSourceList(
                        sourceList.map((item, itemIndex) =>
                          itemIndex === index ? event.target.value : item,
                        ),
                      )
                    }
                  />
                  <span className="stage-type">ACTIVE</span>
                  <button
                    className="icon-btn"
                    onClick={() =>
                      setSourceList(sourceList.filter((_, itemIndex) => itemIndex !== index))
                    }
                    aria-label={`Delete ${source}`}
                  >
                    <Icon name="x" />
                  </button>
                </div>
              ))}
            </div>
          )}
          {settingsTab === 'General' && (
            <div className="settings-form-grid">
              <label>
                Company name
                <input defaultValue="Svish Realty" />
              </label>
              <label>
                Default timezone
                <select defaultValue="GST · Dubai">
                  <option>GST · Dubai</option>
                  <option>IST · India</option>
                  <option>SLST · Sri Lanka</option>
                </select>
              </label>
              <label>
                Default currency
                <select defaultValue="AED">
                  <option>AED</option>
                  <option>USD</option>
                  <option>INR</option>
                  <option>LKR</option>
                </select>
              </label>
              <label>
                Language
                <select value={language} onChange={(event) => setLanguage(event.target.value)}>
                  <option>English</option>
                  <option>العربية</option>
                </select>
              </label>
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
              <button className="primary-btn settings-save" onClick={saveSettings}>
                Save general settings
              </button>
            </div>
          )}
          {settingsTab === 'Notifications' && (
            <div className="desktop-setting-list">
              {[
                ['leads', 'New leads', 'When a lead is assigned to you'],
                ['followups', 'Follow-up reminders', 'Due and overdue follow-ups'],
                ['meetings', 'Meetings', 'Upcoming and scheduled meetings'],
                ['broadcasts', 'Team broadcasts', 'Company-wide announcements'],
              ].map(([key, title, description]) => (
                <button
                  onClick={() =>
                    setNotifications({
                      ...notifications,
                      [key]: !notifications[key as keyof typeof notifications],
                    })
                  }
                  key={key}
                >
                  <span>
                    <strong>{title}</strong>
                    <small>{description}</small>
                  </span>
                  <i className={notifications[key as keyof typeof notifications] ? 'active' : ''}>
                    <b />
                  </i>
                </button>
              ))}
              <button className="primary-btn settings-save" onClick={saveSettings}>
                Save notification settings
              </button>
            </div>
          )}
          {settingsTab === 'Security' && (
            <div className="security-settings">
              <div className="security-row">
                <span>
                  <strong>Lock app when idle</strong>
                  <small>Require a password after 15 minutes of inactivity.</small>
                </span>
                <button
                  className={`desktop-toggle ${idleLock ? 'active' : ''}`}
                  onClick={() => setIdleLock(!idleLock)}
                >
                  <i />
                </button>
              </div>
              <form
                onSubmit={async (event) => {
                  event.preventDefault()
                  try {
                    await sendPasswordReset(userEmail)
                    setPasswordNotice(`Reset link sent to ${userEmail}.`)
                  } catch (error) {
                    setPasswordNotice(
                      error instanceof Error ? error.message : 'The reset email could not be sent.',
                    )
                  }
                }}
              >
                <h3>Change password</h3>
                <p className="text-xs text-[#8d95a2]">
                  We’ll email a secure link to {userEmail} so you can choose a new password. If you
                  sign in with Google, manage your password in your Google account instead.
                </p>
                {passwordNotice && <p className="text-xs font-medium">{passwordNotice}</p>}
                <button className="primary-btn">Email me a reset link</button>
              </form>
              <div className="security-row">
                <span>
                  <strong>Face / fingerprint unlock</strong>
                  <small>
                    {biometricMessage ||
                      (biometricSupported
                        ? 'A platform authenticator is available.'
                        : 'Not supported on this device.')}
                  </small>
                </span>
                <button
                  className={`desktop-toggle ${biometricEnabled ? 'active' : ''}`}
                  onClick={setupDesktopBiometrics}
                  disabled={!biometricSupported}
                >
                  <i />
                </button>
              </div>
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
  demoLoginEnabled = false,
  firebaseEnabled = false,
}: {
  initialSession: AppSession | null
  initialData: CRMInitialData | null
  demoLoginEnabled?: boolean
  firebaseEnabled?: boolean
}) {
  const [session, setSession] = useState<AppSession | null>(initialSession)
  const [role, setRole] = useState<Role>(initialSession?.role ?? 'Manager')
  const [sessionName, setSessionName] = useState(initialSession?.name ?? '')
  const [sessionEmail, setSessionEmail] = useState(initialSession?.email ?? '')
  const [teamMembers, setTeamMembers] = useState(initialData?.teamMembers ?? [])
  const [page, setPage] = useState<Page>('dashboard')
  const [collapsed, setCollapsed] = useState(false)
  const [mobileOpen, setMobileOpen] = useState(false)
  const [leads, setLeads] = useState(initialData?.leads ?? [])
  const [tasks, setTasks] = useState<TaskItem[]>(initialData?.tasks ?? [])
  const [selected, setSelected] = useState<Lead | null>(null)
  const [drawer, setDrawer] = useState(false)
  const [drawerLead, setDrawerLead] = useState<Lead | null>(null)
  const [leadProperties, setLeadProperties] = useState<Record<string, InterestedProperty[]>>({})
  const [lostOpen, setLostOpen] = useState(false)
  const [lostReason, setLostReason] = useState('')
  const [desktopNotice, setDesktopNotice] = useState('')
  const [isMobile, setIsMobile] = useState(false)
  useEffect(() => {
    const query = window.matchMedia('(max-width: 767px)')
    document.documentElement.dataset.desktopTheme =
      localStorage.getItem('svish-desktop-theme')?.toLowerCase() || 'system'
    const update = () => setIsMobile(query.matches)
    update()
    query.addEventListener('change', update)
    return () => query.removeEventListener('change', update)
  }, [])
  const visibleLeads = useMemo(
    () => (role === 'Agent' ? leads.filter((l) => l.agent === sessionName) : leads),
    [role, sessionName, leads],
  )
  const openTaskCount = tasks.filter(
    (task) => !task.done && (task.group === 'Overdue' || task.group === 'Today'),
  ).length

  const showDesktopNotice = (message: string) => {
    setDesktopNotice(message)
    window.setTimeout(() => setDesktopNotice(''), 2500)
  }
  /** Adds a staff member; resolves to an error message, or null on success. */
  const addTeamUser = async (name: string, email: string, userRole: Role) => {
    const result = await addStaffAction(name, email, userRole)
    if (!result.ok) {
      showDesktopNotice(result.error)
      return result.error
    }
    setTeamMembers((items) => [...items, result.data])
    showDesktopNotice(`${name} added · they can now sign in with ${email}`)
    return null
  }
  const updateTeamMember = async (member: TeamMember) => {
    const result = await updateStaffAction(member.id, member.role, member.active)
    if (!result.ok) {
      showDesktopNotice(result.error)
      return
    }
    setTeamMembers((items) =>
      items.map((item) => (item.id === member.id ? { ...item, ...result.data } : item)),
    )
    showDesktopNotice(`${member.name}’s access updated`)
  }
  const persistLead = async (next: Lead, successMessage: string) => {
    const result = await saveLeadAction(next)
    if (!result.ok) {
      showDesktopNotice(result.error)
      return false
    }
    const saved = { ...next, id: result.data }
    setLeads((items) => {
      const exists = items.some((item) => item.id === next.id)
      return exists
        ? items.map((item) => (item.id === next.id ? saved : item))
        : [saved, ...items]
    })
    if (selected?.id === next.id) setSelected(saved)
    showDesktopNotice(successMessage)
    return true
  }
  const persistBulk = async (
    matches: (lead: Lead) => boolean,
    change: (lead: Lead) => Lead,
    successMessage: string,
  ) => {
    const updated = leads.filter(matches).map(change)
    const results = await Promise.all(updated.map((lead) => saveLeadAction(lead)))
    const saved = updated.filter((_, index) => results[index].ok)
    const savedById = new Map(saved.map((lead) => [String(lead.id), lead]))
    setLeads((items) => items.map((item) => savedById.get(String(item.id)) ?? item))
    const failed = updated.length - saved.length
    showDesktopNotice(
      failed === 0 ? successMessage : `${saved.length} saved, ${failed} could not be updated`,
    )
  }
  /** Shows the CRM for a signed-in staff account. */
  const startSession = (data: CRMInitialData & { session: AppSession }) => {
    setSession(data.session)
    setRole(data.session.role)
    setSessionName(data.session.name)
    setSessionEmail(data.session.email)
    setTeamMembers(data.teamMembers)
    setLeads(data.leads)
    setTasks(data.tasks)
    setPage('dashboard')
    setSelected(null)
  }
  /** Signs in to the sample-data demo, optionally as a real (Google-verified) person. */
  const demoLogin = (demoRole: Role, profile?: { name: string; email: string }) => {
    const member = team.find((item) => item.role === demoRole && item.active)
    if (!member) return
    const name = profile?.name ?? member.name
    const email = profile?.email ?? member.email
    setDemoMode(true)
    setSession({ id: member.id, name, email, role: member.role, teamId: null, demo: true })
    setRole(member.role)
    setSessionName(name)
    setSessionEmail(email)
    setTeamMembers(team)
    setLeads(initialLeads)
    setTasks(initialTasks)
    setPage('dashboard')
    setSelected(null)
  }
  const logout = async () => {
    if (session?.demo) setDemoMode(false)
    else await fetch('/api/app-auth/logout', { method: 'POST' })
    setSession(null)
    setSelected(null)
    setPage('dashboard')
  }
  const handleDesktopAction = (event: React.MouseEvent<HTMLDivElement>) => {
    const button = (event.target as HTMLElement).closest('button')
    if (!button || button.disabled) return
    const label = button.textContent?.replace(/\s+/g, ' ').trim() ?? ''
    if (label === 'View all') {
      setPage('leads')
      showDesktopNotice('Showing all follow-ups')
    } else if (label.startsWith('Open pipeline')) {
      setPage('pipeline')
    } else if (label === 'View team') {
      setPage('team')
    } else if (label.includes('Import CSV')) {
      const input = document.createElement('input')
      input.type = 'file'
      input.accept = '.csv,text/csv'
      input.onchange = () => {
        const file = input.files?.[0]
        if (!file) return
        setLeads((items) => [
          {
            ...initialLeads[0],
            id: Date.now(),
            name: `Imported lead · ${file.name.replace(/\.csv$/i, '')}`,
            agent: 'Unassigned',
          },
          ...items,
        ])
        showDesktopNotice('CSV imported and one preview lead added')
      }
      input.click()
    } else if (button.closest('.bulkbar') && label === 'Assign') {
      const names = Array.from(document.querySelectorAll('.leads-table tbody input:checked'))
        .map((input) => input.closest('tr')?.querySelector('.name-cell strong')?.textContent)
        .filter(Boolean)
      if (names.length === 0) {
        showDesktopNotice('Select one or more leads first')
      } else {
        const assignedAgent =
          (document.querySelector('.bulk-agent-select') as HTMLSelectElement | null)?.value ??
          'Unassigned'
        void persistBulk(
          (lead) => names.includes(lead.name),
          (lead) => ({ ...lead, agent: assignedAgent }),
          assignedAgent === 'Unassigned'
            ? `Access revoked for ${names.length} leads`
            : `${names.length} leads assigned to ${assignedAgent}`,
        )
      }
    } else if (button.closest('.bulkbar') && label === 'Change stage') {
      const names = Array.from(document.querySelectorAll('.leads-table tbody input:checked'))
        .map((input) => input.closest('tr')?.querySelector('.name-cell strong')?.textContent)
        .filter(Boolean)
      if (names.length === 0) {
        showDesktopNotice('Select one or more leads first')
      } else {
        void persistBulk(
          (lead) => names.includes(lead.name),
          (lead) => ({ ...lead, stage: 'Qualified' as Stage }),
          `${names.length} leads moved to Qualified`,
        )
      }
    } else if (label === 'Archive lead' && selected) {
      setLeads((items) => items.filter((lead) => lead.id !== selected.id))
      setSelected(null)
      showDesktopNotice('Lead archived')
    } else if (label === 'Mark as lost' && selected) {
      setLostOpen(true)
    } else if (label.includes('Add lead') && page === 'pipeline') {
      setDrawerLead(null)
      setDrawer(true)
    } else if (label === 'View profile') {
      showDesktopNotice('Team profile opened')
    } else if (['Previous', 'Next', '1', '2', '3'].includes(label)) {
      showDesktopNotice(`Lead page ${label === 'Next' ? '2' : label === 'Previous' ? '1' : label}`)
    } else if (button.classList.contains('date-btn')) {
      showDesktopNotice('Showing the current seven-day reporting period')
    } else if (button.closest('.task-row') && label) {
      const lead = leads.find((item) => label.includes(item.name))
      if (lead) setSelected(lead)
    }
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
      startSession(result.data)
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
        leads={leads}
        setLeads={setLeads}
        role={role}
        userName={sessionName}
        userEmail={sessionEmail}
        teamMembers={teamMembers}
        tasks={tasks}
        onAddUser={addTeamUser}
        onUpdateTeamMember={updateTeamMember}
        onPersistLead={persistLead}
        onLogout={logout}
      />
    )
  }
  return (
    <div className="app-shell" onClickCapture={handleDesktopAction}>
      <Sidebar
        page={page}
        setPage={(p) => {
          setPage(p)
          setSelected(null)
        }}
        role={role}
        userName={sessionName}
        userEmail={sessionEmail}
        taskCount={openTaskCount}
        onLogout={logout}
        collapsed={collapsed}
        setCollapsed={setCollapsed}
        mobileOpen={mobileOpen}
        setMobileOpen={setMobileOpen}
      />
      <div className={`app-main ${collapsed ? 'wide' : ''}`}>
        <Topbar role={role} userName={sessionName} setMobileOpen={setMobileOpen} />
        <main className="content">
          {selected ? (
            <LeadDetail
              lead={selected}
              role={role}
              agents={teamMembers}
              onBack={() => setSelected(null)}
              onStage={(stage) => {
                void persistLead({ ...selected, stage }, `Moved ${selected.name} to ${stage}`)
              }}
              onAssignment={(agent) => {
                void persistLead(
                  { ...selected, agent },
                  agent === 'Unassigned'
                    ? `Agent access revoked for ${selected.name}`
                    : `${selected.name} assigned to ${agent}`,
                )
              }}
              onEdit={() => {
                setDrawerLead(selected)
                setDrawer(true)
              }}
              properties={leadProperties[String(selected.id)] ?? defaultInterestedProperties}
              onSaveProperty={(property) =>
                setLeadProperties((current) => {
                  const list = current[String(selected.id)] ?? defaultInterestedProperties
                  const exists = list.some((item) => item.id === property.id)
                  return {
                    ...current,
                    [String(selected.id)]: exists
                      ? list.map((item) => (item.id === property.id ? property : item))
                      : [...list, property],
                  }
                })
              }
              tasks={tasks}
              setTasks={setTasks}
            />
          ) : (
            <>
              {page === 'dashboard' && (
                <Dashboard
                  role={role}
                  userName={sessionName}
                  leads={visibleLeads}
                  agents={teamMembers}
                  onOpenLead={setSelected}
                  onAssign={(lead, agent) => {
                    void persistLead(
                      { ...lead, agent },
                      agent === 'Unassigned'
                        ? `${lead.name} access revoked`
                        : `${lead.name} assigned to ${agent}`,
                    )
                  }}
                />
              )}
              {page === 'leads' && (
                <LeadsPage
                  leads={visibleLeads}
                  role={role}
                  currentUserName={sessionName}
                  agents={teamMembers}
                  onOpen={setSelected}
                  onAdd={() => {
                    setDrawerLead(null)
                    setDrawer(true)
                  }}
                />
              )}
              {page === 'pipeline' && (
                <PipelinePage
                  leads={visibleLeads}
                  onOpen={setSelected}
                  onAdd={() => {
                    setDrawerLead(null)
                    setDrawer(true)
                  }}
                />
              )}
              {page === 'tasks' && (
                <TasksPage
                  tasks={tasks}
                  setTasks={setTasks}
                  leads={visibleLeads}
                  onOpenLead={(name) => {
                    const lead = leads.find((item) => item.name === name)
                    if (lead) setSelected(lead)
                    else showDesktopNotice('This task is not linked to an active lead')
                  }}
                />
              )}
              {page === 'team' && role !== 'Agent' && (
                <TeamPage
                  role={role}
                  members={teamMembers}
                  onAddUser={addTeamUser}
                  onUpdateMember={updateTeamMember}
                />
              )}
              {page === 'settings' && role === 'Admin' && <SettingsPage userEmail={sessionEmail} />}
              {page === 'more' && <DesktopMorePage leads={visibleLeads} role={role} />}
            </>
          )}
        </main>
      </div>
      {drawer && (
        <LeadDrawer
          role={role}
          currentUserName={sessionName}
          agents={teamMembers}
          lead={drawerLead ?? undefined}
          onClose={() => setDrawer(false)}
          onSave={(savedLead) => {
            void persistLead(
              {
                ...savedLead,
                id: drawerLead?.id ?? `new-${crypto.randomUUID()}`,
                teamId: drawerLead?.teamId ?? session.teamId,
              },
              drawerLead ? 'Lead information updated' : 'Lead added',
            ).then((saved) => {
              if (!saved) return
              setDrawer(false)
              setDrawerLead(null)
            })
          }}
        />
      )}
      {lostOpen && selected && (
        <>
          <button
            className="modal-scrim"
            onClick={() => setLostOpen(false)}
            aria-label="Close lost lead dialog"
          />
          <section className="desktop-modal" role="dialog" aria-modal="true">
            <div className="desktop-modal-head">
              <div>
                <span>LEAD OUTCOME</span>
                <h2>Mark {selected.name} as lost</h2>
              </div>
              <button onClick={() => setLostOpen(false)}>
                <Icon name="x" />
              </button>
            </div>
            <div className="desktop-modal-body">
              <label className="full">
                Lost reason
                <select value={lostReason} onChange={(event) => setLostReason(event.target.value)}>
                  <option value="">Select a required reason</option>
                  <option>Budget mismatch</option>
                  <option>Purchased elsewhere</option>
                  <option>Unable to contact</option>
                  <option>Timeline changed</option>
                  <option>Not interested</option>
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
                onClick={() => {
                  void persistLead(
                    { ...selected, stage: 'Lost' as Stage },
                    `Lead marked lost · ${lostReason}`,
                  ).then((saved) => {
                    if (!saved) return
                    setLostReason('')
                    setLostOpen(false)
                  })
                }}
              >
                Mark as lost
              </button>
            </div>
          </section>
        </>
      )}
      {desktopNotice && <div className="desktop-toast">{desktopNotice}</div>}
    </div>
  )
}
