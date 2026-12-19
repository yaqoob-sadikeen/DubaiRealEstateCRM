// Which leads the screens keep in the browser: every open lead, and leads won
// or lost in the last RECENT_CLOSED_DAYS days. Older closed leads stay on the
// server and are fetched page by page (Leads → "Older closed"), or in bulk for
// reports that reach further back. Pure: shared by the server and the screens.

export const RECENT_CLOSED_DAYS = 100

/** The Leads page tab (desktop) and chip (phone) for older closed leads. */
export const OLDER_TAB = 'Older closed'

/** Closed leads last changed before this are "older" and not loaded up front. */
export const closedWindowStart = (now: Date = new Date()) => new Date(now.getTime() - RECENT_CLOSED_DAYS * 24 * 60 * 60 * 1000)

/**
 * Whether a report period starting at `from` (null: all time) reaches past the
 * window, so older closed leads created in it must be fetched. A lead created
 * inside the window was also last changed inside it, so shorter periods are
 * already complete.
 */
export const periodNeedsOlderLeads = (from: Date | null, now: Date = new Date()) => !from || from < closedWindowStart(now)
