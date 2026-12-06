# Svish Realty CRM

Next.js 16 (App Router) + React 19 + Tailwind CSS v4 CRM for a Dubai real estate
brokerage. Self-hosted: **MySQL** (via Drizzle ORM) is the database and
**Firebase Authentication** handles sign-in. There is no Payload CMS and no
Figma Make; do not reintroduce either.

## Stack

- `src/db/schema.ts` – every MySQL table (Drizzle). IDs are UUID strings.
- `src/db/index.ts` – the shared connection pool (`db`). Server-only.
- `drizzle/` – generated SQL migrations. Never edit an applied migration.
- `src/lib/access.ts` – who-can-see-what scopes. **Every** query for CRM data
  must include the matching scope (`leadScope`, `taskScope`, `documentScope`,
  `userScope`, `privateNoteScope`, ...).
- `src/lib/app-auth.ts` – `getCurrentAppUser()`; staff records live in MySQL
  and are linked to Firebase by `firebase_uid` (or verified email on first sign-in).
- `src/app/(frontend)/api/app-auth/session` – exchanges a Firebase ID token
  (Google or verified email/password) for an httpOnly session cookie.
- `src/app/(frontend)/actions.ts` – Server Actions for all writes; validate and
  allowlist every field and return `{ ok, data } | { ok: false, error }`.
- `src/lib/crm-data.ts` – loads the data the screens need.
- `src/lib/storage.ts` – private file storage for client documents (local disk
  by default, `STORAGE_DIR`); downloads go through `/api/documents/[id]`.
- `src/app/(frontend)/api/ask-svish` – AI assistant (OpenAI, `OPENAI_API_KEY`).
- `src/components/CRMApp.tsx` (desktop) and `src/mobile/` (mobile) – the UI.
  `src/lib/crm-actions.ts` wraps the Server Actions so demo logins stay in the
  browser.

## Roles

Admin: everything. Manager: their team's leads, tasks and documents; cannot add
users. Agent: only leads and tasks assigned to them; no admin changes. New
sign-ups are inactive Agents until an admin activates them on the Team page.

## Database changes

1. Edit `src/db/schema.ts`.
2. `npm run db:generate` – writes a new migration to `drizzle/`.
3. Review the SQL, then `npm run db:migrate`.

Confirm with the user before changes that can lose data (dropping or renaming
columns/tables, narrowing types, adding NOT NULL/UNIQUE to existing data).

## Rules

- Server-only modules (`src/db`, `src/lib/app-auth.ts`, `src/lib/access.ts`,
  `src/lib/storage.ts`, `src/lib/firebase-admin.ts`) must never be imported by
  client components.
- Secrets live in `.env.local` (never committed). Only `NEXT_PUBLIC_*` values
  reach the browser; never give a secret that prefix. Never print secret values.
- Required settings: `DATABASE_URL`, `NEXT_PUBLIC_FIREBASE_API_KEY`,
  `NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN`, `NEXT_PUBLIC_FIREBASE_PROJECT_ID`,
  `NEXT_PUBLIC_FIREBASE_APP_ID`, `FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY`.
  Optional: `OPENAI_API_KEY`, `OPENAI_MODEL`, `STORAGE_DIR`, `ENABLE_DEMO_LOGIN`.
- Use Tailwind utilities for new UI; `styles.css` holds the existing design
  tokens and component styles.
- Run `npm run typecheck` and `npm run build` before finishing a change.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
