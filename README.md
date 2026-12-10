# Svish Realty CRM

A mobile-first CRM for a Dubai real estate brokerage: leads, follow-ups, tasks,
pipeline, team and client documents. Built with Next.js 16, React 19,
Tailwind CSS 4, **MySQL** (Drizzle ORM) and **Firebase Authentication**.

## Run it on your computer

1. Install **Node.js 24** and **MySQL 8**.
2. Install packages: `npx -y pnpm@10.34.3 install`
3. Copy `.env.example` to `.env.local` and fill in the values (MySQL connection
   and Firebase keys). Never commit `.env.local`.
4. Create the tables: `npm run db:migrate`
5. Make yourself the first admin: `npm run db:make-admin -- you@example.com "Your Name"`
6. Start: `npm run dev`, then open http://localhost:3000

## Commands

| Command | What it does |
|---|---|
| `npm run dev` | Start the app for development |
| `npm run build` / `npm start` | Production build / start it |
| `npm run typecheck` | Check the TypeScript code |
| `npm test` | Unit + integration tests |
| `npm run test:e2e` | Browser tests in demo mode (app must be running) |
| `npm run test:e2e:live` | Browser tests incl. real sign-in, permissions and saving |
| `npm run db:generate` | Create a migration after changing `src/db/schema.ts` |
| `npm run db:migrate` | Apply migrations to the database |
| `npm run db:studio` | Browse the database in your browser |
| `npm run db:make-admin -- email "Name"` | Make someone an active admin |
| `npm run db:backup` | Back up the database and uploaded documents |
| `npm run db:restore -- backups/<folder>` | Restore a backup (asks for confirmation) |

## Tests

- **Unit tests** (`tests/unit`) cover Dubai-time handling, money, CSV import,
  dashboard numbers, reminders and rate limiting.
- **Integration tests** (`tests/integration`) call the real save actions against
  a real MySQL database and check permissions, validation and the audit log.
  They need `TEST_DATABASE_URL` in `.env.local`, pointing at a separate database
  whose name ends in `_test` (it is wiped on every run). Without it they are skipped.
- **Browser tests** (`tests/e2e`) drive the real screens on desktop and mobile.
  Demo suites need nothing else; live suites (`test:e2e:live`) create temporary
  test accounts in your Firebase project and local database, then delete them.
  They refuse to run against a non-local database.

Every push to GitHub runs the unit, integration and demo browser tests plus a
production build (`.github/workflows/ci.yml`).

## Backups

`npm run db:backup` writes `backups/<date_time>/` with the compressed database,
a copy of the uploaded documents and a manifest, keeping the newest 14.
Set `BACKUP_DIR` in `.env.local` to a OneDrive/Google Drive folder for an
off-site copy, and schedule the command (e.g. Windows Task Scheduler, daily).
To restore: stop the app, then `npm run db:restore -- backups/<folder>`.

## Security at a glance

- Sign-in with Firebase (Google or verified email/password); new sign-ups wait
  for an admin. Sessions are httpOnly cookies, revoked on sign-out.
- Every query is filtered by role (`src/lib/access.ts`): agents see their own
  leads, managers their team, admins everything. Private notes are owner-only;
  client documents open for managers and admins only.
- An append-only **audit log** records sign-ins, lead changes, assignments,
  archiving, imports, document uploads and every document opening. Admins can
  read it under Settings → Audit log (desktop) or More → Audit log (mobile).
- Rate limits on sign-in and on all actions; security headers (CSP, no framing,
  HSTS in production); server errors are logged as JSON lines.
