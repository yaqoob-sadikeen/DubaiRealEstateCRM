'use client'

import { useMemo, useState } from 'react'
import type { Role, TeamMember } from '@/data/mockData'
import { saveTargetsAction } from '@/lib/crm-actions'
import type { DealItem, ViewingItem } from '@/lib/crm-types'
import { formatMoney } from '@/lib/money'
import {
  monthKey,
  monthTitle,
  TARGET_MEASURES,
  targetPeople,
  targetProgress,
  type TargetItem,
  type TargetMeasure,
  type TargetProgress,
} from '@/lib/targets'
import { btn, Dialog, ErrorText, inputClass } from './ui'

const fmt = (measure: TargetMeasure, value: number) =>
  measure === 'commission' ? formatMoney(value) : value.toLocaleString('en-US')

/**
 * This month's targets: the person's own progress (agents) or the team's
 * leaderboard (managers and the admin), with "Set targets" for those who may.
 * Shared by the desktop dashboard and the phone's home screen.
 */
export function TargetsPanel({
  members,
  targets,
  deals,
  viewings,
  role,
  currentUserId,
  teamId,
  onSaved,
  compact = false,
}: {
  members: TeamMember[]
  targets: TargetItem[]
  deals: DealItem[]
  viewings: ViewingItem[]
  role: Role
  currentUserId: string | number
  /** The manager's team, to know whose targets they may set. */
  teamId?: string | number | null
  onSaved: (targets: TargetItem[]) => void
  compact?: boolean
}) {
  const month = monthKey()
  const [editing, setEditing] = useState(false)
  const progress = useMemo(() => targetProgress(members, targets, deals, viewings, month), [members, targets, deals, viewings, month])
  const me = progress.find((row) => row.userId === String(currentUserId))
  const board = role === 'Agent' ? (me ? [me] : []) : progress
  const editable =
    role === 'Admin'
      ? targetPeople(members)
      : role === 'Manager'
        ? targetPeople(members).filter((m) => m.role === 'Agent' && teamId != null && String(m.teamId) === String(teamId))
        : []
  const anyTarget = board.some((row) => row.target)

  return (
    <section className="ui-scope targets-panel flex flex-col gap-3 rounded-xl border border-[var(--ui-line)] bg-[var(--ui-surface)] p-4" aria-labelledby="targets-title">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 id="targets-title" className="text-sm font-semibold !text-[var(--ui-accent-text)]">
            {role === 'Agent' ? 'Your targets' : 'Targets & leaderboard'}
          </h2>
          <p className="text-[length:calc(11px*var(--text-scale))] !text-[var(--ui-muted)]">{monthTitle(month)} · deals and commission booked, viewings done</p>
        </div>
        {editable.length > 0 && (
          <button className={btn.small} onClick={() => setEditing(true)}>
            Set targets
          </button>
        )}
      </header>
      {board.length === 0 ? (
        <p className="text-xs !text-[var(--ui-muted)]">No one to show yet.</p>
      ) : (
        <>
          {!anyTarget && (
            <p className="text-xs !text-[var(--ui-muted)]">
              {editable.length ? 'No targets for this month yet. Tap “Set targets”.' : 'No targets for this month yet.'}
            </p>
          )}
          <ol className="flex flex-col gap-2" aria-label={role === 'Agent' ? 'Your progress' : 'Leaderboard'}>
            {board.map((row, index) => (
              <TargetRow key={row.userId} row={row} rank={role === 'Agent' ? null : index + 1} you={row.userId === String(currentUserId)} compact={compact} />
            ))}
          </ol>
        </>
      )}
      {editing && (
        <TargetsEditor
          people={editable}
          targets={targets}
          onClose={() => setEditing(false)}
          onSaved={(saved) => {
            onSaved([
              ...targets.filter((item) => !saved.some((s) => s.userId === item.userId && s.month === item.month)),
              ...saved,
            ])
            setEditing(false)
          }}
        />
      )}
    </section>
  )
}

function Bar({ pct }: { pct: number | null }) {
  const width = pct === null ? 0 : Math.min(100, pct)
  return (
    <span className="block h-1.5 w-full overflow-hidden rounded-full bg-[var(--ui-chart-track)]" aria-hidden="true">
      <span className="block h-full rounded-full bg-[var(--ui-chart)]" style={{ width: `${width}%` }} />
    </span>
  )
}

function TargetRow({ row, rank, you, compact }: { row: TargetProgress; rank: number | null; you: boolean; compact: boolean }) {
  return (
    <li className={`target-row rounded-lg border border-[var(--ui-line)] p-3 ${you ? 'bg-[var(--ui-soft)]' : ''}`} data-user={row.userId}>
      <div className="mb-2 flex items-center gap-2">
        {rank !== null && (
          <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-[var(--ui-soft)] text-[length:calc(11px*var(--text-scale))] font-bold" aria-label={`Rank ${rank}`}>
            {rank}
          </span>
        )}
        <strong className="min-w-0 flex-1 truncate text-sm">
          {row.name}
          {you && <span className="font-normal !text-[var(--ui-muted)]"> (you)</span>}
        </strong>
        <span className="text-xs font-bold" aria-label={row.overall === null ? 'No target set' : `${row.overall}% of target`}>
          {row.overall === null ? 'No target' : `${row.overall}%`}
        </span>
      </div>
      <div className={`grid gap-2 ${compact ? 'grid-cols-1' : 'sm:grid-cols-3'}`}>
        {TARGET_MEASURES.map(({ key, label }) => {
          const goal = row.target?.[key] ?? 0
          return (
            <div key={key} className="flex flex-col gap-1">
              <span className="flex justify-between gap-2 text-[length:calc(11px*var(--text-scale))] !text-[var(--ui-muted)]">
                <span>{label}</span>
                <span className="font-semibold !text-[var(--ui-text)]">
                  {fmt(key, row.done[key])}
                  {goal > 0 ? ` / ${fmt(key, goal)}` : ''}
                </span>
              </span>
              <Bar pct={row.pct[key]} />
            </div>
          )
        })}
      </div>
    </li>
  )
}

function TargetsEditor({
  people,
  targets,
  onClose,
  onSaved,
}: {
  people: TeamMember[]
  targets: TargetItem[]
  onClose: () => void
  onSaved: (targets: TargetItem[]) => void
}) {
  const now = new Date()
  const months = [monthKey(now), monthKey(new Date(now.getTime() + 32 * 24 * 60 * 60 * 1000))]
  const [month, setMonth] = useState(months[0])
  const valuesFor = (m: string) =>
    Object.fromEntries(
      people.map((person) => {
        const t = targets.find((item) => item.userId === String(person.id) && item.month === m)
        return [String(person.id), { deals: String(t?.deals ?? 0), viewings: String(t?.viewings ?? 0), commission: String(t?.commission ?? 0) }]
      }),
    ) as Record<string, Record<TargetMeasure, string>>
  const [values, setValues] = useState(() => valuesFor(months[0]))
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  const save = async () => {
    setSaving(true)
    setError('')
    const result = await saveTargetsAction(
      month,
      people.map((person) => ({ userId: String(person.id), ...values[String(person.id)] })),
    )
    setSaving(false)
    if (!result.ok) return setError(result.error)
    onSaved(result.data)
  }

  return (
    <Dialog
      title="Set targets"
      onClose={onClose}
      wide
      footer={
        <>
          <button className={btn.secondary} onClick={onClose}>
            Cancel
          </button>
          <button className={btn.primary} disabled={saving} onClick={() => void save()}>
            {saving ? 'Saving…' : 'Save targets'}
          </button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <label className="flex items-center gap-2 text-xs font-semibold">
          Month
          <select
            className={`${inputClass} w-auto`}
            value={month}
            onChange={(e) => {
              setMonth(e.target.value)
              setValues(valuesFor(e.target.value))
            }}
          >
            {months.map((m) => (
              <option key={m} value={m}>
                {monthTitle(m)}
              </option>
            ))}
          </select>
        </label>
        <p className="text-[length:calc(11px*var(--text-scale))] !text-[var(--ui-muted)]">Leave 0 for no target. Commission is the company commission in AED.</p>
        <div className="flex flex-col gap-2">
          {people.map((person) => (
            <fieldset key={person.id} className="grid grid-cols-1 gap-2 rounded-lg border border-[var(--ui-line)] p-3 sm:grid-cols-[1fr_90px_90px_150px] sm:items-end">
              <legend className="sr-only">{person.name}</legend>
              <strong className="text-sm sm:self-center">
                {person.name} <span className="text-xs font-normal !text-[var(--ui-muted)]">{person.role}</span>
              </strong>
              {TARGET_MEASURES.map(({ key, label }) => (
                <label key={key} className="flex flex-col gap-1 text-[length:calc(11px*var(--text-scale))] font-semibold">
                  {key === 'commission' ? 'Commission (AED)' : label}
                  <input
                    className={inputClass}
                    inputMode="numeric"
                    aria-label={`${label} target for ${person.name}`}
                    value={values[String(person.id)]?.[key] ?? '0'}
                    onChange={(e) =>
                      setValues((current) => ({ ...current, [String(person.id)]: { ...current[String(person.id)], [key]: e.target.value } }))
                    }
                  />
                </label>
              ))}
            </fieldset>
          ))}
        </div>
        {error && <ErrorText>{error}</ErrorText>}
      </div>
    </Dialog>
  )
}
