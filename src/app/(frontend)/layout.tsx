import React from 'react'
import type { Metadata, Viewport } from 'next'
import './styles.css'
import { TEXT_SIZE_SCRIPT } from '@/lib/text-size'

const title = 'Svish Realty CRM'
const description =
  'A mobile-friendly CRM for Dubai real estate teams to manage buyer and investor leads, track follow-ups and deals, and coordinate agents.'

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL || 'http://localhost:3000'),
  title,
  description,
  // Internal staff tool: keep it out of search engines.
  robots: { index: false, follow: false },
  icons: { icon: '/favicon.svg' },
  manifest: '/manifest.webmanifest',
  openGraph: { title, description },
}

export const viewport: Viewport = {
  themeColor: '#711323',
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        {/* The text size chosen on this device (Settings → Appearance), before the first paint. */}
        <script dangerouslySetInnerHTML={{ __html: TEXT_SIZE_SCRIPT }} />
      </head>
      <body className="min-h-screen bg-white text-zinc-950 antialiased">
        <div id="root" tabIndex={-1}>
          {children}
        </div>
      </body>
    </html>
  )
}
