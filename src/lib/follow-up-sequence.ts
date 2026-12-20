// Automatic follow-ups: after the first contact with a lead, remind the agent (or
// email the client) on chosen days until the client replies. Pure rules shared by
// the server (src/lib/follow-up-runner.ts), the screens and the demo logins.
//
// A sequence for a lead:
// - starts at its first contact (a call, WhatsApp, email or meeting; not a note),
//   and only for leads first contacted after the sequence was turned on;
// - stops for good when the client takes part (an answered call, a meeting, a
//   WhatsApp reply, a viewing), the lead is won or lost, or someone presses
//   "Stop automatic follow-ups" on the lead;
// - runs each step once. If several are due together, only the latest runs.

import { dubaiParts } from './dubai-time'

export type SequenceAction = 'remind' | 'email'
export type SequenceStep = { id: string; day: number; action: SequenceAction; templateId: string | null }
export type FollowUpSequence = {
  on: boolean
  /** Leads first contacted before this (when the sequence was turned on) are left alone. */
  since: string | null
  steps: SequenceStep[]
}

export const MAX_SEQUENCE_STEPS = 6
export const MAX_SEQUENCE_DAY = 90
export const STOPPED = 'stopped'
/** Emails and reminders go out in working hours only (Dubai). */
export const SEND_FROM = '09:00'
export const SEND_UNTIL = '19:00'

const DAY = 24 * 60 * 60 * 1000

export const stepId = (day: number) => `day-${day}`

export const DEFAULT_SEQUENCE: FollowUpSequence = {
  on: true,
  since: null,
  steps: [2, 7, 30].map((day) => ({ id: stepId(day), day, action: 'remind' as const, templateId: null })),
}

/** A valid sequence from anything stored or sent; `error` explains what was wrong. */
export function cleanSequence(input: unknown): { ok: true; sequence: FollowUpSequence } | { ok: false; error: string } {
  const value = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>
  const raw = Array.isArray(value.steps) ? value.steps : []
  if (raw.length > MAX_SEQUENCE_STEPS) return { ok: false, error: `At most ${MAX_SEQUENCE_STEPS} steps.` }
  const steps: SequenceStep[] = []
  for (const item of raw) {
    const step = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>
    const day = Number(step.day)
    if (!Number.isInteger(day) || day < 1 || day > MAX_SEQUENCE_DAY) {
      return { ok: false, error: `Each step needs a day from 1 to ${MAX_SEQUENCE_DAY}.` }
    }
    if (steps.some((other) => other.day === day)) return { ok: false, error: `Day ${day} is used twice.` }
    const action: SequenceAction = step.action === 'email' ? 'email' : 'remind'
    const templateId =
      action === 'email' && typeof step.templateId === 'string' && /^[\w-]{1,40}$/.test(step.templateId)
        ? step.templateId
        : null
    if (action === 'email' && !templateId) return { ok: false, error: `Choose an email template for day ${day}.` }
    steps.push({ id: stepId(day), day, action, templateId })
  }
  const since = typeof value.since === 'string' && !Number.isNaN(Date.parse(value.since)) ? new Date(value.since).toISOString() : null
  return { ok: true, sequence: { on: value.on === true && steps.length > 0, since, steps: steps.sort((a, b) => a.day - b.day) } }
}

export type SequenceLead = {
  stage: string
  /** First real contact (not a note). */
  firstContact: Date | null
  /** When the client last took part. */
  lastReply: Date | null
}

const CLOSED = new Set(['won', 'lost', 'Won', 'Lost'])

export type SequenceState =
  | { state: 'off' }
  | { state: 'not-started' }
  | { state: 'before-sequence' }
  | { state: 'replied' }
  | { state: 'closed' }
  | { state: 'stopped' }
  | { state: 'finished' }
  | { state: 'active'; next: SequenceStep; nextAt: Date }

/** Where a lead is in the sequence (`done`: step ids already run, plus "stopped"). */
export function sequenceState(sequence: FollowUpSequence, lead: SequenceLead, done: Set<string>): SequenceState {
  if (!sequence.on || sequence.steps.length === 0) return { state: 'off' }
  if (CLOSED.has(lead.stage)) return { state: 'closed' }
  if (done.has(STOPPED)) return { state: 'stopped' }
  if (!lead.firstContact) return { state: 'not-started' }
  if (sequence.since && lead.firstContact.getTime() < new Date(sequence.since).getTime()) return { state: 'before-sequence' }
  if (lead.lastReply && lead.lastReply.getTime() >= lead.firstContact.getTime()) return { state: 'replied' }
  const next = sequence.steps.find((step) => !done.has(step.id))
  if (!next) return { state: 'finished' }
  return { state: 'active', next, nextAt: new Date(lead.firstContact.getTime() + next.day * DAY) }
}

/**
 * The step to run now, and earlier steps to mark skipped (due at the same time,
 * e.g. after the server was off for days). Null when nothing is due.
 */
export function dueStep(
  sequence: FollowUpSequence,
  lead: SequenceLead,
  done: Set<string>,
  now: Date = new Date(),
): { step: SequenceStep; skipped: SequenceStep[] } | null {
  const state = sequenceState(sequence, lead, done)
  if (state.state !== 'active') return null
  const due = sequence.steps.filter(
    (step) => !done.has(step.id) && lead.firstContact!.getTime() + step.day * DAY <= now.getTime(),
  )
  if (!due.length) return null
  return { step: due[due.length - 1], skipped: due.slice(0, -1) }
}

export function withinSendingHours(now: Date = new Date()) {
  const { time } = dubaiParts(now)
  return time >= SEND_FROM && time < SEND_UNTIL
}

/** "Day 7: remind the agent" or "Day 7: email “Follow-up”". */
export function stepLabel(step: SequenceStep, templateName?: string) {
  return step.action === 'email'
    ? `Day ${step.day}: email${templateName ? ` “${templateName}”` : ''} (or remind the agent if it can’t be sent)`
    : `Day ${step.day}: remind the agent`
}

/** The task an agent gets for a reminder step. */
export const reminderTitle = (step: SequenceStep, leadName: string) =>
  `Follow up with ${leadName}: no reply ${step.day} day${step.day === 1 ? '' : 's'} after first contact`.slice(0, 160)

/** The line on the lead's page. */
export function sequenceLine(state: SequenceState, nowLabel: (at: Date) => string): string | null {
  switch (state.state) {
    case 'active':
      return `Automatic follow-up ${state.next.action === 'email' ? 'email' : 'reminder'} ${nowLabel(state.nextAt)} (day ${state.next.day}) unless the client replies`
    case 'stopped':
      return 'Automatic follow-ups stopped for this lead'
    case 'replied':
      return 'Automatic follow-ups ended: the client replied'
    case 'finished':
      return 'Automatic follow-ups finished'
    default:
      return null
  }
}
