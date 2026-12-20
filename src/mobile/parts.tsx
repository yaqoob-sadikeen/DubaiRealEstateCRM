'use client'

import Image from 'next/image'
import { useEffect, useState } from 'react'
import { Icon } from '@/components/Icon'
import { Lead, Stage, stageColors, TeamMember } from '@/data/mockData'
import { assignableMembers, ownerLabel } from '@/lib/crm-insights'
import { type ActivityKind } from '@/lib/crm-types'
import { PersonAvatar } from '@/components/realestate/ProfilePhoto'
import { addDaysToKey, dubaiDayKey, isoFromDubai } from '@/lib/dubai-time'
import { formatMoney, toAED } from '@/lib/money'

export type MobilePage = 'home' | 'leads' | 'tasks' | 'pipeline' | 'team' | 'settings' | 'profile' | 'more'
export type Sheet = 'quick' | 'filters' | 'log' | 'lead' | 'task' | 'note' | 'edit' | 'actions' | 'lost' | 'convert' | null
export type LeadFilters = { stage: string; source: string; agentId: string; overdue: boolean }

export const ALL_STAGES = Object.keys(stageColors) as Stage[]
export const LOST_REASONS = [
  'Budget mismatch',
  'Purchased elsewhere',
  'Unable to contact',
  'Timeline changed',
  'Not interested',
  'Duplicate enquiry',
]
export const LOG_TYPES: ActivityKind[] = ['call', 'whatsapp', 'email', 'meeting', 'viewing', 'note']
export const ACTIVITY_ICONS: Record<ActivityKind, string> = {
  note: 'edit',
  call: 'phone',
  whatsapp: 'message',
  email: 'message',
  meeting: 'calendar',
  viewing: 'calendar',
}

export const sameId = (a: unknown, b: unknown) => a != null && b != null && String(a) === String(b)
/** Copies a team member's identity onto a lead as its owner. */
export const withAgent = (lead: Lead, member: TeamMember): Lead => ({
  ...lead,
  agent: member.name,
  agentId: member.id,
})
export const whatsappLink = (lead: Lead) => `https://wa.me/${(lead.whatsapp || lead.phone).replace(/\D/g, '')}`
export const telLink = (lead: Lead) => `tel:${lead.phone.replace(/\s/g, '')}`
export const fileSize = (bytes: number) =>
  bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`
/** Tomorrow at 10:00 Dubai time (used by "Snooze"). */
export const tomorrowMorning = () => isoFromDubai(addDaysToKey(dubaiDayKey(), 1), '10:00')

export function MobileBudget({ lead }: { lead: Lead }) {
  if (!lead.budget) return <span className="m-budget-value">—</span>
  return (
    <span className="m-budget-value">
      <strong>{formatMoney(lead.budget, lead.currency)}</strong>
      {lead.currency !== 'AED' && <small>≈ {formatMoney(toAED(lead.budget, lead.currency))}</small>}
    </span>
  )
}

export function MobileBadge({ stage }: { stage: Stage }) {
  return (
    <span className="m-stage" style={{ color: stageColors[stage], background: `${stageColors[stage]}18` }}>
      <i style={{ background: stageColors[stage] }} />
      {stage}
    </span>
  )
}

export function MobileAvatar({ name, src }: { name: string; src?: string | null }) {
  return <PersonAvatar name={name} src={src} className="m-avatar" />
}

/** Who a lead is assigned to (an agent, a manager or yourself), keyed by id. Every lead has someone. */
export function MobileAgentSelect({
  value,
  agents,
  onChange,
  label,
}: {
  value: string | number | null | undefined
  agents: TeamMember[]
  onChange: (agent: TeamMember) => void
  label: string
}) {
  const options = assignableMembers(agents)
  const current = value != null ? String(value) : ''
  return (
    <div className="m-agent-picker">
      <Icon name="users" size={16} />
      <select
        aria-label={label}
        value={current}
        onChange={(event) => {
          const member = options.find((m) => String(m.id) === event.target.value)
          if (member) onChange(member)
        }}
        className="min-w-0 flex-1 bg-transparent outline-none"
      >
        {!current && (
          <option value="" disabled>
            Choose who owns this lead
          </option>
        )}
        {current && !options.some((m) => String(m.id) === current) && (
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

export function BottomSheet({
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
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  return (
    <>
      <button className="m-sheet-scrim" onClick={onClose} aria-label="Close sheet" />
      <section className={`m-sheet ${full ? 'm-sheet-full' : ''}`} role="dialog" aria-modal="true" aria-label={title}>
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

export function OfflineBanner({ online, pending, onRetry }: { online: boolean; pending: number; onRetry: () => void }) {
  return (
    <div className="m-offline" role="status">
      <Icon name="lock" size={16} />
      <span>
        {!online && <strong>You’re offline. </strong>}
        {!online ? 'Calls, notes and task ticks are kept on this phone' : ''}
        {pending > 0 ? `${online ? '' : '; '}${pending} waiting to sync.` : !online ? '; other changes need a connection.' : ''}
      </span>
      <button onClick={onRetry}>Retry</button>
    </div>
  )
}

export function InstallBanner() {
  const [prompt, setPrompt] = useState<Event | null>(null)
  const [visible, setVisible] = useState(false)
  const [ios, setIos] = useState(false)

  useEffect(() => {
    const isIos = /iphone|ipad|ipod/i.test(navigator.userAgent)
    const standalone = window.matchMedia('(display-mode: standalone)').matches
    const dismissed = localStorage.getItem('svish-install-dismissed') === '1'
    setIos(isIos)
    setVisible(isIos && !standalone && !dismissed)
    const handler = (event: Event) => {
      event.preventDefault()
      setPrompt(event)
      if (!dismissed) setVisible(true)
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
        <span>{ios ? 'Tap Share, then Add to Home Screen.' : 'Keep your workspace one tap away.'}</span>
      </div>
      {!ios && <button onClick={install}>Install</button>}
      <button
        className="m-install-close"
        onClick={() => {
          localStorage.setItem('svish-install-dismissed', '1')
          setVisible(false)
        }}
        aria-label="Dismiss"
      >
        <Icon name="x" size={16} />
      </button>
    </aside>
  )
}
