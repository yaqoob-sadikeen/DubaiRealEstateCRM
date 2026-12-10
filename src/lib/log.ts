import 'server-only'

// Structured server logging. One JSON line per event, so a hosting provider's
// log viewer (or `npm run dev` output) can be searched by `context`.
//
// Never log client data (names, phones, emails, notes): only ids and
// technical details.

type Extra = Record<string, string | number | boolean | null | undefined>

const describe = (error: unknown) =>
  error instanceof Error
    ? {
        error: error.name,
        message: error.message.slice(0, 500),
        // MySQL driver errors carry a code like ER_DUP_ENTRY.
        code: (error as { code?: string }).code,
        stack: error.stack?.split('\n').slice(1, 6).join(' | '),
      }
    : { error: 'NonError', message: String(error).slice(0, 500) }

/** Records an unexpected failure with where it happened. */
export function logError(context: string, error: unknown, extra: Extra = {}) {
  console.error(
    JSON.stringify({ level: 'error', time: new Date().toISOString(), context, ...extra, ...describe(error) }),
  )
}

/** Records a notable but expected event (e.g. a blocked request). */
export function logWarn(context: string, message: string, extra: Extra = {}) {
  console.warn(JSON.stringify({ level: 'warn', time: new Date().toISOString(), context, message, ...extra }))
}
