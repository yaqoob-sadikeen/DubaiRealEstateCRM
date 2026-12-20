'use client'

import { useCallback, useEffect, useState } from 'react'
import { sources } from '@/data/mockData'
import type { PortalFeedStatus } from '@/app/(frontend)/portal-actions'
import type { WhatsAppSetup } from '@/app/(frontend)/whatsapp-actions'
import {
  createIntegrationKeyAction,
  createPortalFeedAction,
  listIntegrationKeysAction,
  listPortalFeedsAction,
  revokeIntegrationKeyAction,
  revokePortalFeedAction,
  saveTemplatesAction,
  setAssignmentModeAction,
  whatsappSetupAction,
} from '@/lib/crm-actions'
import type { AssignmentMode, IntegrationKeyItem, TeamItem, TemplateItem } from '@/lib/crm-types'
import { formatDateTime } from '@/lib/dubai-time'
import { feedPath, type Portal } from '@/lib/portal-feed'
import { PLACEHOLDERS } from '@/lib/templates'
import { btn, ErrorText, Field, inputClass, Pill } from './ui'
import { ListSkeleton } from '../Skeleton'
import { confirmAction } from '@/components/confirm'

/** Admin: edit the company's WhatsApp templates. */
export function TemplatesEditor({
  templates,
  onSaved,
}: {
  templates: TemplateItem[]
  onSaved: (templates: TemplateItem[]) => void
}) {
  const [items, setItems] = useState(templates.map(({ name, body }) => ({ name, body })))
  const [status, setStatus] = useState('')
  const [saving, setSaving] = useState(false)
  const update = (index: number, key: 'name' | 'body', value: string) =>
    setItems((current) => current.map((item, i) => (i === index ? { ...item, [key]: value } : item)))
  const move = (index: number, by: number) =>
    setItems((current) => {
      const next = [...current]
      const [item] = next.splice(index, 1)
      next.splice(Math.max(0, Math.min(next.length, index + by)), 0, item)
      return next
    })
  return (
    <div className="ui-scope flex flex-col gap-4">
      <p className="text-xs !text-[var(--ui-muted)]">
        Placeholders are filled in automatically:{' '}
        {PLACEHOLDERS.map(([token, meaning]) => (
          <span key={token} className="mr-2 whitespace-nowrap">
            <code className="rounded bg-black/5 px-1">{token}</code> {meaning}
          </span>
        ))}
      </p>
      {items.map((item, index) => (
        <div key={index} className="flex flex-col gap-2 rounded-lg border border-[var(--ui-line)] p-3">
          <div className="flex items-center gap-2">
            <input
              className={inputClass}
              value={item.name}
              onChange={(e) => update(index, 'name', e.target.value)}
              aria-label="Template name"
              placeholder="Template name"
            />
            <button className={btn.small} onClick={() => move(index, -1)} aria-label="Move up" disabled={index === 0}>
              ↑
            </button>
            <button className={btn.small} onClick={() => move(index, 1)} aria-label="Move down" disabled={index === items.length - 1}>
              ↓
            </button>
            <button
              className={btn.small}
              onClick={() => setItems((current) => current.filter((_, i) => i !== index))}
              aria-label={`Remove ${item.name}`}
            >
              Remove
            </button>
          </div>
          <textarea
            className={`${inputClass} min-h-20`}
            value={item.body}
            onChange={(e) => update(index, 'body', e.target.value)}
            aria-label="Template message"
          />
        </div>
      ))}
      <div className="flex flex-wrap items-center gap-2">
        <button className={btn.secondary} onClick={() => setItems((current) => [...current, { name: '', body: '' }])}>
          + Add template
        </button>
        <button
          className={btn.primary}
          disabled={saving}
          onClick={async () => {
            setSaving(true)
            const result = await saveTemplatesAction(items)
            setSaving(false)
            if (!result.ok) return setStatus(result.error)
            onSaved(result.data)
            setStatus('Templates saved')
          }}
        >
          {saving ? 'Saving…' : 'Save templates'}
        </button>
        {status && <span className="text-xs font-semibold">{status}</span>}
      </div>
    </div>
  )
}

const MODES: Array<[AssignmentMode, string, string]> = [
  ['off', 'Off', 'New portal leads go to the team’s manager, who can pass them to an agent.'],
  ['round-robin', 'Round-robin', 'Agents take turns, one lead each.'],
  ['least-busy', 'Least busy', 'The agent with the fewest open leads gets the next one.'],
]

/** Admin: lead routing per team, and keys for the inbound-lead API. */
export function LeadCaptureSettings({
  teams,
  onTeamsChanged,
}: {
  teams: TeamItem[]
  onTeamsChanged: (teams: TeamItem[]) => void
}) {
  const [keys, setKeys] = useState<IntegrationKeyItem[]>([])
  const [error, setError] = useState('')
  const [name, setName] = useState('')
  const [source, setSource] = useState(sources[0])
  const [teamId, setTeamId] = useState(teams[0]?.id ?? '')
  const [newKey, setNewKey] = useState('')
  const [copied, setCopied] = useState(false)
  const load = useCallback(async () => {
    const result = await listIntegrationKeysAction()
    if (result.ok) setKeys(result.data)
    else setError(result.error)
  }, [])
  useEffect(() => {
    void load()
  }, [load])
  const endpoint = typeof window === 'undefined' ? '/api/leads/inbound' : `${window.location.origin}/api/leads/inbound`
  const example = `curl -X POST ${endpoint} \\
  -H "Authorization: Bearer ${newKey || 'svk_your_key'}" \\
  -H "Content-Type: application/json" \\
  -d '{"name":"Priya Sharma","phone":"+971 50 123 4567","email":"priya@example.com","message":"Interested in 2BR","budget":"2.5M","area":"Dubai Marina","listing_reference":"BY-12345"}'`

  return (
    <div className="ui-scope flex flex-col gap-6">
      <section className="flex flex-col gap-2">
        <h3 className="text-sm font-semibold !text-[var(--ui-accent-text)]">Automatic assignment</h3>
        <p className="text-xs !text-[var(--ui-muted)]">
          How new leads from portals, website forms and CSV imports are given to agents.
        </p>
        {teams.map((team) => (
          <div key={team.id} className="flex flex-wrap items-center gap-2 rounded-lg border border-[var(--ui-line)] p-3">
            <strong className="mr-auto text-sm">{team.name}</strong>
            {MODES.map(([mode, label, description]) => (
              <button
                key={mode}
                title={description}
                aria-pressed={team.assignmentMode === mode}
                onClick={async () => {
                  const result = await setAssignmentModeAction(team.id, mode)
                  if (!result.ok) return setError(result.error)
                  onTeamsChanged(teams.map((t) => (t.id === team.id ? { ...t, assignmentMode: mode } : t)))
                }}
                className={`rounded-full border px-3 py-1 text-xs font-semibold ${
                  team.assignmentMode === mode
                    ? 'border-[var(--ui-accent)] bg-[var(--ui-accent)] !text-white'
                    : 'border-[var(--ui-line)]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        ))}
      </section>

      <section className="flex flex-col gap-3">
        <h3 className="text-sm font-semibold !text-[var(--ui-accent-text)]">Lead capture keys</h3>
        <p className="text-xs !text-[var(--ui-muted)]">
          Give a key to a portal, website form or Zapier so it can send leads straight into the CRM. Repeat
          enquiries are added to the existing lead instead of creating a duplicate. (Portals can only reach the
          CRM once it is hosted on the internet.)
        </p>
        <div className="grid grid-cols-1 gap-2 md:grid-cols-4">
          <Field label="Name">
            <input className={inputClass} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Bayut via Zapier" />
          </Field>
          <Field label="Lead source">
            <select className={inputClass} value={source} onChange={(e) => setSource(e.target.value)}>
              {sources.map((item) => (
                <option key={item}>{item}</option>
              ))}
            </select>
          </Field>
          <Field label="Team">
            <select className={inputClass} value={teamId} onChange={(e) => setTeamId(e.target.value)}>
              {teams.map((team) => (
                <option value={team.id} key={team.id}>
                  {team.name}
                </option>
              ))}
            </select>
          </Field>
          <div className="flex items-end">
            <button
              className={`${btn.primary} w-full`}
              onClick={async () => {
                setError('')
                const result = await createIntegrationKeyAction({ name, source, teamId })
                if (!result.ok) return setError(result.error)
                setNewKey(result.data.key)
                setCopied(false)
                setName('')
                void load()
              }}
            >
              Create key
            </button>
          </div>
        </div>
        {error && <ErrorText>{error}</ErrorText>}
        {newKey && (
          <div className="flex flex-col gap-2 rounded-lg border border-[var(--tone-green-line)] bg-[var(--tone-green-bg)] p-3">
            <strong className="text-xs !text-[var(--tone-green-fg)]">Copy this key now: it won’t be shown again.</strong>
            <div className="flex gap-2">
              <code className="flex-1 overflow-x-auto rounded bg-white px-2 py-1 text-xs !text-[var(--tone-green-fg)]">{newKey}</code>
              <button
                className={btn.small}
                onClick={async () => {
                  await navigator.clipboard.writeText(newKey)
                  setCopied(true)
                }}
              >
                {copied ? 'Copied' : 'Copy'}
              </button>
            </div>
          </div>
        )}
        <ul className="flex flex-col divide-y divide-[var(--ui-line)]">
          {keys.map((key) => (
            <li key={key.id} className="flex flex-wrap items-center gap-2 py-2 text-xs">
              <span className="min-w-0 flex-1">
                <strong className="block text-sm">{key.name}</strong>
                <span className="!text-[var(--ui-muted)]">
                  {key.source} → {key.teamName} · {key.keyPrefix}… ·{' '}
                  {key.lastUsedAt ? `last used ${formatDateTime(key.lastUsedAt)}` : 'never used'}
                </span>
              </span>
              {key.active ? (
                <button
                  className={btn.small}
                  onClick={async () => {
                    if (!(await confirmAction({ title: `Revoke “${key.name}”?`, message: 'Leads sent with it will be refused.', confirmLabel: 'Revoke', danger: true }))) return
                    const result = await revokeIntegrationKeyAction(key.id)
                    if (!result.ok) return setError(result.error)
                    void load()
                  }}
                >
                  Revoke
                </button>
              ) : (
                <Pill>Revoked</Pill>
              )}
            </li>
          ))}
        </ul>
        <details className="text-xs">
          <summary className="cursor-pointer font-semibold">How to send a lead (for your developer or Zapier)</summary>
          <pre className="mt-2 overflow-x-auto whitespace-pre-wrap rounded bg-black/5 p-2 text-[length:calc(11px*var(--text-scale))]">{example}</pre>
          <p className="mt-1 !text-[var(--ui-muted)]">
            Accepted fields: name, phone (or mobile), email, message, budget (e.g. 2.5M), currency, area, bedrooms,
            nationality, listing_reference.
          </p>
        </details>
      </section>
    </div>
  )
}

const origin = () => (typeof window === 'undefined' ? '' : window.location.origin)

/** Admin: the Property Finder and Bayut feed links and what each portal receives. */
export function PortalListingsSettings() {
  const [feeds, setFeeds] = useState<PortalFeedStatus[] | null>(null)
  const [error, setError] = useState('')
  const [fresh, setFresh] = useState<{ portal: Portal; url: string } | null>(null)
  const [copied, setCopied] = useState(false)
  const load = useCallback(async () => {
    const result = await listPortalFeedsAction()
    if (result.ok) setFeeds(result.data)
    else setError(result.error)
  }, [])
  useEffect(() => {
    void load()
  }, [load])

  const create = async (feed: PortalFeedStatus) => {
    if (feed.tokenPrefix && !(await confirmAction({ title: `Make a new ${feed.label} link?`, message: `The current link stops working, so give the new one to ${feed.label} straight away.`, confirmLabel: 'Make new link', danger: true }))) return
    setError('')
    const result = await createPortalFeedAction(feed.portal)
    if (!result.ok) return setError(result.error)
    setFresh({ portal: feed.portal, url: `${origin()}${feedPath(result.data.token)}` })
    setCopied(false)
    void load()
  }

  return (
    <div className="ui-scope flex flex-col gap-4">
      <p className="text-xs !text-[var(--ui-muted)]">
        Tick “List on the portals” on a property and it goes to Property Finder and Bayut automatically, so agents don’t post
        listings twice. Each portal gets a private feed link: send it to your account manager there, who connects it once.
        The portals read it every 30 minutes to 2 hours. Only properties that are Available and have a DLD / Trakheesi
        permit number are sent; reserved and sold ones come off at the next read. (The CRM must be hosted on the internet
        for the portals to reach it.)
      </p>
      {error && <ErrorText>{error}</ErrorText>}
      {feeds === null && !error && <ListSkeleton rows={2} label="Loading portal links" />}
      {feeds?.map((feed) => (
        <section key={feed.portal} aria-label={feed.label} className="flex flex-col gap-2 rounded-lg border border-[var(--ui-line)] p-3">
          <div className="flex flex-wrap items-center gap-2">
            <strong className="mr-auto text-sm">{feed.label}</strong>
            {feed.tokenPrefix ? <Pill tone="green">Link active</Pill> : <Pill>No link yet</Pill>}
            <button className={btn.small} onClick={() => void create(feed)}>
              {feed.tokenPrefix ? 'New link' : 'Create feed link'}
            </button>
            {feed.tokenPrefix && (
              <button
                className={btn.small}
                onClick={async () => {
                  if (!(await confirmAction({ title: `Turn off the ${feed.label} link?`, message: `${feed.label} will stop getting updates from the CRM.`, confirmLabel: 'Turn off', danger: true }))) return
                  const result = await revokePortalFeedAction(feed.portal)
                  if (!result.ok) return setError(result.error)
                  if (fresh?.portal === feed.portal) setFresh(null)
                  void load()
                }}
              >
                Turn off
              </button>
            )}
          </div>
          <p className="text-xs !text-[var(--ui-muted)]">
            {feed.tokenPrefix
              ? `Link ${feed.tokenPrefix}… · ${feed.lastReadAt ? `last read by ${feed.label} ${formatDateTime(feed.lastReadAt)}` : `not read by ${feed.label} yet`}`
              : 'Create a link and send it to your account manager.'}{' '}
            · {feed.listed.length} listing{feed.listed.length === 1 ? '' : 's'} in the feed
          </p>
          {fresh?.portal === feed.portal && (
            <div className="flex flex-col gap-2 rounded-lg border border-[var(--tone-green-line)] bg-[var(--tone-green-bg)] p-3">
              <strong className="text-xs !text-[var(--tone-green-fg)]">
                Copy this link now and send it to {feed.label}: it won’t be shown again.
              </strong>
              <div className="flex gap-2">
                <code aria-label={`${feed.label} feed link`} className="flex-1 overflow-x-auto rounded bg-[var(--ui-surface)] px-2 py-1 text-xs">
                  {fresh.url}
                </code>
                <button
                  className={btn.small}
                  onClick={async () => {
                    await navigator.clipboard.writeText(fresh.url)
                    setCopied(true)
                  }}
                >
                  {copied ? 'Copied' : 'Copy'}
                </button>
              </div>
            </div>
          )}
          {feed.listed.length > 0 && (
            <details className="text-xs">
              <summary className="cursor-pointer font-semibold">In the feed ({feed.listed.length})</summary>
              <ul className="mt-1 flex flex-col gap-0.5">
                {feed.listed.map((item) => (
                  <li key={item.id}>
                    {item.title} <span className="!text-[var(--ui-muted)]">· {item.reference}</span>
                  </li>
                ))}
              </ul>
            </details>
          )}
          {feed.waiting.length > 0 && (
            <div className="rounded-lg bg-[var(--tone-amber-bg)] px-3 py-2 text-xs !text-[var(--tone-amber-fg)]">
              <strong>Ticked but not sent ({feed.waiting.length})</strong>
              <ul className="mt-1 flex flex-col gap-0.5">
                {feed.waiting.map((item) => (
                  <li key={item.id}>
                    {item.title}: {item.reason}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>
      ))}
    </div>
  )
}

/** Admin: whether WhatsApp sending from the CRM is connected (shown above the templates). */
export function WhatsAppConnection() {
  const [setup, setSetup] = useState<WhatsAppSetup | null>(null)
  const [error, setError] = useState('')
  useEffect(() => {
    void whatsappSetupAction().then((result) => (result.ok ? setSetup(result.data) : setError(result.error)))
  }, [])
  if (error) return <ErrorText>{error}</ErrorText>
  if (!setup) return null
  const webhook = `${origin()}/api/whatsapp/webhook`
  return (
    <section aria-label="WhatsApp sending" className="ui-scope mb-4 flex flex-col gap-2 rounded-lg border border-[var(--ui-line)] p-3">
      <div className="flex flex-wrap items-center gap-2">
        <strong className="mr-auto text-sm">Send from the CRM (WhatsApp Business)</strong>
        {setup.connected ? <Pill tone="green">Connected</Pill> : <Pill>Not connected</Pill>}
      </div>
      {setup.connected ? (
        <p className="text-xs !text-[var(--ui-muted)]">
          Agents can send from the CRM and replies are logged on the lead. Last 7 days: {setup.sentThisWeek} sent,{' '}
          {setup.repliesThisWeek} replies{setup.unmatchedThisWeek ? `, ${setup.unmatchedThisWeek} from numbers that match no lead` : ''}.{' '}
          {setup.openingTemplate
            ? `Clients who haven’t written in 24 hours get the approved opening template “${setup.openingTemplate}”.`
            : 'No opening template is set, so clients who haven’t written in 24 hours can only be reached with “Open WhatsApp”.'}
        </p>
      ) : (
        <div className="flex flex-col gap-1 text-xs !text-[var(--ui-muted)]">
          <p>
            Until it is connected, the WhatsApp button opens WhatsApp with the message ready and logs it. To send from the CRM and see
            replies on the lead, your developer connects a WhatsApp Business number (Meta’s WhatsApp Business Platform):
          </p>
          <ol className="ml-4 list-decimal">
            <li>
              Set {setup.missing.length ? setup.missing.join(', ') : 'the WHATSAPP_* settings'} on the server (see .env.example).
            </li>
            <li>
              In the Meta app’s webhook settings use the callback URL <code>{webhook}</code> with the same verify token, and
              subscribe to “messages”.
            </li>
            <li>
              Optional: approve an opening template with {'{{1}}'} = client’s first name and {'{{2}}'} = agent’s name, and set
              WHATSAPP_OPENING_TEMPLATE.
            </li>
          </ol>
        </div>
      )}
    </section>
  )
}
