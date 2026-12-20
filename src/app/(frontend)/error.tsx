'use client' // Error boundaries must be Client Components

import { useEffect } from 'react'

/** Shown instead of a blank screen when something on a page crashes. */
export default function ErrorPage({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error(error)
  }, [error])
  const reference = (error as { digest?: string } | null)?.digest

  return (
    <main className="flex min-h-screen items-center justify-center bg-[#f3f5f8] p-6 text-[#1d2433]">
      <section className="w-full max-w-sm rounded-2xl bg-white p-6 text-center shadow-sm">
        <p className="text-xs font-semibold tracking-[0.14em] text-[#711323]">SVISH REALTY CRM</p>
        <h1 className="mt-2 text-lg font-semibold">Something went wrong</h1>
        <p className="mt-2 text-sm text-[#5b6472]">
          Your saved work is safe. Try again, or reload the page if the problem continues.
        </p>
        <div className="mt-5 flex justify-center gap-2">
          <button
            onClick={() => retry()}
            className="rounded-lg bg-[#711323] px-4 py-2 text-sm font-semibold text-white"
          >
            Try again
          </button>
          <button
            onClick={() => window.location.reload()}
            className="rounded-lg border border-[#dfe3ea] px-4 py-2 text-sm font-semibold"
          >
            Reload
          </button>
        </div>
        {reference && <p className="mt-4 text-[length:calc(11px*var(--text-scale))] text-[#8d95a2]">Error reference: {reference}</p>}
      </section>
    </main>
  )
}
