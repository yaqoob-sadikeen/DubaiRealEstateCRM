// "How did the call go?" — after an agent taps Call on the phone and comes back
// to the app, it asks for the outcome. Pure helpers (client-safe, unit-tested);
// the sheet lives in src/mobile/MobileApp.tsx.

export const CALL_OUTCOMES = [
  { key: 'answered', label: 'Answered', followUp: 'In 3 days' },
  { key: 'no-answer', label: 'No answer', followUp: 'Tomorrow' },
  { key: 'call-back', label: 'Call back later', followUp: 'Tomorrow' },
  { key: 'wrong-number', label: 'Wrong number', followUp: 'No follow-up' },
  // Moves the lead to Negotiation (src/lib/stage-rules.ts reads the label back from the notes).
  { key: 'offer', label: 'Making an offer', followUp: 'Tomorrow' },
] as const

export type CallOutcome = (typeof CALL_OUTCOMES)[number]['key']

export const callOutcome = (key: CallOutcome) => CALL_OUTCOMES.find((item) => item.key === key)!

/** Timeline text for a call: "No answer" or "Answered — Wants a 2-bed in JVC". */
export function callNotes(outcome: CallOutcome, note: string) {
  const text = note.trim()
  return text ? `${callOutcome(outcome).label} — ${text}` : callOutcome(outcome).label
}

// --- The call in progress, remembered on this device --------------------------

export type PendingCall = {
  leadId: string
  name: string
  phone: string
  userId: string
  /** When Call was tapped (ms since epoch); also the time the call is logged at. */
  startedAt: number
  /** The app went to the background after the tap (the dialler opened). */
  left: boolean
}

const KEY = 'svish-pending-call'
/** Ask only about calls from the last two hours. */
export const PENDING_CALL_MAX_AGE = 2 * 60 * 60 * 1000
/** A reload sooner than this after the tap is not a finished call. */
const MIN_CALL_MS = 3000

export function readPendingCall(userId: string, now = Date.now(), storage: Pick<Storage, 'getItem'> = localStorage) {
  try {
    const call = JSON.parse(storage.getItem(KEY) || 'null') as PendingCall | null
    if (!call || call.userId !== userId || typeof call.startedAt !== 'number') return null
    if (now - call.startedAt > PENDING_CALL_MAX_AGE || now < call.startedAt) return null
    return call
  } catch {
    return null
  }
}

export function writePendingCall(call: PendingCall | null, storage: Pick<Storage, 'setItem' | 'removeItem'> = localStorage) {
  try {
    if (call) storage.setItem(KEY, JSON.stringify(call))
    else storage.removeItem(KEY)
  } catch {
    // Storage blocked: the app just won't ask about this call.
  }
}

/**
 * Whether to ask about the call now: when the app comes back after the dialler
 * opened, or when the app restarted (the phone closed it during the call).
 */
export function shouldAskAboutCall(call: PendingCall | null, reason: 'returned' | 'started', now = Date.now()) {
  if (!call) return false
  if (reason === 'returned') return call.left
  return now - call.startedAt >= MIN_CALL_MS
}

let signedInUser = ''
/** Set by the phone app for whoever is signed in, so calls are asked about only to them. */
export const setCallUser = (userId: string | number | null) => {
  signedInUser = userId == null ? '' : String(userId)
}

/** Remember the call the agent is about to make (called from every Call button). */
export function rememberCall(lead: { id: string | number; name: string; phone: string }) {
  if (!signedInUser) return
  writePendingCall({
    leadId: String(lead.id),
    name: lead.name,
    phone: lead.phone,
    userId: signedInUser,
    startedAt: Date.now(),
    left: false,
  })
}
