import 'server-only'

// Simple sliding-window rate limiting, kept in server memory.
//
// Effective for a single server process (how this app is meant to run). If it
// is ever scaled to several servers, move these counters to a shared store
// (e.g. Redis or a MySQL table) so the limits apply across all of them.

type Window = { hits: number[] }
const globalForLimits = globalThis as unknown as { svishRateLimits?: Map<string, Window> }
const windows = (globalForLimits.svishRateLimits ??= new Map<string, Window>())
let lastSweep = Date.now()

/** Forget keys with no recent hits (keeps memory bounded). */
function sweep(now: number, maxWindowMs: number) {
  if (now - lastSweep < 60_000) return
  lastSweep = now
  for (const [key, window] of windows) {
    if (!window.hits.length || now - window.hits[window.hits.length - 1] > maxWindowMs) windows.delete(key)
  }
}

/**
 * Records one attempt for `key` and says whether it is allowed: at most `max`
 * attempts in any `windowMs` period.
 */
export function rateLimit(key: string, max: number, windowMs: number) {
  const now = Date.now()
  sweep(now, Math.max(windowMs, 15 * 60_000))
  const window = windows.get(key) ?? { hits: [] }
  window.hits = window.hits.filter((time) => now - time < windowMs)
  if (window.hits.length >= max) {
    windows.set(key, window)
    const retryAfterSec = Math.ceil((windowMs - (now - window.hits[0])) / 1000)
    return { ok: false as const, retryAfterSec }
  }
  window.hits.push(now)
  windows.set(key, window)
  return { ok: true as const, retryAfterSec: 0 }
}

/** Clears a key (e.g. after a successful sign-in). */
export const resetRateLimit = (key: string) => windows.delete(key)

/** Limits for each kind of request. */
export const LIMITS = {
  /** Sign-in attempts per IP address (an office often shares one address). */
  signInPerIp: { max: 60, windowMs: 10 * 60_000 },
  /** Sign-in attempts per account. */
  signInPerAccount: { max: 10, windowMs: 10 * 60_000 },
  /** Any CRM action per person (generous: stops runaway scripts, not people). */
  actionsPerUser: { max: 300, windowMs: 60_000 },
  /** Document downloads per person. */
  downloadsPerUser: { max: 60, windowMs: 60_000 },
} as const
