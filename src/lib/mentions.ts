// @mentions in timeline notes ("@Leila call him before 5"). Pure: shared by the
// note box (suggestions), the timeline (highlighting) and the server, which
// finds the mentioned colleagues in the saved text itself.
//
// Only people who can open the lead can be mentioned: the admins, the manager of
// the lead's team and the lead's owner.

export type Mentionable = {
  id: string | number
  name: string
  role: string
  active?: boolean
  teamId?: string | number | null
}

const same = (a: unknown, b: unknown) => a != null && b != null && String(a) === String(b)

/** Colleagues who may be mentioned on this lead (never the writer). */
export function mentionCandidates<T extends Mentionable>(
  members: T[],
  lead: { teamId?: string | number | null; agentId?: string | number | null },
  authorId: string | number,
): T[] {
  return members
    .filter((member) => member.active !== false && !same(member.id, authorId))
    .filter((member) => {
      const role = member.role.toLowerCase()
      return role === 'admin' || (role === 'manager' && same(member.teamId, lead.teamId)) || same(member.id, lead.agentId)
    })
    .sort((a, b) => a.name.localeCompare(b.name))
}

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/**
 * Whether `@Full Name` appears in the text (any case, not followed by another
 * letter). `longer`: other names starting with this one ("Sara Ali" for "Sara"),
 * so "@Sara Ali" doesn't count as mentioning Sara.
 */
export function mentions(text: string, name: string, longer: string[] = []) {
  const clean = name.trim()
  if (!clean) return false
  const rests = longer
    .map((other) => other.trim())
    .filter((other) => other.length > clean.length && other.toLowerCase().startsWith(clean.toLowerCase()))
    .map((other) => escape(other.slice(clean.length)))
  const notLonger = rests.length ? `(?!${rests.join('|')})` : ''
  return new RegExp(`(^|[^\\p{L}\\p{N}_])@${escape(clean)}${notLonger}(?![\\p{L}\\p{N}_])`, 'iu').test(text)
}

/** The colleagues mentioned in a note ("@Sara Ali" mentions Sara Ali, not Sara). */
export function mentionedIn<T extends { name: string }>(text: string, people: T[]): T[] {
  if (!text.includes('@')) return []
  const names = people.map((person) => person.name)
  return people.filter((person) => mentions(text, person.name, names))
}

/**
 * The "@query" being typed at the caret, if any: an @ at the start or after a
 * space, followed by up to 30 letters, spaces, dots or hyphens.
 */
export function activeMention(text: string, caret: number): { start: number; query: string } | null {
  const before = text.slice(0, caret)
  const match = /(^|\s)@([\p{L}\p{N} .'-]{0,30})$/u.exec(before)
  if (!match) return null
  const query = match[2]
  // Two spaces, or a space at the very start, means they've moved on.
  if (/^\s|\s{2}/.test(query)) return null
  return { start: before.length - query.length - 1, query }
}

/** Suggestions for what's typed after the @ (first-name or any-word matches first). */
export function filterMentionable<T extends { name: string }>(people: T[], query: string, limit = 6): T[] {
  const q = query.trim().toLowerCase()
  if (!q) return people.slice(0, limit)
  const starts = people.filter((person) => person.name.toLowerCase().startsWith(q))
  const words = people.filter(
    (person) => !starts.includes(person) && person.name.toLowerCase().split(/\s+/).some((word) => word.startsWith(q)),
  )
  return [...starts, ...words].slice(0, limit)
}

/** Puts "@Full Name " in place of the "@query" being typed; returns the text and the new caret. */
export function insertMention(text: string, start: number, caret: number, name: string) {
  const insert = `@${name} `
  const after = text.slice(caret).replace(/^ /, '')
  return { text: `${text.slice(0, start)}${insert}${after}`, caret: start + insert.length }
}

export type NotePart = { text: string; mention: boolean }

/** Splits a note into plain text and @mentions of the given names, for highlighting. */
export function noteParts(text: string, names: string[]): NotePart[] {
  const known = [...new Set(names.map((name) => name.trim()).filter(Boolean))].sort((a, b) => b.length - a.length)
  if (!known.length || !text.includes('@')) return [{ text, mention: false }]
  const pattern = new RegExp(`(^|[^\\p{L}\\p{N}_])(@(?:${known.map(escape).join('|')}))(?![\\p{L}\\p{N}_])`, 'giu')
  const parts: NotePart[] = []
  let last = 0
  for (const match of text.matchAll(pattern)) {
    const at = (match.index ?? 0) + match[1].length
    if (at > last) parts.push({ text: text.slice(last, at), mention: false })
    parts.push({ text: match[2], mention: true })
    last = at + match[2].length
  }
  if (last < text.length) parts.push({ text: text.slice(last), mention: false })
  return parts
}

/** A short piece of the note for the bell ("…call him before 5"). */
export function mentionExcerpt(text: string, limit = 140) {
  const clean = text.replace(/\s+/g, ' ').trim()
  return clean.length > limit ? `${clean.slice(0, limit - 1).trimEnd()}…` : clean
}
