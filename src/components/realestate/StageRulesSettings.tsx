'use client'

import { useState } from 'react'
import { saveStageRulesAction } from '@/lib/crm-actions'
import { STAGE_RULES, type StageRuleKey, type StageRuleSettings } from '@/lib/stage-rules'
import { ErrorText } from './ui'

/**
 * Settings → Pipeline & sources: which automatic stage changes are on. Everyone
 * sees them (so agents know why a lead moved); only the admin switches them.
 * Each switch saves straight away.
 */
export function StageRulesSettings({
  rules,
  canEdit,
  onSaved,
}: {
  rules: StageRuleSettings
  canEdit: boolean
  onSaved: (rules: StageRuleSettings) => void
}) {
  const [saving, setSaving] = useState<StageRuleKey | null>(null)
  const [error, setError] = useState('')
  const [status, setStatus] = useState('')

  const toggle = async (key: StageRuleKey) => {
    const next = { ...rules, [key]: !rules[key] }
    setSaving(key)
    setError('')
    setStatus('')
    const result = await saveStageRulesAction(next)
    setSaving(null)
    if (!result.ok) return setError(result.error)
    onSaved(result.data)
    const label = STAGE_RULES.find((rule) => rule.key === key)?.label ?? 'Rule'
    setStatus(`${label} turned ${result.data[key] ? 'on' : 'off'}.`)
  }

  return (
    <section className="ui-scope flex flex-col gap-2" aria-labelledby="stage-rules-title">
      <div>
        <h3 id="stage-rules-title" className="text-xs font-semibold">
          Automatic stage changes
        </h3>
        <p className="mt-1 text-xs !text-[var(--ui-muted)]">
          Leads move forward on their own when something happens, and the move is noted on the timeline. Won and Lost
          are never changed automatically, and anyone can still change a stage by hand.
        </p>
      </div>
      <ul className="flex flex-col divide-y divide-[var(--ui-line)] rounded-lg border border-[var(--ui-line)]">
        {STAGE_RULES.map((rule) => {
          const on = rules[rule.key]
          return (
            <li key={rule.key} className="flex items-start justify-between gap-4 p-3">
              <div className="min-w-0">
                <strong className="block text-sm">{rule.label}</strong>
                <span className="block text-xs !text-[var(--ui-muted)]">{rule.description}</span>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={on}
                aria-label={rule.label}
                disabled={!canEdit || saving !== null}
                onClick={() => void toggle(rule.key)}
                className={`relative mt-0.5 h-[22px] w-10 shrink-0 rounded-full transition-colors disabled:cursor-default ${
                  on ? 'bg-[var(--ui-accent)]' : 'bg-[var(--ui-line)]'
                } ${!canEdit ? 'opacity-70' : ''}`}
              >
                <span
                  aria-hidden="true"
                  className={`absolute top-[3px] left-[3px] h-4 w-4 rounded-full bg-[var(--ui-surface)] shadow transition-transform ${
                    on ? 'translate-x-[18px]' : ''
                  }`}
                />
              </button>
            </li>
          )
        })}
      </ul>
      {!canEdit && <p className="text-xs !text-[var(--ui-muted)]">Only the admin can turn these on or off.</p>}
      {error && <ErrorText>{error}</ErrorText>}
      {status && (
        <p role="status" className="text-xs !text-[var(--ui-muted)]">
          {status}
        </p>
      )}
    </section>
  )
}
