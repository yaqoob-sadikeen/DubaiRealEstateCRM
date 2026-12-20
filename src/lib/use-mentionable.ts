'use client'

// The colleagues the note box can suggest for a lead: those this screen already
// knows (from the staff list) plus those the server says can open the lead
// (agents don't have the manager or admin in their staff list). Fetched once per
// lead and kept for the session.

import { useEffect, useMemo, useState } from 'react'
import type { Lead, TeamMember } from '@/data/mockData'
import { mentionableAction } from '@/lib/crm-actions'
import { mentionCandidates } from '@/lib/mentions'

type Person = { id: string | number; name: string; role?: string }

const cache = new Map<string, Person[]>()

export function useMentionable(lead: Lead | null | undefined, members: TeamMember[], userId: string | number): Person[] {
  const key = lead ? String(lead.id) : ''
  const [remote, setRemote] = useState<Person[]>(() => (key ? (cache.get(key) ?? []) : []))
  useEffect(() => {
    if (!key) return setRemote([])
    const known = cache.get(key)
    if (known) return setRemote(known)
    let live = true
    void mentionableAction(key)
      .then((result) => {
        if (!result.ok) return
        cache.set(key, result.data)
        if (live) setRemote(result.data)
      })
      .catch(() => undefined)
    return () => {
      live = false
    }
  }, [key])
  return useMemo(() => {
    if (!lead) return []
    const local: Person[] = mentionCandidates(members, lead, userId)
    const byId = new Map(local.map((person) => [String(person.id), person]))
    for (const person of remote) if (String(person.id) !== String(userId)) byId.set(String(person.id), person)
    return [...byId.values()].sort((a, b) => a.name.localeCompare(b.name))
  }, [lead, members, userId, remote])
}
