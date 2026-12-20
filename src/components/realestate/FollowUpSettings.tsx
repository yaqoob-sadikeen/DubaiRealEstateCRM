'use client'

// Settings → Follow-ups (the admin): the automatic follow-up steps after a
// lead's first contact. Each step reminds the agent (a task) or emails the
// client with one of the company's email templates.

import { useEffect, useState } from 'react'
import type { FollowUpSetup } from '@/app/(frontend)/follow-up-actions'
import { followUpSetupAction, saveFollowUpSequenceAction } from '@/lib/crm-actions'
import {
  MAX_SEQUENCE_DAY,
  MAX_SEQUENCE_STEPS,
  stepId,
  type FollowUpSequence,
  type SequenceStep,
} from '@/lib/follow-up-sequence'
import { btn, ErrorText, inputClass, Pill } from './ui'
import { ListSkeleton } from '../Skeleton'

export function FollowUpSettings() {
  const [setup, setSetup] = useState<FollowUpSetup | null>(null)
  const [draft, setDraft] = useState<FollowUpSequence | null>(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    void followUpSetupAction().then((result) => {
      if (!result.ok) return setError(result.error)
      setSetup(result.data)
      setDraft(result.data.sequence)
    })
  }, [])

  if (!setup || !draft) {
    return error ? <ErrorText>{error}</ErrorText> : <ListSkeleton rows={3} label="Loading follow-up settings" />
  }

  const setStep = (index: number, change: Partial<SequenceStep>) =>
    setDraft({ ...draft, steps: draft.steps.map((step, at) => (at === index ? { ...step, ...change } : step)) })
  const addStep = () => {
    const last = draft.steps.at(-1)?.day ?? 0
    const day = Math.min(MAX_SEQUENCE_DAY, last ? last * 2 : 2)
    setDraft({ ...draft, steps: [...draft.steps, { id: stepId(day), day, action: 'remind', templateId: null }] })
  }
  const save = async () => {
    setSaving(true)
    setError('')
    setNotice('')
    const result = await saveFollowUpSequenceAction(draft)
    setSaving(false)
    if (!result.ok) return setError(result.error)
    setDraft(result.data)
    setSetup({ ...setup, sequence: result.data })
    setNotice(result.data.on ? 'Automatic follow-ups saved.' : 'Automatic follow-ups are off.')
  }
  const changed = JSON.stringify(draft) !== JSON.stringify(setup.sequence)

  return (
    <div className="ui-scope flex flex-col gap-4" aria-label="Automatic follow-ups" role="region">
      <p className="text-sm">
        After the first call, WhatsApp or email to a new lead, the CRM follows up on the days below{' '}
        <strong>until the client replies</strong>. It stops when the lead is won or lost, and anyone can stop it on a lead.
        Reminders go to the lead’s owner as a task (with the usual phone reminder); emails go out from the owner’s name,
        between 9 AM and 7 PM Dubai time.
      </p>
      <label className="flex items-center gap-3 text-sm font-semibold">
        <input
          type="checkbox"
          className="h-4 w-4 accent-[var(--ui-accent)]"
          checked={draft.on}
          onChange={(event) => setDraft({ ...draft, on: event.target.checked })}
        />
        Automatic follow-ups are on
        <Pill tone={setup.sequence.on ? 'green' : 'neutral'}>{setup.sequence.on ? 'On' : 'Off'}</Pill>
      </label>
      <ol className="flex flex-col gap-2">
        {draft.steps.map((step, index) => (
          <li key={index} className="flex flex-wrap items-center gap-2 rounded-lg border border-[var(--ui-line)] p-2.5">
            <label className="flex items-center gap-2 text-sm font-semibold">
              Day
              <input
                type="number"
                min={1}
                max={MAX_SEQUENCE_DAY}
                className={`${inputClass} !w-20`}
                aria-label={`Step ${index + 1} day`}
                value={step.day}
                onChange={(event) => setStep(index, { day: Number(event.target.value) })}
              />
            </label>
            <select
              className={`${inputClass} !w-auto`}
              aria-label={`Step ${index + 1} action`}
              value={step.action}
              onChange={(event) =>
                setStep(index, {
                  action: event.target.value === 'email' ? 'email' : 'remind',
                  templateId: event.target.value === 'email' ? (step.templateId ?? setup.templates.find((t) => t.id === 'email-follow-up')?.id ?? setup.templates[0]?.id ?? null) : null,
                })
              }
            >
              <option value="remind">Remind the agent</option>
              <option value="email">Email the client</option>
            </select>
            {step.action === 'email' && (
              <select
                className={`${inputClass} !w-auto`}
                aria-label={`Step ${index + 1} email template`}
                value={step.templateId ?? ''}
                onChange={(event) => setStep(index, { templateId: event.target.value || null })}
              >
                {setup.templates.map((template) => (
                  <option key={template.id} value={template.id}>
                    {template.name}
                  </option>
                ))}
              </select>
            )}
            <button
              type="button"
              className={`${btn.small} ml-auto`}
              aria-label={`Remove step ${index + 1}`}
              onClick={() => setDraft({ ...draft, steps: draft.steps.filter((_, at) => at !== index) })}
            >
              Remove
            </button>
          </li>
        ))}
      </ol>
      {draft.steps.some((step) => step.action === 'email') && !setup.emailConnected && (
        <p className="rounded-lg bg-[var(--tone-amber-bg)] px-3 py-2 text-xs !text-[var(--tone-amber-fg)]">
          Email sending isn’t set up yet (Settings → Email), so email steps remind the agent instead until it is.
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className={btn.secondary} disabled={draft.steps.length >= MAX_SEQUENCE_STEPS} onClick={addStep}>
          + Add a step
        </button>
        <button type="button" className={btn.primary} disabled={!changed || saving} onClick={() => void save()}>
          {saving ? 'Saving…' : 'Save follow-ups'}
        </button>
      </div>
      {notice && (
        <p role="status" className="text-xs font-semibold !text-[var(--tone-green-fg)]">
          {notice}
        </p>
      )}
      {error && <ErrorText>{error}</ErrorText>}
    </div>
  )
}
