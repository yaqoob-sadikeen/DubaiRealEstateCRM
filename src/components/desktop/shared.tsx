'use client'

import Image from 'next/image'
import { Icon } from '@/components/Icon'
import { dueFromISO } from '@/components/DueDateTimePicker'
import { Lead, Stage, stageColors, team, type TeamMember } from '@/data/mockData'
import { assignableMembers, ownerLabel } from '@/lib/crm-insights'
import { formatMoney, toAED } from '@/lib/money'
import { type ActivityKind } from '@/lib/crm-types'
import { PersonAvatar } from '@/components/realestate/ProfilePhoto'

export type Page = 'dashboard' | 'leads' | 'pipeline' | 'deals' | 'properties' | 'tasks' | 'calendar' | 'reports' | 'team' | 'settings'

export const ALL_STAGES = Object.keys(stageColors) as Stage[]
export const OPEN_BOARD_STAGES = ALL_STAGES.filter((stage) => stage !== 'Lost')
export const LOST_REASONS = [
  'Budget mismatch',
  'Purchased elsewhere',
  'Unable to contact',
  'Timeline changed',
  'Not interested',
  'Duplicate enquiry',
]

export const sameId = (a: unknown, b: unknown) => a != null && b != null && String(a) === String(b)


/** Copies a team member's identity onto a lead as its owner. */
export const withAgent = (lead: Lead, member: TeamMember): Lead => ({
  ...lead,
  agent: member.name,
  agentId: member.id,
})

export const fileSize = (bytes: number) =>
  bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`

export function BudgetValue({ lead, compact = false }: { lead: Lead; compact?: boolean }) {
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
export function AgentPicker({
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

export function Avatar({ name, size = 'md', src }: { name: string; size?: 'sm' | 'md' | 'lg'; src?: string | null }) {
  return <PersonAvatar name={name} src={src} className={`avatar avatar-${size}`} />
}

/** A staff member's picture URL, when the screens know it. */
export const avatarOf = (members: TeamMember[], id: string | number | null | undefined) =>
  id == null ? null : (members.find((member) => sameId(member.id, id))?.avatarUrl ?? null)

export function Badge({ stage }: { stage: Stage }) {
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
export function Brand({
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

export function PageHeader({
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
export function EmptyState({ title, text, action }: { title: string; text?: string; action?: React.ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-1.5 px-4 py-8 text-center">
      <strong className="text-[length:calc(13px*var(--text-scale))]">{title}</strong>
      {text && <p className="max-w-xs text-xs text-[var(--muted)]">{text}</p>}
      {action}
    </div>
  )
}

/** wa.me link using the lead's WhatsApp number (or phone). */
export const whatsappLink = (lead: Lead) => `https://wa.me/${(lead.whatsapp || lead.phone).replace(/\D/g, '')}`

export const BEDROOM_OPTIONS = ['Studio', '1 BR', '2 BR', '3 BR', '4 BR', '5+ BR', 'Villa / townhouse', 'Office / retail']

export function FormSection({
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

export const ACTIVITY_ICONS: Record<ActivityKind, string> = {
  note: 'edit',
  call: 'phone',
  whatsapp: 'message',
  email: 'message',
  meeting: 'calendar',
  viewing: 'calendar',
}

/** "now" in Dubai as a datetime-local value ("2026-12-08T14:30"). */
export const nowLocalInput = () => {
  const { date, time } = dueFromISO(new Date().toISOString())
  return `${date}T${time}`
}

export function InfoCard({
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
export function Info({ label, value }: { label: string; value: string }) {
  return (
    <div className="info-item">
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  )
}
