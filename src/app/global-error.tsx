'use client' // Error boundaries must be Client Components

import { useEffect } from 'react'

/** Last-resort screen when even the page layout fails. Uses inline styles: global CSS may not load. */
export default function GlobalError({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error(error)
  }, [error])
  const reference = (error as { digest?: string } | null)?.digest

  return (
    <html lang="en">
      <body
        style={{
          margin: 0,
          minHeight: '100vh',
          display: 'grid',
          placeItems: 'center',
          background: '#f3f5f8',
          fontFamily: 'system-ui, sans-serif',
          color: '#1d2433',
        }}
      >
        <main style={{ maxWidth: 360, padding: 24, background: '#fff', borderRadius: 16, textAlign: 'center' }}>
          <p style={{ fontSize: 11, letterSpacing: '0.14em', color: '#711323', fontWeight: 600 }}>
            SVISH REALTY CRM
          </p>
          <h1 style={{ fontSize: 18 }}>Something went wrong</h1>
          <p style={{ fontSize: 14, color: '#5b6472' }}>Your saved work is safe. Please try again.</p>
          <button
            onClick={() => retry()}
            style={{
              marginTop: 12,
              padding: '8px 16px',
              border: 0,
              borderRadius: 8,
              background: '#711323',
              color: '#fff',
              fontWeight: 600,
            }}
          >
            Try again
          </button>
          {reference && <p style={{ marginTop: 16, fontSize: 11, color: '#8d95a2' }}>Error reference: {reference}</p>}
        </main>
      </body>
    </html>
  )
}
