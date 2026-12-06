import Image from 'next/image'
import { useEffect, useMemo, useRef, useState } from 'react'
import {
  saveActivityAction,
  savePrivateNoteAction,
  saveTaskAction,
  uploadProtectedDocumentAction,
} from '@/lib/crm-actions'
import { Icon } from '../components/Icon'
import { sendPasswordReset } from '@/lib/firebase-client'
import { countryByIso, countryByName } from '../data/countries'
import { CountryPicker } from '../components/CountryPicker'
import { useCountryPair } from '@/lib/use-country-pair'
import {
  dateKey,
  DueDateTimePicker,
  dueToISO,
  type DueValue,
  formatDueLabel,
  groupForDue,
} from '../components/DueDateTimePicker'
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
  TeamMember,
} from '../data/mockData'
import { FeatureKey, FeaturePage, LeadBoard, LeadCalendar, MobileMore } from './MobileFeatures'

type MobilePage = 'home' | 'leads' | 'tasks' | 'pipeline' | 'team' | 'settings' | 'profile' | 'more'
type Sheet =
  | 'quick'
  | 'filters'
  | 'call'
  | 'email'
  | 'meeting'
  | 'lead'
  | 'task'
  | 'note'
  | 'edit'
  | 'actions'
  | null
type ActivityEntry = { type: 'Call' | 'Email' | 'Meeting'; note: string; when: string }
type LeadFilters = { stage: string; source: string; agent: string; overdue: boolean }

type MobileAppProps = {
  leads: Lead[]
  setLeads: React.Dispatch<React.SetStateAction<Lead[]>>
  role: Role
  userName: string
  userEmail: string
  teamMembers: TeamMember[]
  tasks: TaskItem[]
  onAddUser: (name: string, email: string, role: Role) => Promise<string | null>
  onUpdateTeamMember: (member: TeamMember) => void
  onPersistLead: (lead: Lead, successMessage: string) => Promise<boolean>
  onLogout: () => void
}

const titles: Record<MobilePage, string> = {
  home: 'Home',
  leads: 'Leads',
  tasks: 'My tasks',
  pipeline: 'Pipeline',
  team: 'Team',
  settings: 'Settings',
  profile: 'Profile',
  more: 'More',
}

const money = (value: number, currency: string) =>
  `${new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 }).format(value)} ${currency}`

const toAED = (value: number, currency: Lead['currency']) =>
  currency === 'AED' ? value : Math.round(value / (currency === 'INR' ? 22.6 : 89.4))

function MobileBudget({ lead }: { lead: Lead }) {
  return (
    <span className="m-budget-value">
      <strong>{money(lead.budget, lead.currency)}</strong>
      {lead.currency !== 'AED' && (
        <small>≈ {money(toAED(lead.budget, lead.currency), 'AED')}</small>
      )}
    </span>
  )
}

function MobileBadge({ stage }: { stage: Stage }) {
  return (
    <span
      className="m-stage"
      style={{ color: stageColors[stage], background: `${stageColors[stage]}18` }}
    >
      <i style={{ background: stageColors[stage] }} />
      {stage}
    </span>
  )
}

function MobileAvatar({ name }: { name: string }) {
  return (
    <span className="m-avatar">
      {name
        .split(' ')
        .map((part) => part[0])
        .slice(0, 2)
        .join('')}
    </span>
  )
}

function MobileAgentPicker({
  value,
  agents,
  onChange,
  id,
}: {
  value: string
  agents: TeamMember[]
  onChange: (agent: string) => void
  id: string
}) {
  const sorted = agents
    .filter((member) => member.role === 'Agent' && member.active)
    .sort((a, b) => a.name.localeCompare(b.name))
  return (
    <div className="m-agent-picker">
      <Icon name="search" size={16} />
      <input
        list={id}
        value={value === 'Unassigned' ? '' : value}
        onChange={(event) => onChange(event.target.value || 'Unassigned')}
        placeholder="Search agents"
      />
      <datalist id={id}>
        {sorted.map((member) => (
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

function BottomSheet({
  title,
  onClose,
  children,
  full = false,
}: {
  title: string
  onClose: () => void
  children: React.ReactNode
  full?: boolean
}) {
  return (
    <>
      <button className="m-sheet-scrim" onClick={onClose} aria-label="Close sheet" />
      <section className={`m-sheet ${full ? 'm-sheet-full' : ''}`} role="dialog" aria-modal="true">
        <div className="m-sheet-grab" />
        <header>
          <h2>{title}</h2>
          <button onClick={onClose} aria-label="Close">
            <Icon name="x" />
          </button>
        </header>
        <div className="m-sheet-body">{children}</div>
      </section>
    </>
  )
}

function OfflineBanner({ onRetry }: { onRetry: () => void }) {
  return (
    <div className="m-offline">
      <Icon name="lock" size={16} />
      <span>
        <strong>You’re offline.</strong> Changes can’t be saved until you reconnect.
      </span>
      <button onClick={onRetry}>Retry</button>
    </div>
  )
}

function InstallBanner() {
  const [prompt, setPrompt] = useState<Event | null>(null)
  const [visible, setVisible] = useState(false)
  const [ios, setIos] = useState(false)

  useEffect(() => {
    const isIos = /iphone|ipad|ipod/i.test(navigator.userAgent)
    const standalone = window.matchMedia('(display-mode: standalone)').matches
    setIos(isIos)
    setVisible(isIos && !standalone)
    const handler = (event: Event) => {
      event.preventDefault()
      setPrompt(event)
      setVisible(true)
    }
    window.addEventListener('beforeinstallprompt', handler)
    return () => window.removeEventListener('beforeinstallprompt', handler)
  }, [])

  if (!visible) return null
  const install = async () => {
    if (!prompt) return
    await (prompt as Event & { prompt: () => Promise<void> }).prompt()
    setVisible(false)
  }
  return (
    <aside className="m-install">
      <Image src="/icon-192.png" alt="" width={48} height={48} unoptimized />
      <div>
        <strong>Install Svish CRM</strong>
        <span>
          {ios ? 'Tap Share, then Add to Home Screen.' : 'Keep your workspace one tap away.'}
        </span>
      </div>
      {!ios && <button onClick={install}>Install</button>}
      <button className="m-install-close" onClick={() => setVisible(false)} aria-label="Dismiss">
        <Icon name="x" size={16} />
      </button>
    </aside>
  )
}

function MobileHome({
  leads,
  role,
  agents,
  openLead,
  onAssign,
}: {
  leads: Lead[]
  role: Role
  agents: TeamMember[]
  openLead: (lead: Lead) => void
  onAssign: (lead: Lead, agent: string) => void
}) {
  const [favorites, setFavorites] = useState<Array<string | number>>([])
  const followups = leads
    .filter((lead) => lead.nextFollowUp.startsWith('Today') || lead.overdue)
    .slice(0, 6)
  const stageList = (Object.keys(stageColors) as Stage[]).filter((stage) => stage !== 'Lost')
  return (
    <div className="m-page">
      <section className="m-section-head">
        <div>
          <span>TODAY</span>
          <h2>Follow-ups due</h2>
        </div>
        <strong>{followups.length}</strong>
      </section>
      <div className="m-followup-carousel">
        {followups.map((lead) => (
          <article className="m-followup-card" key={lead.id} onClick={() => openLead(lead)}>
            <div className="m-followup-top">
              <span className="m-flag">{lead.flag}</span>
              <MobileBadge stage={lead.stage} />
            </div>
            <h3>{lead.name}</h3>
            <p>Last contacted {lead.lastContacted}</p>
            <div className="m-followup-actions">
              <a href={`tel:${lead.phone}`} onClick={(event) => event.stopPropagation()}>
                <Icon name="phone" /> Call
              </a>
              <a
                href={`https://wa.me/${lead.phone.replace(/\D/g, '')}`}
                target="_blank"
                onClick={(event) => event.stopPropagation()}
              >
                <Icon name="message" /> WhatsApp
              </a>
            </div>
          </article>
        ))}
      </div>
      <div className="m-stat-row">
        {[
          ['New leads', '18', 'users'],
          ['Due today', '7', 'phone'],
          ['Viewings', '9', 'calendar'],
          ['Deals', '6', 'briefcase'],
        ].map(([label, value, icon]) => (
          <article key={label}>
            <Icon name={icon} />
            <span>{label}</span>
            <strong>{value}</strong>
          </article>
        ))}
      </div>
      <section className="m-home-block">
        <header>
          <h2>Suggested for you</h2>
          <span>Priority actions</span>
        </header>
        <div className="m-card m-suggestions">
          {leads
            .filter((lead) => lead.overdue)
            .slice(0, 3)
            .map((lead, index) => (
              <button onClick={() => openLead(lead)} key={lead.id}>
                <span className={index === 0 ? 'gold' : index === 1 ? 'green' : 'blue'}>
                  <Icon name={index === 0 ? 'phone' : index === 1 ? 'document' : 'calendar'} />
                </span>
                <div>
                  <strong>{index === 0 ? `Call ${lead.name}` : lead.name}</strong>
                  <small>
                    {lead.source} · {lead.overdue ? 'Overdue' : 'Due today'}
                  </small>
                </div>
                <Icon name="chevron" />
              </button>
            ))}
        </div>
      </section>
      <section className="m-home-block">
        <header>
          <h2>Favourites</h2>
          <span>{favorites.length} pinned</span>
        </header>
        {favorites.length === 0 ? (
          <button
            className="m-empty-favorite"
            onClick={() => leads[0] && setFavorites([leads[0].id])}
          >
            <span>
              <Icon name="plus" />
            </span>
            <div>
              <strong>Pin a lead</strong>
              <small>Keep your most important client one tap away.</small>
            </div>
          </button>
        ) : (
          <div className="m-favorite-row">
            {leads
              .filter((lead) => favorites.includes(lead.id))
              .map((lead) => (
                <button onClick={() => openLead(lead)} key={lead.id}>
                  <span className="m-flag">{lead.flag}</span>
                  <strong>{lead.name}</strong>
                </button>
              ))}
            <button onClick={() => setFavorites([])}>
              <Icon name="x" /> Clear
            </button>
          </div>
        )}
      </section>
      <section className="m-card m-pipeline-mini">
        <div className="m-card-title">
          <div>
            <h2>Pipeline snapshot</h2>
            <p>Active opportunities</p>
          </div>
        </div>
        {stageList.slice(0, 5).map((stage) => {
          const count = leads.filter((lead) => lead.stage === stage).length
          return (
            <div className="m-pipeline-row" key={stage}>
              <span>{stage}</span>
              <div>
                <i
                  style={{ width: `${Math.max(count * 16, 8)}%`, background: stageColors[stage] }}
                />
              </div>
              <strong>{count}</strong>
            </div>
          )
        })}
      </section>
      <section className="m-card m-source-mini">
        <div className="m-card-title">
          <div>
            <h2>Leads by source</h2>
            <p>Last 30 days</p>
          </div>
        </div>
        <div className="m-source-bars">
          {sources.map((source, index) => {
            const count = leads.filter((lead) => lead.source === source).length
            return (
              <div key={source}>
                <i
                  style={{
                    height: `${30 + count * 10}px`,
                    background: index < 2 ? '#b8923a' : '#8390a3',
                  }}
                />
                <span>{source === 'Property Finder' ? 'PF' : source.split(' ')[0]}</span>
              </div>
            )
          })}
        </div>
      </section>
      {role !== 'Agent' && (
        <section className="m-card m-manager-mobile-panel">
          <div className="m-card-title">
            <div>
              <h2>Unassigned leads</h2>
              <p>Waiting for a team owner</p>
            </div>
          </div>
          {leads
            .filter((lead) => lead.agent === 'Unassigned')
            .slice(0, 4)
            .map((lead) => (
              <div className="m-manager-lead-row" key={lead.id}>
                <span className="m-flag">{lead.flag}</span>
                <button onClick={() => openLead(lead)}>
                  <strong>{lead.name}</strong>
                  <small>{lead.source}</small>
                </button>
                <select value={lead.agent} onChange={(event) => onAssign(lead, event.target.value)}>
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
      <InstallBanner />
    </div>
  )
}

function SwipeLeadCard({
  lead,
  openLead,
  openActions,
}: {
  lead: Lead
  openLead: (lead: Lead) => void
  openActions: (lead: Lead) => void
}) {
  const touchX = useRef(0)
  const [offset, setOffset] = useState(0)
  const endSwipe = () => {
    if (offset > 75) window.location.href = `tel:${lead.phone}`
    if (offset < -75) openActions(lead)
    setOffset(0)
  }
  return (
    <div className="m-swipe-wrap">
      <div className="m-swipe-call">
        <Icon name="phone" /> Call
      </div>
      <div className="m-swipe-more">
        Actions <Icon name="more" />
      </div>
      <button
        className="m-lead-card"
        style={{ transform: `translateX(${offset}px)` }}
        onTouchStart={(event) => {
          touchX.current = event.touches[0].clientX
        }}
        onTouchMove={(event) =>
          setOffset(Math.max(-110, Math.min(110, event.touches[0].clientX - touchX.current)))
        }
        onTouchEnd={endSwipe}
        onClick={() => Math.abs(offset) < 5 && openLead(lead)}
      >
        <div className="m-lead-top">
          <div>
            <span className="m-flag">{lead.flag}</span>
            <strong>{lead.name}</strong>
          </div>
          <MobileBadge stage={lead.stage} />
        </div>
        <div className="m-lead-meta">
          <span>
            Budget <MobileBudget lead={lead} />
          </span>
          <span>
            Purpose <b>{lead.purpose}</b>
          </span>
        </div>
        <div className="m-lead-bottom">
          <span>
            {lead.agent !== 'Unassigned' && <MobileAvatar name={lead.agent} />}
            {lead.agent}
          </span>
          <span className={lead.overdue ? 'is-overdue' : ''}>
            <Icon name="calendar" size={16} />
            {lead.nextFollowUp}
          </span>
        </div>
      </button>
    </div>
  )
}

function MobileLeads({
  leads,
  role,
  currentUserName,
  filters,
  openLead,
  openFilters,
  openActions,
  moveLead,
}: {
  leads: Lead[]
  role: Role
  currentUserName: string
  filters: LeadFilters
  openLead: (lead: Lead) => void
  openFilters: () => void
  openActions: (lead: Lead) => void
  moveLead: (lead: Lead, stage: Stage) => void
}) {
  const [query, setQuery] = useState('')
  const [view, setView] = useState('All')
  const [visible, setVisible] = useState(10)
  const [refreshing, setRefreshing] = useState(false)
  const [mode, setMode] = useState<'List' | 'Board' | 'Calendar'>('List')
  const touchY = useRef(0)
  const filtered = leads.filter((lead) => {
    const matchesSearch =
      lead.name.toLowerCase().includes(query.toLowerCase()) || lead.phone.includes(query)
    const matchesView =
      view === 'All' ||
      (view === 'My leads' && lead.agent === currentUserName) ||
      (view === 'Unassigned' && lead.agent === 'Unassigned') ||
      (view === 'Overdue' && lead.overdue)
    const matchesFilters =
      (filters.stage === 'All stages' || lead.stage === filters.stage) &&
      (filters.source === 'All sources' || lead.source === filters.source) &&
      (filters.agent === 'All agents' || lead.agent === filters.agent) &&
      (!filters.overdue || lead.overdue)
    return matchesSearch && matchesView && matchesFilters
  })
  return (
    <div
      className="m-page m-leads-page"
      onTouchStart={(event) => {
        if (window.scrollY === 0) touchY.current = event.touches[0].clientY
      }}
      onTouchEnd={(event) => {
        if (window.scrollY === 0 && event.changedTouches[0].clientY - touchY.current > 80) {
          setRefreshing(true)
          window.setTimeout(() => setRefreshing(false), 750)
        }
      }}
    >
      {refreshing && (
        <div className="m-refresh">
          <span />
          Refreshing leads…
        </div>
      )}
      <div className="m-view-switch">
        {(['List', 'Board', 'Calendar'] as const).map((item) => (
          <button
            className={mode === item ? 'active' : ''}
            onClick={() => setMode(item)}
            key={item}
          >
            {item}
          </button>
        ))}
      </div>
      {mode === 'Board' && <LeadBoard leads={filtered} openLead={openLead} moveLead={moveLead} />}
      {mode === 'Calendar' && <LeadCalendar leads={filtered} openLead={openLead} />}
      {mode === 'List' && (
        <>
          <div className="m-search">
            <Icon name="search" />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search name or phone"
            />
            <button onClick={openFilters} aria-label="Open filters">
              <Icon name="filter" />
            </button>
          </div>
          <div className="m-view-chips">
            {['All', 'My leads', ...(role !== 'Agent' ? ['Unassigned'] : []), 'Overdue'].map(
              (item) => (
                <button
                  className={view === item ? 'active' : ''}
                  onClick={() => setView(item)}
                  key={item}
                >
                  {item}
                </button>
              ),
            )}
          </div>
          <p className="m-swipe-hint">Swipe right to call · Swipe left for actions</p>
          <div className="m-lead-list">
            {filtered.slice(0, visible).map((lead) => (
              <SwipeLeadCard
                lead={lead}
                openLead={openLead}
                openActions={openActions}
                key={lead.id}
              />
            ))}
          </div>
          {visible < filtered.length && (
            <button className="m-load-more" onClick={() => setVisible((count) => count + 8)}>
              Load more leads
            </button>
          )}
          <div
            className="m-scroll-sentinel"
            ref={(node) => {
              if (!node || visible >= filtered.length) return
              const observer = new IntersectionObserver((entries) => {
                if (entries[0].isIntersecting) setVisible((count) => count + 8)
              })
              observer.observe(node)
            }}
          />
        </>
      )}
    </div>
  )
}

function MobileLeadDetail({
  lead,
  role,
  agents,
  tasks,
  onBack,
  onUpdate,
  onAssignment,
  activities,
  openActivity,
  online,
  notify,
  onEdit,
}: {
  lead: Lead
  role: Role
  agents: TeamMember[]
  tasks: TaskItem[]
  onBack: () => void
  onUpdate: (lead: Lead) => void
  onAssignment: (agent: string) => void
  activities: ActivityEntry[]
  openActivity: (type: ActivityEntry['type']) => void
  online: boolean
  notify: (message: string) => void
  onEdit: () => void
}) {
  const [tab, setTab] = useState('Overview')
  const [preview, setPreview] = useState<string | null>(null)
  const [documentFile, setDocumentFile] = useState<File | null>(null)
  const [documentType, setDocumentType] = useState('passport')
  const [uploaded, setUploaded] = useState(false)
  const [privateNote, setPrivateNote] = useState('')
  const [noteSaved, setNoteSaved] = useState(false)
  const upload = (file?: File) => {
    if (!file) return
    setDocumentFile(file)
    const reader = new FileReader()
    reader.onload = () => setPreview(String(reader.result))
    reader.readAsDataURL(file)
  }
  return (
    <div className="m-detail">
      <header className="m-detail-header">
        <div className="m-detail-name">
          <button onClick={onBack} aria-label="Back">
            ‹
          </button>
          <div>
            <strong>
              {lead.flag} {lead.name}
            </strong>
            <select
              value={lead.stage}
              onChange={(event) => onUpdate({ ...lead, stage: event.target.value as Stage })}
            >
              {(Object.keys(stageColors) as Stage[]).map((stage) => (
                <option key={stage}>{stage}</option>
              ))}
            </select>
          </div>
        </div>
        <div className="m-detail-contact">
          <button onClick={() => openActivity('Call')}>
            <Icon name="phone" /> Call
          </button>
          <a href={`https://wa.me/${lead.phone.replace(/\D/g, '')}`} target="_blank">
            <Icon name="message" /> WhatsApp
          </a>
        </div>
      </header>
      <div className="m-segmented">
        {['Overview', 'Timeline', 'Tasks', 'Notes', 'Documents'].map((item) => (
          <button className={tab === item ? 'active' : ''} onClick={() => setTab(item)} key={item}>
            {item}
          </button>
        ))}
      </div>
      <main className="m-detail-body">
        {tab === 'Overview' && (
          <>
            {role !== 'Agent' && (
              <label className="m-mobile-assignment">
                <span>Agent access</span>
                <MobileAgentPicker
                  id={`mobile-agent-${lead.id}`}
                  value={lead.agent}
                  agents={agents}
                  onChange={onAssignment}
                />
                <small>Select Unassigned to revoke the current agent’s access.</small>
              </label>
            )}
            <MobileInfo
              title="Contact"
              onEdit={onEdit}
              rows={[
                ['Phone', lead.phone],
                ['Email', lead.email],
                ['WhatsApp', lead.phone],
              ]}
            />
            <MobileInfo
              title="Profile"
              onEdit={onEdit}
              rows={[
                ['Nationality', `${lead.flag} ${lead.nationality}`],
                ['Residence', lead.residence],
                ['Language', lead.language],
              ]}
            />
            <MobileInfo
              title="Requirements"
              onEdit={onEdit}
              rows={[
                ['Purpose', lead.purpose],
                [
                  'Budget',
                  `${money(lead.budget, lead.currency)}${
                    lead.currency === 'AED'
                      ? ''
                      : ` (≈ ${money(toAED(lead.budget, lead.currency), 'AED')})`
                  }`,
                ],
                ['Preferred area', lead.area],
                ['Bedrooms', lead.bedrooms],
                ['Financing', lead.financing],
              ]}
            />
          </>
        )}
        {tab === 'Timeline' && (
          <section className="m-card m-mobile-timeline">
            <div className="m-activity-actions">
              <button className="m-primary" onClick={() => openActivity('Call')}>
                <Icon name="phone" /> Log call
              </button>
              <button className="m-secondary" onClick={() => openActivity('Email')}>
                <Icon name="message" /> Log email
              </button>
              <button className="m-secondary" onClick={() => openActivity('Meeting')}>
                <Icon name="calendar" /> Log meeting
              </button>
            </div>
            {activities.length === 0 && <p className="m-empty">No mobile activities logged yet.</p>}
            {activities.map((entry, index) => (
              <article key={`${entry.when}-${index}`}>
                <span>
                  <Icon
                    name={
                      entry.type === 'Call'
                        ? 'phone'
                        : entry.type === 'Email'
                          ? 'message'
                          : 'calendar'
                    }
                  />
                </span>
                <div>
                  <strong>{entry.type} logged</strong>
                  <p>{entry.note || 'No note added'}</p>
                  <small>{entry.when}</small>
                </div>
              </article>
            ))}
            <article>
              <span>
                <Icon name="message" />
              </span>
              <div>
                <strong>WhatsApp message sent</strong>
                <p>Shared property brochure and payment plan.</p>
                <small>Yesterday, 4:18 PM</small>
              </div>
            </article>
          </section>
        )}
        {tab === 'Tasks' && (
          <section className="m-card m-detail-tasks">
            {tasks.length === 0 && <p>No tasks for this lead yet.</p>}
            {tasks.slice(0, 4).map((task) => (
              <label key={task.id}>
                <input type="checkbox" defaultChecked={task.done} />
                <span>
                  <strong>{task.title}</strong>
                  <small>{task.due}</small>
                </span>
              </label>
            ))}
          </section>
        )}
        {tab === 'Notes' && (
          <section className="m-card m-private-notes">
            <div>
              <Icon name="lock" />
              <span>
                <strong>Private notes</strong>
                <small>Only you can read this page.</small>
              </span>
            </div>
            <textarea
              value={privateNote}
              onChange={(event) => {
                setPrivateNote(event.target.value)
                setNoteSaved(false)
              }}
              placeholder="Keep personal context and reminders for this lead…"
            />
            <button
              className="m-primary"
              onClick={async () => {
                if (!privateNote.trim()) return
                const result = await savePrivateNoteAction(lead.id, privateNote)
                if (result.ok) {
                  setNoteSaved(true)
                  setPrivateNote('')
                } else {
                  notify(result.error)
                }
              }}
            >
              {noteSaved ? 'Private note saved' : 'Save private note'}
            </button>
          </section>
        )}
        {tab === 'Documents' && (
          <section className="m-card m-documents">
            {preview && role !== 'Agent' ? (
              <Image src={preview} alt="Document preview" width={320} height={200} unoptimized />
            ) : (
              <Icon name="upload" size={34} />
            )}
            <h2>{preview && role !== 'Agent' ? 'Manager preview' : 'Add a document'}</h2>
            <select
              aria-label="Document type"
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
            <div>
              <label className="m-secondary">
                <Icon name="camera" /> Take photo
                <input
                  type="file"
                  accept="image/*"
                  capture="environment"
                  onChange={(event) => upload(event.target.files?.[0])}
                />
              </label>
              <label className="m-secondary">
                <Icon name="upload" /> Choose file
                <input type="file" onChange={(event) => upload(event.target.files?.[0])} />
              </label>
            </div>
            <button
              className="m-primary"
              disabled={!documentFile || !online}
              onClick={async () => {
                if (!documentFile) return
                const formData = new FormData()
                formData.set('file', documentFile)
                formData.set('leadId', String(lead.id))
                formData.set('documentType', documentType)
                const result = await uploadProtectedDocumentAction(formData)
                if (!result.ok) {
                  notify(result.error)
                  return
                }
                setUploaded(true)
                setDocumentFile(null)
                if (role === 'Agent') setPreview(null)
                notify('Document uploaded privately')
              }}
            >
              {uploaded ? 'Uploaded' : 'Upload document'}
            </button>
            <p className="m-sensitive">
              <Icon name="lock" size={16} /> Managers and the admin can review uploads. Agents can
              upload but cannot reopen files.
            </p>
          </section>
        )}
      </main>
    </div>
  )
}

function MobileInfo({
  title,
  rows,
  onEdit,
}: {
  title: string
  rows: string[][]
  onEdit: () => void
}) {
  return (
    <section className="m-card m-info">
      <header>
        <h2>{title}</h2>
        <button onClick={onEdit}>
          <Icon name="edit" /> Edit
        </button>
      </header>
      <div>
        {rows.map(([label, value]) => (
          <p key={label}>
            <span>{label}</span>
            <strong>{value}</strong>
          </p>
        ))}
      </div>
    </section>
  )
}

function MobileTasks({
  tasks,
  setTasks,
}: {
  tasks: typeof initialTasks
  setTasks: React.Dispatch<React.SetStateAction<typeof initialTasks>>
}) {
  return (
    <div className="m-page">
      {(['Overdue', 'Today', 'Upcoming', 'Completed'] as const).map((group) => (
        <section className="m-task-group" key={group}>
          <header>
            <h2>{group}</h2>
            <span>{tasks.filter((task) => task.group === group).length}</span>
          </header>
          {tasks
            .filter((task) => task.group === group)
            .map((task) => (
              <label key={task.id}>
                <button
                  onClick={() =>
                    setTasks(
                      tasks.map((item) =>
                        item.id === task.id
                          ? { ...item, done: !item.done, group: !item.done ? 'Completed' : 'Today' }
                          : item,
                      ),
                    )
                  }
                >
                  {task.done && <Icon name="check" />}
                </button>
                <span>
                  <strong>{task.title}</strong>
                  <small>{task.lead}</small>
                </span>
                <time className={group === 'Overdue' ? 'is-overdue' : ''}>{task.due}</time>
              </label>
            ))}
        </section>
      ))}
    </div>
  )
}

function MobilePipeline({
  leads,
  agents,
  onMove,
  openLead,
}: {
  leads: Lead[]
  agents: TeamMember[]
  onMove: (lead: Lead, stage: Stage) => void
  openLead: (lead: Lead) => void
}) {
  const stages = (Object.keys(stageColors) as Stage[]).filter(
    (stage) => stage !== 'Lost',
  ) as Stage[]
  const [stage, setStage] = useState<Stage>('New')
  const [agent, setAgent] = useState('All agents')
  const [source, setSource] = useState('All sources')
  const touchX = useRef(0)
  const index = stages.indexOf(stage)
  const filtered = leads.filter(
    (lead) =>
      (agent === 'All agents' || lead.agent === agent) &&
      (source === 'All sources' || lead.source === source),
  )
  return (
    <div
      className="m-page"
      onTouchStart={(event) => {
        touchX.current = event.touches[0].clientX
      }}
      onTouchEnd={(event) => {
        const distance = event.changedTouches[0].clientX - touchX.current
        if (distance < -60 && index < stages.length - 1) setStage(stages[index + 1])
        if (distance > 60 && index > 0) setStage(stages[index - 1])
      }}
    >
      <div className="m-pipeline-filters">
        <select value={agent} onChange={(event) => setAgent(event.target.value)}>
          <option>All agents</option>
          {agents
            .filter((member) => member.role === 'Agent')
            .map((member) => (
              <option key={member.id}>{member.name}</option>
            ))}
        </select>
        <select value={source} onChange={(event) => setSource(event.target.value)}>
          <option>All sources</option>
          {sources.map((item) => (
            <option key={item}>{item}</option>
          ))}
        </select>
      </div>
      <div className="m-stage-strip">
        {stages.map((item) => (
          <button
            className={stage === item ? 'active' : ''}
            onClick={() => setStage(item)}
            key={item}
          >
            {item}
            <span>{filtered.filter((lead) => lead.stage === item).length}</span>
          </button>
        ))}
      </div>
      <div className="m-pipeline-heading">
        <div>
          <i style={{ background: stageColors[stage] }} />
          <h2>{stage}</h2>
        </div>
        <span>Swipe to change stage</span>
      </div>
      <div className="m-pipeline-list">
        {filtered
          .filter((lead) => lead.stage === stage)
          .map((lead) => (
            <article className="m-pipeline-card" key={lead.id}>
              <button className="m-pipeline-main" onClick={() => openLead(lead)}>
                <span className="m-flag">{lead.flag}</span>
                <div>
                  <strong>{lead.name}</strong>
                  <small>{lead.area}</small>
                </div>
                <b>
                  <MobileBudget lead={lead} />
                </b>
              </button>
              <div>
                <span>{lead.purpose}</span>
                <select
                  value={lead.stage}
                  onChange={(event) => onMove(lead, event.target.value as Stage)}
                >
                  <option value={lead.stage}>Move to…</option>
                  {stages
                    .filter((item) => item !== lead.stage)
                    .map((item) => (
                      <option value={item} key={item}>
                        {item}
                      </option>
                    ))}
                </select>
              </div>
            </article>
          ))}
      </div>
    </div>
  )
}

function MobileTeam({
  role,
  members,
  onAddUser,
  onUpdateMember,
  notify,
}: {
  role: Role
  members: TeamMember[]
  onAddUser: (name: string, email: string, role: Role) => Promise<string | null>
  onUpdateMember: (member: TeamMember) => void
  notify: (message: string) => void
}) {
  const [selected, setSelected] = useState<TeamMember | null>(null)
  const [adding, setAdding] = useState(false)
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [newRole, setNewRole] = useState<Role>('Agent')
  return (
    <div className="m-page m-team-list">
      {members.map((member) => (
        <button
          className="m-card m-team-profile-card"
          onClick={() => setSelected(member)}
          key={member.id}
        >
          <MobileAvatar name={member.name} />
          <div>
            <strong>{member.name}</strong>
            <span>
              {member.role} · {member.languages.join(', ')}
            </span>
          </div>
          <b>{member.openLeads}</b>
          <Icon name="chevron" />
        </button>
      ))}
      {role === 'Admin' && (
        <button className="m-primary" onClick={() => setAdding(true)}>
          <Icon name="plus" /> Add user
        </button>
      )}
      {selected && (
        <BottomSheet title="Team profile" onClose={() => setSelected(null)}>
          <div className="m-team-profile-sheet">
            <MobileAvatar name={selected.name} />
            <h2>{selected.name}</h2>
            <p>{selected.email}</p>
            <p>{selected.languages.join(' · ')}</p>
            <label>
              Role
              <select
                value={selected.role}
                disabled={role !== 'Admin'}
                onChange={(event) => setSelected({ ...selected, role: event.target.value as Role })}
              >
                <option>Agent</option>
                <option>Manager</option>
                <option>Admin</option>
              </select>
            </label>
            <label className="m-check-row">
              <input
                type="checkbox"
                checked={selected.active}
                disabled={role !== 'Admin'}
                onChange={(event) => setSelected({ ...selected, active: event.target.checked })}
              />
              Active account
            </label>
            {role === 'Admin' && (
              <button
                className="m-primary"
                onClick={() => {
                  onUpdateMember(selected)
                  setSelected(null)
                }}
              >
                Save profile
              </button>
            )}
          </div>
        </BottomSheet>
      )}
      {adding && (
        <BottomSheet title="Add user" onClose={() => setAdding(false)} full>
          <form
            className="m-simple-form"
            onSubmit={async (event) => {
              event.preventDefault()
              if (!name.trim() || !email.includes('@')) return
              const error = await onAddUser(name.trim(), email.trim(), newRole)
              if (error) {
                notify(error)
                return
              }
              notify(`${name.trim()} added · they can sign in with ${email.trim()}`)
              setName('')
              setEmail('')
              setAdding(false)
            }}
          >
            <label>
              Full name
              <input value={name} onChange={(event) => setName(event.target.value)} required />
            </label>
            <label>
              Work email
              <input
                type="email"
                inputMode="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                required
              />
            </label>
            <label>
              Role
              <select value={newRole} onChange={(event) => setNewRole(event.target.value as Role)}>
                <option>Agent</option>
                <option>Manager</option>
                <option>Admin</option>
              </select>
            </label>
            <button className="m-primary">Create user</button>
          </form>
        </BottomSheet>
      )}
    </div>
  )
}

function MobileSettings({
  role,
  userEmail,
  notify,
}: {
  role: Role
  userEmail: string
  notify: (message: string) => void
}) {
  const [theme, setTheme] = useState<'Light' | 'Dark' | 'System'>(
    () => (localStorage.getItem('svish-theme') as 'Light' | 'Dark' | 'System') || 'System',
  )
  const [language, setLanguage] = useState<'English' | 'العربية'>('English')
  const [passwordOpen, setPasswordOpen] = useState(false)
  const [termsOpen, setTermsOpen] = useState(false)
  const [biometricSupported, setBiometricSupported] = useState(false)
  const [biometricEnabled, setBiometricEnabled] = useState(
    () => localStorage.getItem('svish-biometric-enabled') === 'true',
  )
  const [channels, setChannels] = useState({
    push: true,
    email: false,
    whatsapp: false,
    mute: false,
  })
  const [types, setTypes] = useState({
    leads: true,
    followups: true,
    meetings: true,
    broadcasts: false,
  })
  const [crmStages, setCrmStages] = useState<string[]>(() => {
    const saved = localStorage.getItem('svish-mobile-stages')
    return saved ? JSON.parse(saved) : Object.keys(stageColors)
  })
  const [crmSources, setCrmSources] = useState<string[]>(() => {
    const saved = localStorage.getItem('svish-mobile-sources')
    return saved ? JSON.parse(saved) : sources
  })

  useEffect(() => {
    localStorage.setItem('svish-theme', theme)
    document.documentElement.dataset.mobileTheme = theme.toLowerCase()
  }, [theme])

  useEffect(() => {
    localStorage.setItem('svish-mobile-stages', JSON.stringify(crmStages))
    localStorage.setItem('svish-mobile-sources', JSON.stringify(crmSources))
  }, [crmStages, crmSources])

  useEffect(() => {
    document.documentElement.dir = language === 'العربية' ? 'rtl' : 'ltr'
    document.documentElement.lang = language === 'العربية' ? 'ar' : 'en'
    return () => {
      document.documentElement.dir = 'ltr'
    }
  }, [language])

  useEffect(() => {
    const checkBiometrics = async () => {
      if (!window.isSecureContext || !('PublicKeyCredential' in window)) return
      try {
        setBiometricSupported(
          await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable(),
        )
      } catch {
        setBiometricSupported(false)
      }
    }
    void checkBiometrics()
  }, [])

  const setupBiometrics = async () => {
    if (!biometricSupported) {
      notify('This device does not expose a supported biometric authenticator')
      return
    }
    if (biometricEnabled) {
      setBiometricEnabled(false)
      localStorage.removeItem('svish-biometric-enabled')
      localStorage.removeItem('svish-biometric-email')
      notify('Biometric unlock disabled')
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
        notify('Biometric unlock enabled on this device')
      }
    } catch {
      notify('Biometric setup was cancelled or is unavailable in this browser')
    }
  }

  const toggleChannel = (key: keyof typeof channels) => {
    if (key === 'email' || key === 'whatsapp') {
      notify(`${key === 'email' ? 'Email' : 'WhatsApp'} delivery is being activated`)
      return
    }
    if (key === 'mute') {
      const muted = !channels.mute
      setChannels({ ...channels, mute: muted, push: muted ? false : channels.push })
      notify(muted ? 'All notifications muted' : 'Notifications restored')
      return
    }
    setChannels({ ...channels, [key]: !channels[key], mute: false })
  }

  const Toggle = ({ active, disabled = false }: { active: boolean; disabled?: boolean }) => (
    <span className={`m-settings-toggle ${active ? 'active' : ''} ${disabled ? 'disabled' : ''}`}>
      <i />
    </span>
  )

  return (
    <div className="m-page m-preference-settings">
      <section className="m-settings-block">
        <h2>APPEARANCE</h2>
        <div className="m-settings-segment">
          {(['Light', 'Dark', 'System'] as const).map((option) => (
            <button
              className={theme === option ? 'active' : ''}
              onClick={() => {
                setTheme(option)
                notify(`${option} appearance selected`)
              }}
              key={option}
            >
              {option}
            </button>
          ))}
        </div>
      </section>

      <section className="m-settings-block">
        <h2>LANGUAGE</h2>
        <div className="m-settings-segment m-language-segment">
          {(['English', 'العربية'] as const).map((option) => (
            <button
              className={language === option ? 'active' : ''}
              onClick={() => {
                setLanguage(option)
                notify(
                  option === 'English' ? 'Language set to English' : 'تم تغيير اللغة إلى العربية',
                )
              }}
              key={option}
            >
              {option}
            </button>
          ))}
        </div>
      </section>

      <section className="m-settings-block">
        <h2>CHANNELS</h2>
        <div className="m-settings-list">
          <button onClick={() => toggleChannel('push')}>
            <Icon name="bell" />
            <span>
              <strong>Push</strong>
              <small>In-app & device alerts</small>
            </span>
            <Toggle active={channels.push} />
          </button>
          <button onClick={() => toggleChannel('email')}>
            <Icon name="message" />
            <span>
              <strong>Email</strong>
              <small>Activating soon</small>
            </span>
            <Toggle active={channels.email} disabled />
          </button>
          <button onClick={() => toggleChannel('whatsapp')}>
            <Icon name="message" />
            <span>
              <strong>WhatsApp</strong>
              <small>Activating soon</small>
            </span>
            <Toggle active={channels.whatsapp} disabled />
          </button>
          <button onClick={() => toggleChannel('mute')}>
            <Icon name="x" />
            <span>
              <strong>Mute all</strong>
              <small>Silence every notification</small>
            </span>
            <Toggle active={channels.mute} />
          </button>
        </div>
        <div className="m-settings-alert">
          <Icon name="bell" />
          <p>
            Email and WhatsApp delivery are being set up — we’ll switch these on automatically. Push
            works today.
          </p>
        </div>
      </section>

      <section className="m-settings-block">
        <h2>BY TYPE</h2>
        <div className="m-settings-list">
          {[
            ['leads', 'New leads', 'When a lead is assigned to you', 'users'],
            ['followups', 'Follow-up reminders', 'Due & overdue follow-ups', 'calendar'],
            ['meetings', 'Meetings', 'Upcoming & scheduled meetings', 'phone'],
            ['broadcasts', 'Broadcasts', 'Team-wide announcements', 'edit'],
          ].map(([key, title, note, icon]) => (
            <button
              onClick={() => setTypes({ ...types, [key]: !types[key as keyof typeof types] })}
              key={key}
            >
              <Icon name={icon} />
              <span>
                <strong>{title}</strong>
                <small>{note}</small>
              </span>
              <Toggle active={types[key as keyof typeof types]} />
            </button>
          ))}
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
                We’ll email a secure link to {userEmail} so you can choose a new password. If you
                sign in with Google, manage your password in your Google account instead.
              </p>
              <button className="m-primary">Email me a reset link</button>
            </form>
          )}
          <button onClick={setupBiometrics}>
            <Icon name="lock" />
            <span>
              <strong>Face / fingerprint unlock</strong>
              <small>
                {biometricSupported ? 'Available on this device' : 'Not supported on this device'}
              </small>
            </span>
            <Toggle active={biometricEnabled} disabled={!biometricSupported} />
          </button>
        </div>
      </section>

      <section className="m-settings-block">
        <h2>ABOUT</h2>
        <div className="m-settings-list">
          <div>
            <Icon name="settings" />
            <span>
              <strong>Version</strong>
            </span>
            <em>3.0.0</em>
          </div>
          <button onClick={() => setTermsOpen(!termsOpen)}>
            <Icon name="document" />
            <span>
              <strong>Terms & privacy</strong>
            </span>
            <Icon name="chevron" />
          </button>
          {termsOpen && (
            <div className="m-terms-copy">
              Svish Realty CRM keeps client information private and available only to authorised
              staff. Sensitive identity documents are encrypted and access is logged.
            </div>
          )}
        </div>
      </section>
      {role === 'Admin' && (
        <section className="m-settings-block">
          <h2>CRM CONFIGURATION</h2>
          <div className="m-crm-config">
            <h3>Pipeline stages</h3>
            {crmStages.map((stage, index) => (
              <div key={`${stage}-${index}`}>
                <input
                  value={stage}
                  onChange={(event) =>
                    setCrmStages(
                      crmStages.map((item, itemIndex) =>
                        itemIndex === index ? event.target.value : item,
                      ),
                    )
                  }
                />
                <button
                  onClick={() =>
                    setCrmStages(crmStages.filter((_, itemIndex) => itemIndex !== index))
                  }
                >
                  <Icon name="x" />
                </button>
              </div>
            ))}
            <button onClick={() => setCrmStages([...crmStages, 'New stage'])}>
              <Icon name="plus" /> Add stage
            </button>
            <h3>Lead sources</h3>
            {crmSources.map((source, index) => (
              <div key={`${source}-${index}`}>
                <input
                  value={source}
                  onChange={(event) =>
                    setCrmSources(
                      crmSources.map((item, itemIndex) =>
                        itemIndex === index ? event.target.value : item,
                      ),
                    )
                  }
                />
                <button
                  onClick={() =>
                    setCrmSources(crmSources.filter((_, itemIndex) => itemIndex !== index))
                  }
                >
                  <Icon name="x" />
                </button>
              </div>
            ))}
            <button onClick={() => setCrmSources([...crmSources, 'New source'])}>
              <Icon name="plus" /> Add source
            </button>
          </div>
        </section>
      )}
    </div>
  )
}

function QuickActions({ choose }: { choose: (sheet: Sheet) => void }) {
  const actions: Array<[Sheet, string, string, string]> = [
    ['lead', 'Add lead', 'Capture a new enquiry', 'users'],
    ['call', 'Log a call', 'Save call notes and a follow-up', 'phone'],
    ['email', 'Log an email', 'Record email notes in the timeline', 'message'],
    ['meeting', 'Log a meeting', 'Save meeting notes and next steps', 'calendar'],
    ['task', 'Add task', 'Set a reminder', 'check'],
    ['note', 'Add note', 'Save a quick client note', 'edit'],
  ]
  return (
    <div className="m-quick-list">
      {actions.map(([sheet, label, note, icon]) => (
        <button onClick={() => choose(sheet)} key={label}>
          <span>
            <Icon name={icon} />
          </span>
          <div>
            <strong>{label}</strong>
            <small>{note}</small>
          </div>
          <Icon name="chevron" />
        </button>
      ))}
    </div>
  )
}

function LogActivitySheet({
  type,
  leads,
  selectedLead,
  online,
  onClose,
  onSave,
}: {
  type: ActivityEntry['type']
  leads: Lead[]
  selectedLead: Lead | null
  online: boolean
  onClose: () => void
  onSave: (lead: Lead, type: ActivityEntry['type'], note: string, followup: string) => void
}) {
  const [leadId, setLeadId] = useState(selectedLead?.id ?? leads[0]?.id)
  const [note, setNote] = useState('')
  const [followup, setFollowup] = useState('Tomorrow')
  const noteRef = useRef<HTMLInputElement>(null)
  useEffect(() => noteRef.current?.focus(), [])
  const lead = leads.find((item) => item.id === leadId)
  return (
    <BottomSheet
      title={`Log ${type === 'Email' ? 'an email' : `a ${type.toLowerCase()}`}`}
      onClose={onClose}
      full
    >
      <form
        className="m-call-form"
        onSubmit={(event) => {
          event.preventDefault()
          if (lead) onSave(lead, type, note, followup)
        }}
      >
        <label>
          Lead
          <select value={leadId} onChange={(event) => setLeadId(Number(event.target.value))}>
            {leads.map((item) => (
              <option value={item.id} key={item.id}>
                {item.name} · {item.phone}
              </option>
            ))}
          </select>
        </label>
        <label>
          Notes <span>Shown in the lead timeline</span>
          <input
            ref={noteRef}
            value={note}
            onChange={(event) => setNote(event.target.value)}
            placeholder={`What happened during this ${type.toLowerCase()}?`}
            required
          />
        </label>
        <fieldset>
          <legend>Next follow-up</legend>
          <div className="m-followup-chips">
            {['Tomorrow', 'In 3 days', 'Next week', 'Pick a date'].map((item) => (
              <button
                type="button"
                className={followup === item ? 'active' : ''}
                onClick={() => setFollowup(item)}
                key={item}
              >
                {item}
              </button>
            ))}
          </div>
          {followup === 'Pick a date' && <input type="date" aria-label="Follow-up date" />}
        </fieldset>
        <button className="m-primary m-save-call" disabled={!online}>
          {online ? `Save ${type.toLowerCase()}` : 'Reconnect to save'}
        </button>
      </form>
    </BottomSheet>
  )
}

function QuickLeadSheet({
  online,
  onClose,
  onSave,
}: {
  online: boolean
  onClose: () => void
  onSave: (
    name: string,
    phone: string,
    nationality: string,
    source: string,
    purpose: Lead['purpose'],
    budget: number,
    residence: string,
  ) => void
}) {
  const [more, setMore] = useState(false)
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const { phoneIso, countryCode, residence, choosePhoneCountry, chooseResidence } =
    useCountryPair({})
  const [nationality, setNationality] = useState('Indian')
  const [source, setSource] = useState('Bayut')
  const [purpose, setPurpose] = useState<Lead['purpose']>('Investment')
  const [budget, setBudget] = useState('')
  return (
    <BottomSheet title="Quick lead capture" onClose={onClose} full>
      <form
        className="m-quick-lead"
        onSubmit={(event) => {
          event.preventDefault()
          onSave(
            name,
            `${countryCode} ${phone.trim()}`,
            nationality,
            source,
            purpose,
            Number(budget),
            residence,
          )
        }}
      >
        <label>
          Full name
          <input
            required
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="Client name"
            autoFocus
          />
        </label>
        <label>
          Phone
          <div className="m-phone-field">
            <CountryPicker
              label="Country code"
              display="dial"
              variant="sheet"
              value={phoneIso}
              onChange={choosePhoneCountry}
            />
            <input
              required
              type="tel"
              inputMode="tel"
              value={phone}
              onChange={(event) => setPhone(event.target.value)}
              placeholder="Phone number"
            />
          </div>
        </label>
        <div className="m-form-two">
          <label>
            Nationality
            <select value={nationality} onChange={(event) => setNationality(event.target.value)}>
              <option>Indian</option>
              <option>Sri Lankan</option>
              <option>British</option>
              <option>Russian</option>
              <option>Emirati</option>
            </select>
          </label>
          <label>
            Source
            <select value={source} onChange={(event) => setSource(event.target.value)}>
              {sources.map((item) => (
                <option key={item}>{item}</option>
              ))}
            </select>
          </label>
        </div>
        <label>
          Purpose
          <select
            value={purpose}
            onChange={(event) => setPurpose(event.target.value as Lead['purpose'])}
          >
            <option>Investment</option>
            <option>End-use</option>
            <option>Both</option>
          </select>
        </label>
        <label>
          Budget (AED)
          <input
            required
            type="number"
            inputMode="numeric"
            value={budget}
            onChange={(event) => setBudget(event.target.value)}
            placeholder="1,500,000"
          />
        </label>
        <button type="button" className="m-more-details" onClick={() => setMore(!more)}>
          {more ? 'Hide extra details' : 'Add more details'} <Icon name="chevron" />
        </button>
        {more && (
          <div className="m-expanded-fields">
            <label>
              Email
              <input type="email" inputMode="email" placeholder="name@example.com" />
            </label>
            <label>
              WhatsApp
              <input type="tel" inputMode="tel" placeholder={`Same as phone (${countryCode})`} />
            </label>
            <div className="m-form-two">
              <label>
                Country of residence
                <CountryPicker
                  label="Country of residence"
                  display="name"
                  variant="sheet"
                  value={countryByName(residence)?.iso ?? ''}
                  fallbackLabel={residence}
                  onChange={(iso) => chooseResidence(countryByIso(iso)!.name)}
                />
              </label>
              <label>
                Preferred language
                <select>
                  <option>English</option>
                  <option>Hindi</option>
                  <option>Sinhala</option>
                  <option>Tamil</option>
                  <option>Russian</option>
                </select>
              </label>
            </div>
            <div className="m-form-two">
              <label>
                Financing
                <select>
                  <option>Cash</option>
                  <option>Mortgage</option>
                  <option>Unknown</option>
                </select>
              </label>
              <label>
                Currency
                <select>
                  <option>AED</option>
                  <option>USD</option>
                  <option>INR</option>
                  <option>LKR</option>
                  <option>GBP</option>
                  <option>EUR</option>
                </select>
              </label>
            </div>
            <label>
              Preferred area
              <select>
                {areas.map((area) => (
                  <option key={area}>{area}</option>
                ))}
              </select>
            </label>
            <label>
              Bedrooms
              <select>
                <option>Studio</option>
                <option>1 BR</option>
                <option>2 BR</option>
                <option>3 BR</option>
              </select>
            </label>
            <label>
              Campaign or listing reference
              <input placeholder="Optional source detail" />
            </label>
            <label className="m-check-row">
              <input type="checkbox" /> Interested in Golden Visa
            </label>
          </div>
        )}
        <button className="m-primary m-save-call" disabled={!online}>
          {online ? 'Add lead' : 'Reconnect to save'}
        </button>
      </form>
    </BottomSheet>
  )
}

function EditLeadSheet({
  lead,
  online,
  onClose,
  onSave,
}: {
  lead: Lead
  online: boolean
  onClose: () => void
  onSave: (lead: Lead) => void
}) {
  const [name, setName] = useState(lead.name)
  const [phone, setPhone] = useState(lead.phone)
  const [email, setEmail] = useState(lead.email)
  const [budget, setBudget] = useState(String(lead.budget))
  const [purpose, setPurpose] = useState<Lead['purpose']>(lead.purpose)
  return (
    <BottomSheet title="Edit lead" onClose={onClose} full>
      <form
        className="m-quick-lead"
        onSubmit={(event) => {
          event.preventDefault()
          onSave({ ...lead, name, phone, email, budget: Number(budget), purpose })
        }}
      >
        <label>
          Full name
          <input value={name} onChange={(event) => setName(event.target.value)} required />
        </label>
        <label>
          Phone
          <input
            type="tel"
            inputMode="tel"
            value={phone}
            onChange={(event) => setPhone(event.target.value)}
            required
          />
        </label>
        <label>
          Email
          <input
            type="email"
            inputMode="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
          />
        </label>
        <label>
          Budget
          <input
            type="number"
            inputMode="numeric"
            value={budget}
            onChange={(event) => setBudget(event.target.value)}
          />
        </label>
        <label>
          Purpose
          <select
            value={purpose}
            onChange={(event) => setPurpose(event.target.value as Lead['purpose'])}
          >
            <option>Investment</option>
            <option>End-use</option>
            <option>Both</option>
          </select>
        </label>
        <button className="m-primary" disabled={!online}>
          Save changes
        </button>
      </form>
    </BottomSheet>
  )
}

export default function MobileApp({
  leads,
  setLeads,
  role,
  userName,
  userEmail,
  teamMembers,
  tasks: initialTaskList,
  onAddUser,
  onUpdateTeamMember,
  onPersistLead,
  onLogout,
}: MobileAppProps) {
  const [page, setPage] = useState<MobilePage>('home')
  const [sheet, setSheet] = useState<Sheet>(null)
  const [selected, setSelected] = useState<Lead | null>(null)
  const [actionLead, setActionLead] = useState<Lead | null>(null)
  const [activities, setActivities] = useState<Record<string, ActivityEntry[]>>({})
  const [toast, setToast] = useState('')
  const [online, setOnline] = useState(navigator.onLine)
  const [feature, setFeature] = useState<FeatureKey | null>(null)
  const [checkedIn, setCheckedIn] = useState(false)
  const [tasks, setTasks] = useState<TaskItem[]>(initialTaskList)
  const [sheetDue, setSheetDue] = useState<DueValue>({ date: '', time: '' })
  const [sheetSaving, setSheetSaving] = useState(false)
  useEffect(() => {
    if (sheet === 'task') setSheetDue({ date: dateKey(new Date()), time: '17:00' })
  }, [sheet])
  const [filters, setFilters] = useState<LeadFilters>({
    stage: 'All stages',
    source: 'All sources',
    agent: 'All agents',
    overdue: false,
  })

  useEffect(() => {
    const update = () => setOnline(navigator.onLine)
    document.documentElement.dataset.mobileTheme =
      localStorage.getItem('svish-theme')?.toLowerCase() || 'system'
    window.addEventListener('online', update)
    window.addEventListener('offline', update)
    return () => {
      window.removeEventListener('online', update)
      window.removeEventListener('offline', update)
    }
  }, [])

  const visibleLeads = useMemo(
    () => (role === 'Agent' ? leads.filter((lead) => lead.agent === userName) : leads),
    [leads, role, userName],
  )
  const notify = (message: string) => {
    setToast(message)
    window.setTimeout(() => setToast(''), 2400)
  }
  const updateLead = (next: Lead) => {
    void onPersistLead(next, 'Lead details updated').then((saved) => {
      if (saved) setSelected(next)
    })
  }
  const saveActivity = (
    lead: Lead,
    type: ActivityEntry['type'],
    note: string,
    followup: string,
  ) => {
    const when = new Intl.DateTimeFormat('en-GB', { hour: 'numeric', minute: '2-digit' }).format(
      new Date(),
    )
    setActivities((current) => ({
      ...current,
      [String(lead.id)]: [
        { type, note, when: `Today, ${when}` },
        ...(current[String(lead.id)] ?? []),
      ],
    }))
    const followupDate = new Date()
    followupDate.setDate(
      followupDate.getDate() + (followup === 'Tomorrow' ? 1 : followup === 'In 3 days' ? 3 : 7),
    )
    void saveActivityAction(lead.id, type, note, followupDate.toISOString()).then((result) => {
      if (!result.ok) {
        notify(result.error)
        return
      }
      const next = {
        ...lead,
        lastContacted: 'Just now',
        nextFollowUp: followup,
        nextFollowUpISO: followupDate.toISOString(),
        overdue: false,
      }
      setLeads((items) => items.map((item) => (item.id === lead.id ? next : item)))
      if (selected?.id === lead.id) setSelected(next)
      setSheet(null)
      notify(`${type} logged and follow-up updated`)
    })
  }
  const saveLead = (
    name: string,
    phone: string,
    nationality: string,
    source: string,
    purpose: Lead['purpose'],
    budget: number,
    residence: string,
  ) => {
    const seed = leads[0] ?? initialLeads[0]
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
    const next: Lead = {
        ...seed,
        // Don't copy another client's contact details or follow-up date into a new lead.
        email: '',
        agentId: null,
        nextFollowUpISO: null,
        sourceDetail: '',
        id: `new-${crypto.randomUUID()}`,
        name,
        phone,
        nationality,
        flag,
        residence,
        source,
        purpose,
        budget,
        currency: 'AED',
        stage: 'New',
        agent: role === 'Agent' ? userName : 'Unassigned',
        nextFollowUp: 'Tomorrow',
        lastContacted: 'Just now',
        overdue: false,
      }
    void onPersistLead(next, 'Lead added successfully').then((saved) => {
      if (saved) setSheet(null)
    })
  }
  const navigate = (next: MobilePage) => {
    setPage(next)
    setSelected(null)
    setSheet(null)
    window.scrollTo({ top: 0 })
  }

  if (feature) {
    return (
      <div className="mobile-app">
        {!online && <OfflineBanner onRetry={() => window.location.reload()} />}
        <FeaturePage
          feature={feature}
          role={role}
          leads={visibleLeads}
          onBack={() => setFeature(null)}
          notify={notify}
        />
        {toast && <div className="m-toast">{toast}</div>}
      </div>
    )
  }

  if (selected) {
    return (
      <div className="mobile-app">
        {!online && <OfflineBanner onRetry={() => window.location.reload()} />}
        <MobileLeadDetail
          lead={selected}
          role={role}
          agents={teamMembers}
          tasks={tasks.filter((task) => task.lead === selected.name)}
          onBack={() => setSelected(null)}
          onUpdate={updateLead}
          onAssignment={(agent) => {
            const next = { ...selected, agent }
            void onPersistLead(
              next,
              agent === 'Unassigned'
                ? `Agent access revoked for ${selected.name}`
                : `${selected.name} assigned to ${agent}`,
            ).then((saved) => {
              if (saved) setSelected(next)
            })
          }}
          activities={activities[String(selected.id)] ?? []}
          openActivity={(type) =>
            setSheet(type === 'Call' ? 'call' : type === 'Email' ? 'email' : 'meeting')
          }
          online={online}
          notify={notify}
          onEdit={() => setSheet('edit')}
        />
        {(['call', 'email', 'meeting'] as const).includes(
          sheet as 'call' | 'email' | 'meeting',
        ) && (
          <LogActivitySheet
            type={sheet === 'email' ? 'Email' : sheet === 'meeting' ? 'Meeting' : 'Call'}
            leads={visibleLeads}
            selectedLead={selected}
            online={online}
            onClose={() => setSheet(null)}
            onSave={saveActivity}
          />
        )}
        {sheet === 'edit' && (
          <EditLeadSheet
            lead={selected}
            online={online}
            onClose={() => setSheet(null)}
            onSave={(lead) => {
              updateLead(lead)
              setSheet(null)
              notify('Lead details updated')
            }}
          />
        )}
        {toast && <div className="m-toast">{toast}</div>}
      </div>
    )
  }

  return (
    <div className="mobile-app">
      {!online && <OfflineBanner onRetry={() => window.location.reload()} />}
      <header className={`m-topbar ${page === 'home' ? 'm-topbar-home' : ''}`}>
        <div className="m-topbar-title">
          {page === 'home' ? (
            <Image
              className="m-top-logo"
              src="/svish-realty-logo.png"
              alt="Svish Realty"
              width={300}
              height={112}
              priority
              unoptimized
            />
          ) : (
            <span>SVISH REALTY</span>
          )}
          {page !== 'home' && <h1>{titles[page]}</h1>}
        </div>
        {page === 'home' && (
          <button aria-label="Open lead search" onClick={() => navigate('leads')}>
            <Icon name="search" />
          </button>
        )}
      </header>
      <main className="m-main">
        {page === 'home' && (
          <MobileHome
            leads={visibleLeads}
            role={role}
            agents={teamMembers}
            openLead={setSelected}
            onAssign={(lead, agent) => {
              void onPersistLead(
                { ...lead, agent },
                agent === 'Unassigned'
                  ? `${lead.name} access revoked`
                  : `${lead.name} assigned to ${agent}`,
              )
            }}
          />
        )}
        {page === 'leads' && (
          <MobileLeads
            leads={visibleLeads}
            role={role}
            currentUserName={userName}
            filters={filters}
            openLead={setSelected}
            openFilters={() => setSheet('filters')}
            openActions={(lead) => {
              setActionLead(lead)
              setSheet('actions')
            }}
            moveLead={(lead, stage) => {
              void onPersistLead({ ...lead, stage }, `Moved ${lead.name} to ${stage}`)
            }}
          />
        )}
        {page === 'tasks' && <MobileTasks tasks={tasks} setTasks={setTasks} />}
        {page === 'pipeline' && (
          <MobilePipeline
            leads={visibleLeads}
            agents={teamMembers}
            openLead={setSelected}
            onMove={(lead, stage) => {
              void onPersistLead({ ...lead, stage }, `Moved ${lead.name} to ${stage}`)
            }}
          />
        )}
        {page === 'team' && role !== 'Agent' && (
          <MobileTeam
            role={role}
            members={teamMembers}
            onAddUser={onAddUser}
            onUpdateMember={onUpdateTeamMember}
            notify={notify}
          />
        )}
        {page === 'settings' && (
          <MobileSettings role={role} userEmail={userEmail} notify={notify} />
        )}
        {page === 'more' && (
          <MobileMore
            role={role}
            userName={userName}
            checkedIn={checkedIn}
            openFeature={setFeature}
            openProfile={() => navigate('profile')}
            openTeam={() => navigate('team')}
            openSettings={() => navigate('settings')}
            onCheckIn={() => {
              setCheckedIn(!checkedIn)
              notify(checkedIn ? 'Checked out for the day' : 'Checked in for the day')
            }}
            onLogout={onLogout}
          />
        )}
        {page === 'profile' && (
          <div className="m-page m-profile">
            <MobileAvatar name={userName} />
            <h2>{userName}</h2>
            <p>{role} · Svish Realty</p>
            <p>{userEmail}</p>
            <div className="m-profile-session">
              <Icon name="lock" />
              <span>This session is signed in with {role.toLowerCase()} permissions.</span>
            </div>
          </div>
        )}
      </main>
      <nav className="m-bottom-nav">
        <button className={page === 'home' ? 'active' : ''} onClick={() => navigate('home')}>
          <Icon name="grid" />
          <span>Home</span>
        </button>
        <button className={page === 'leads' ? 'active' : ''} onClick={() => navigate('leads')}>
          <Icon name="users" />
          <span>Leads</span>
        </button>
        <button
          className="m-fab"
          onClick={() => {
            setActionLead(null)
            setSheet('quick')
          }}
          aria-label="Quick actions"
        >
          <Icon name="plus" size={26} />
        </button>
        <button
          className={page === 'pipeline' ? 'active' : ''}
          onClick={() => navigate('pipeline')}
        >
          <Icon name="pipeline" />
          <span>Pipeline</span>
        </button>
        <button
          className={['more', 'team', 'settings', 'profile'].includes(page) ? 'active' : ''}
          onClick={() => navigate('more')}
        >
          <Icon name="more" />
          <span>More</span>
        </button>
      </nav>
      {sheet === 'quick' && (
        <BottomSheet title="Quick actions" onClose={() => setSheet(null)}>
          <QuickActions choose={setSheet} />
        </BottomSheet>
      )}
      {sheet === 'filters' && (
        <BottomSheet title="Filter leads" onClose={() => setSheet(null)}>
          <div className="m-filter-sheet">
            <label>
              Stage
              <select
                value={filters.stage}
                onChange={(event) => setFilters({ ...filters, stage: event.target.value })}
              >
                <option>All stages</option>
                {Object.keys(stageColors).map((stage) => (
                  <option key={stage}>{stage}</option>
                ))}
              </select>
            </label>
            <label>
              Source
              <select
                value={filters.source}
                onChange={(event) => setFilters({ ...filters, source: event.target.value })}
              >
                <option>All sources</option>
                {sources.map((source) => (
                  <option key={source}>{source}</option>
                ))}
              </select>
            </label>
            <label>
              Assigned agent
              <select
                value={filters.agent}
                onChange={(event) => setFilters({ ...filters, agent: event.target.value })}
              >
                <option>All agents</option>
                {teamMembers.map((member) => (
                  <option key={member.id}>{member.name}</option>
                ))}
              </select>
            </label>
            <label className="m-check-row">
              <input
                type="checkbox"
                checked={filters.overdue}
                onChange={(event) => setFilters({ ...filters, overdue: event.target.checked })}
              />{' '}
              Follow-up overdue only
            </label>
            <button className="m-primary" onClick={() => setSheet(null)}>
              Show results
            </button>
          </div>
        </BottomSheet>
      )}
      {sheet === 'actions' && actionLead && (
        <BottomSheet title={actionLead.name} onClose={() => setSheet(null)}>
          <div className="m-action-menu">
            <a href={`https://wa.me/${actionLead.phone.replace(/\D/g, '')}`} target="_blank">
              <Icon name="message" /> WhatsApp
            </a>
            <button onClick={() => setSheet('call')}>
              <Icon name="phone" /> Log a call
            </button>
            <button onClick={() => setSheet('email')}>
              <Icon name="message" /> Log an email
            </button>
            <button onClick={() => setSheet('meeting')}>
              <Icon name="calendar" /> Log a meeting
            </button>
            <label>
              <Icon name="pipeline" />
              <select
                value=""
                onChange={(event) => {
                  setLeads((items) =>
                    items.map((item) =>
                      item.id === actionLead.id
                        ? { ...item, stage: event.target.value as Stage }
                        : item,
                    ),
                  )
                  setSheet(null)
                }}
              >
                <option value="" disabled>
                  Change stage
                </option>
                {Object.keys(stageColors).map((stage) => (
                  <option key={stage}>{stage}</option>
                ))}
              </select>
            </label>
            <button
              onClick={() => {
                setLeads((items) =>
                  items.map((item) =>
                    item.id === actionLead.id
                      ? { ...item, nextFollowUp: 'Tomorrow', overdue: false }
                      : item,
                  ),
                )
                setSheet(null)
                notify('Follow-up snoozed until tomorrow')
              }}
            >
              <Icon name="calendar" /> Snooze follow-up
            </button>
          </div>
        </BottomSheet>
      )}
      {(['call', 'email', 'meeting'] as const).includes(sheet as 'call' | 'email' | 'meeting') && (
        <LogActivitySheet
          type={sheet === 'email' ? 'Email' : sheet === 'meeting' ? 'Meeting' : 'Call'}
          leads={visibleLeads}
          selectedLead={actionLead}
          online={online}
          onClose={() => setSheet(null)}
          onSave={saveActivity}
        />
      )}
      {sheet === 'lead' && (
        <QuickLeadSheet online={online} onClose={() => setSheet(null)} onSave={saveLead} />
      )}
      {(sheet === 'task' || sheet === 'note') && (
        <BottomSheet
          title={sheet === 'task' ? 'Add task' : 'Add note'}
          onClose={() => setSheet(null)}
        >
          <form
            className="m-simple-form"
            onSubmit={async (event) => {
              event.preventDefault()
              const form = new FormData(event.currentTarget)
              if (sheet === 'task') {
                if (!sheetDue.date) return notify('Pick a due date')
                const title = String(form.get('entry') || '').trim() || 'New task'
                const dueAt = dueToISO(sheetDue)
                setSheetSaving(true)
                const result = await saveTaskAction(null, title, dueAt)
                setSheetSaving(false)
                if (!result.ok) return notify(result.error)
                setTasks([
                  ...tasks,
                  {
                    id: result.data,
                    title,
                    lead: 'General',
                    group: groupForDue(sheetDue),
                    due: formatDueLabel(sheetDue),
                    dueAt,
                    done: false,
                  },
                ])
              }
              setSheet(null)
              notify(sheet === 'task' ? 'Task added' : 'Note saved')
            }}
          >
            <label>
              {sheet === 'task' ? 'Task' : 'Note'}
              <input
                name="entry"
                autoFocus
                placeholder={sheet === 'task' ? 'What needs to be done?' : 'Write a quick note…'}
              />
            </label>
            {sheet === 'task' && (
              <label>
                Due
                <DueDateTimePicker value={sheetDue} onChange={setSheetDue} large />
              </label>
            )}
            <button className="m-primary" disabled={!online || sheetSaving}>
              Save
            </button>
          </form>
        </BottomSheet>
      )}
      {toast && <div className="m-toast">{toast}</div>}
    </div>
  )
}
