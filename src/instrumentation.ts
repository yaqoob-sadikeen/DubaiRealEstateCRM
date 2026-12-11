// Runs once when the server starts (Next.js instrumentation hook).

export async function register() {
  // Reminders run in the Node.js server only (not the Edge runtime or during `next build`).
  if (process.env.NEXT_RUNTIME !== 'nodejs' || process.env.NEXT_PHASE === 'phase-production-build') return
  const { startPushScheduler } = await import('./lib/push-scheduler')
  startPushScheduler()
}
