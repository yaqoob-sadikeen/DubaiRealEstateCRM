import type { NextConfig } from 'next'
import path from 'path'
import { fileURLToPath } from 'url'

const dirname = path.dirname(fileURLToPath(import.meta.url))
const isDev = process.env.NODE_ENV !== 'production'
const firebaseAuthDomain = process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN

// Content Security Policy: which sites the page may load code from and talk to.
// Firebase sign-in needs Google's APIs and the project's auth domain (popup).
const csp = [
  "default-src 'self'",
  // Next.js inlines small bootstrap scripts; the dev server also needs eval.
  // 'wasm-unsafe-eval' lets the on-device ID reader (WebAssembly, /ocr) start; it does not allow eval().
  `script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval' https://apis.google.com https://www.gstatic.com${isDev ? " 'unsafe-eval'" : ''}`,
  // The Inter font is loaded from Google Fonts (styles.css).
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "img-src 'self' data: blob: https:",
  "font-src 'self' data: https://fonts.gstatic.com",
  [
    "connect-src 'self'",
    'https://identitytoolkit.googleapis.com',
    'https://securetoken.googleapis.com',
    'https://www.googleapis.com',
    'https://apis.google.com',
    // Firebase's Google sign-in checks connectivity against www.google.com.
    'https://www.google.com',
    ...(firebaseAuthDomain ? [`https://${firebaseAuthDomain}`] : []),
    ...(isDev ? ['ws:', 'wss:'] : []),
  ].join(' '),
  [
    'frame-src',
    'https://accounts.google.com',
    'https://apis.google.com',
    ...(firebaseAuthDomain ? [`https://${firebaseAuthDomain}`] : []),
  ].join(' '),
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  // Nobody may embed the CRM in a frame (clickjacking).
  "frame-ancestors 'none'",
  // (No upgrade-insecure-requests: it breaks `npm start` on http://localhost;
  // the HSTS header below enforces HTTPS once the app is hosted.)
].join('; ')

const securityHeaders = [
  { key: 'Content-Security-Policy', value: csp },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  // Google sign-in's popup needs to talk back to this window.
  { key: 'Cross-Origin-Opener-Policy', value: 'same-origin-allow-popups' },
  { key: 'Permissions-Policy', value: 'camera=(self), microphone=(self), geolocation=(), payment=(), usb=()' },
  // Browsers only honour HSTS over HTTPS; harmless on localhost.
  ...(isDev ? [] : [{ key: 'Strict-Transport-Security', value: 'max-age=31536000; includeSubDomains' }]),
]

const nextConfig: NextConfig = {
  turbopack: {
    root: path.resolve(dirname),
  },
  // Hide the floating "N" dev badge: it covers the mobile bottom navigation.
  // Build/runtime errors still show in the dev overlay.
  devIndicators: false,
  // Self-contained server bundle in .next/standalone for Docker/VPS hosting.
  output: 'standalone',
  // Don't advertise the framework in response headers.
  poweredByHeader: false,
  // The MySQL driver and Firebase Admin run on the server only.
  serverExternalPackages: ['mysql2', 'firebase-admin'],
  experimental: {
    serverActions: {
      // Document uploads go through a Server Action (15 MB limit + form overhead).
      bodySizeLimit: '16mb',
    },
  },
  async headers() {
    return [{ source: '/:path*', headers: securityHeaders }]
  },
  // NOTE: Never put secrets in an `env` block here; values there are bundled
  // into browser JavaScript. Server code reads process.env directly.
}

export default nextConfig
