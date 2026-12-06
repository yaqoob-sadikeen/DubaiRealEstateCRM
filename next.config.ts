import type { NextConfig } from 'next'
import path from 'path'
import { fileURLToPath } from 'url'

const dirname = path.dirname(fileURLToPath(import.meta.url))

const nextConfig: NextConfig = {
  turbopack: {
    root: path.resolve(dirname),
  },
  // Hide the floating "N" dev badge: it covers the mobile bottom navigation.
  // Build/runtime errors still show in the dev overlay.
  devIndicators: false,
  // Self-contained server bundle in .next/standalone for Docker/VPS hosting.
  output: 'standalone',
  // The MySQL driver and Firebase Admin run on the server only.
  serverExternalPackages: ['mysql2', 'firebase-admin'],
  experimental: {
    serverActions: {
      // Document uploads go through a Server Action (15 MB limit + form overhead).
      bodySizeLimit: '16mb',
    },
  },
  // NOTE: Never put secrets in an `env` block here; values there are bundled
  // into browser JavaScript. Server code reads process.env directly.
}

export default nextConfig
