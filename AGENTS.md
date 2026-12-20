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
  must include the matching scope (`leadScope`, `taskScope`, `dealScope`, `documentScope`,
  `userScope`, ...).
- `src/lib/app-auth.ts` – `getCurrentAppUser()`; staff records live in MySQL
  and are linked to Firebase by `firebase_uid` (or verified email on first sign-in).
- `src/app/(frontend)/api/app-auth/session` – exchanges a Firebase ID token
  (Google or verified email/password) for an httpOnly session cookie.
- `src/app/(frontend)/actions.ts` – Server Actions for leads, tasks, staff,
  properties, viewings and settings; `deal-actions.ts` (deals, payment
  schedules), `compliance-actions.ts` (KYC) and `property-actions.ts` (photos)
  hold the newer ones. Validate and allowlist every field and return
  `{ ok, data } | { ok: false, error }`. Shared helpers (`fail`, `throttle`,
  `findLeadInScope`) are in `src/lib/action-helpers.ts`.
- `src/lib/crm-data.ts` – loads the data the screens need.
- `src/lib/storage.ts` – private file storage for client documents (local disk
  by default, `STORAGE_DIR`); downloads go through `/api/documents/[id]`.
- `src/lib/audit.ts` – append-only audit log (`audit()`); record sign-ins, lead
  changes, assignments, archiving, imports, staff changes and every document
  upload/opening. Never store note text or file contents.
- `src/lib/rate-limit.ts` – in-memory limits (sign-in, actions, downloads).
- `src/lib/log.ts` – `logError`/`logWarn`: JSON log lines with ids only, never client data.
- `src/lib/dubai-time.ts`, `src/lib/money.ts`, `src/lib/crm-insights.ts` – shared
  date (always Asia/Dubai), currency and dashboard logic used by every screen.
- `src/lib/lead-validation.ts` – `validateLead()` shared by the save action,
  CSV import and the inbound API (also sets `phoneKey`, the last 9 digits used
  for duplicate checks: `src/lib/phone.ts`).
- `src/lib/matching.ts` (lead ↔ property), `src/lib/templates.ts` (WhatsApp),
  `src/lib/assignment.ts` (round-robin / least-busy routing).
- `src/app/(frontend)/api/leads/inbound` – inbound-lead API for portals/Zapier,
  authenticated by `integration_keys` (only SHA-256 hashes are stored).
- `src/lib/deals.ts` (commission, AML flag), `src/lib/compliance.ts` (KYC
  checklist), `src/lib/reports.ts`, `src/lib/calendar.ts` – pure logic shared by
  server and screens, unit-tested.
- `src/lib/offline-queue.ts` + `public/sw.js` – offline mode: calls/notes and
  task ticks queue on the device (see `syncOfflineQueue` in crm-actions); the
  service worker caches app code and the last page in production only, never
  `/api/*`; sign-out deletes the cached page. It also shows push notifications
  (in development it runs as `sw.js?dev=1`: push only, no caching).
- `src/lib/push.ts` (`sendPush`, `pushLater`), `src/lib/push-scheduler.ts` (every-minute
  reminders and the 08:30 summary, started from `src/instrumentation.ts`),
  `src/lib/notifications.ts` (wording/timing, client-safe) and `push-actions.ts`
  (devices, preferences): Web Push with VAPID keys (`npm run push:keys`). Send from
  actions with `pushLater(() => sendPush(...))` so saving never waits; reminders
  use a `key` so each goes out once. Notifications show on lock screens: names,
  times and places only, never notes, budgets or documents. Only real push-service
  endpoints are accepted (the server POSTs to them).
- Phone extras: `src/lib/my-day.ts` (home "My day": overdue, today, uncontacted
  new leads), `src/lib/call-log.ts` (every Call button calls `rememberCall`; on
  return the app asks "How did the call go?" and logs a call activity), and
  manifest `shortcuts` (`/?open=my-day|add-lead|log-call|tasks`, handled in
  MobileApp and CRMApp).
- KYC ID scan: `src/lib/mrz.ts` (pure MRZ parser with check digits) and
  `src/lib/id-scan.ts` (tesseract.js in the browser). The photo is read on the
  device only; the engine and model are copied from node_modules to `public/ocr/`
  by `scripts/copy-ocr-assets.mjs` (postinstall/predev/prebuild, git-ignored) and
  need `'wasm-unsafe-eval'` in the CSP. Never load OCR code or models from a CDN.
  ID numbers and dates never go into the audit log.
- Portal listings: `src/lib/portal-feed.ts` (pure: XML in the Property Finder layout, which
  Bayut also reads; listing references `SR-...`; only Available properties with a permit
  number that are ticked for that portal) and `src/lib/portal-listings.ts`. Each portal
  has one secret link (`portal_feeds`, SHA-256 hashes only, `portal-actions.ts`, admins)
  served by `/api/portal-feed/[token]`; photos of listed properties only are served
  under that link for the portal to copy. Only managers/admins tick portals.
- WhatsApp sending: `src/lib/whatsapp.ts` (Cloud API, server-only), `whatsapp-format.ts`
  (pure: numbers, 24-hour window, webhook parsing), `whatsapp-inbox.ts` and
  `whatsapp-actions.ts`. Replies arrive at `/api/whatsapp/webhook` (signature checked
  with `WHATSAPP_APP_SECRET`), are matched to a lead by phone and logged on the timeline
  (`whatsapp_messages` + an activity); the owner gets a push without the message text.
  Without the settings the composer only opens WhatsApp (`wa.me`) as before.
- Automatic stage changes: `src/lib/stage-rules.ts` (pure, shared with the demo logins)
  and `src/lib/stage-automation.ts` (`applyStageEvent`, called after a call/meeting/WhatsApp
  is logged, a WhatsApp is sent or received, a viewing is booked or done, or the budget and
  area are filled in). Forward only, never into or out of Won/Lost; each move adds a timeline
  note (no author, shown as "Automatic") and an audit entry. A call counts as answered unless
  its notes start with No answer / Call back later / Wrong number (`leads.missed_calls` counts
  unanswered ones for the "Still interested?" list in My day). The admin turns rules on or off
  in Settings → Pipeline & sources (`workspace_settings`, `stage-actions.ts`).
- Insights (pure, unit-tested; desktop and phone): `src/lib/stage-time.ts` (time in each
  stage, stalls, stage-to-stage conversion; history read from the audit log's stage changes by
  `loadStageHistory`, so every stage change must stay audited with `changes.stage`),
  `src/lib/lead-score.ts` (hot lead score 0–100 with reasons; `lastReplyISO` comes from
  `scopedLeads`), `src/lib/targets.ts` (`sales_targets`, `target-actions.ts`: managers set their
  agents', the admin anyone's; nobody their own) and `src/lib/lead-merge.ts` + `merge-actions.ts`
  (managers/admin merge a duplicate: every lead_id row moves, empty details are filled, the
  duplicate is archived, never deleted).
- Archived leads: `archive-actions.ts` lists them (`leadDeleteScope`: managers their team's, the
  admin everyone's) and restores one (`lead.restore` in the audit log); `ArchivedLeads.tsx` is the
  list (desktop Leads → Archived, phone More → Archived leads). Duplicates archived by a merge
  show "Merged into …" and cannot be restored (their rows moved to the kept lead). Managers and
  the admin can also archive ticked leads from the Leads bulk bar (`archiveLeadsAction`).
- Lead window (`src/lib/lead-window.ts`): the screens load open leads and leads won or lost in the
  last 100 days (`workingSetLeads` in crm-data). Older closed leads stay on the server: the Leads
  "Older closed" tab (desktop) / chip (phone) pages through them (`lead-list-actions.ts`), reports
  for This year / All time fetch the ones they need, and a lead opened by id that isn't loaded is
  fetched (`ensureLead` in CRMApp). New screens must not assume every lead is in the browser.
- Agent payouts (`commission_payouts`; `recordPayoutAction`/`deletePayoutAction` in deal-actions,
  managers for their team and the admin): the agent is owed their share of the commission
  received, less payouts; a payout may not exceed the rest of their full share. `Payouts.tsx`
  shows them on each deal and a per-agent panel with a monthly statement (print or save as PDF).
  A deal with payouts can't be deleted, only cancelled.
- Calendar links (`calendar_feeds`, SHA-256 hashes only; `calendar-actions.ts`, `calendar-links.ts`):
  each person may make one private link, served by `/api/calendar/[token]` as iCalendar
  (`icsCalendar` in `src/lib/calendar.ts`): the viewings they run, names, times and places only.
- Two-step sign-in for admins (`src/lib/mfa.ts`, `src/lib/totp.ts`, `/api/app-auth/mfa`): after
  the password or Google step an admin's session loads nothing (`getCurrentAppUser` is null; use
  `getSessionState` for the two-step state) until they give an authenticator code or a one-time
  recovery code; first sign-in sets it up (QR code). Secrets are encrypted with `MFA_SECRET_KEY`;
  each code works once (`mfa_last_step`). Demo logins skip it. A locked-out admin is reset with
  `npm run mfa:reset -- email`. Live tests enrol the test admin with a known key (`passTwoStep`
  in tests/e2e/lib.cjs).
- Email from the CRM: `src/lib/email.ts` (SMTP via nodemailer, server-only; `SMTP_*`, `EMAIL_FROM`),
  `src/lib/email-templates.ts` (pure: defaults, placeholders, mailto, HTML) and `email-actions.ts`.
  The Email button (ContactButton `email`, slate `--contact-email`) opens `EmailComposer`; sent mail
  shows the agent's name with Reply-To the agent, and is logged as an `email` activity (the audit log
  never gets the subject or text). Without SMTP it opens the email app and logs it. The admin edits
  the templates in Settings → Email (`workspace_settings` key `email_templates`).
- Accountant's export (Deals → Export for accountant, managers their team, the admin everyone; never
  agents): `src/lib/accounting-export.ts` builds five sheets for a month or a year and `src/lib/xlsx.ts`
  (pure, no dependencies) writes the .xlsx, so demo logins build it in the browser. Text is written as
  inline strings, never formulas. Each download is audited (`export.accounts`).
- Signed-in devices (`user_sessions`, `src/lib/sessions.ts`, `session-actions.ts`): each sign-in gets a
  row (SHA-256 of the cookie only) and `getSessionState` accepts the cookie only while its row exists.
  Signing out ends this device only; Settings → Security lists devices and signs others out; the admin's
  "Sign out everywhere" (Team page) and deactivating someone end all their sessions and delete their
  push subscriptions (`push_subscriptions.session_id` ties a device's notifications to its sign-in).
- New sign-in alerts (`src/lib/sign-in-alerts.ts`, `known_devices`): each browser gets a long-lived httpOnly
  `svish-device` cookie (SHA-256 only stored). A sign-in from a browser the person hasn't used (not their very
  first) sets `user_sessions.new_device`, sends a push (kind `security`, never turned off or paused) and an
  email linking to `/?open=security&session=<id>`, where "This wasn't me" (`endSessionAction(id, true)`) signs
  it out and forgets the browser (`auth.not_me` in the audit log).
- @mentions (`src/lib/mentions.ts` pure, `mention-notify.ts`, `mention-actions.ts`, `lead_mentions`): the server
  finds "@Full Name" in a saved note itself (`saveActivityAction` → `recordMentions`); only people who can open
  the lead count (admins, the lead team's manager, the owner). They get a push without the note (kind
  `mentions`) and a bell alert for 14 days (`CRMInitialData.mentions`). Agents' staff lists hold only
  themselves, so the note box asks `mentionableAction` who can be mentioned (`use-mentionable.ts`).
  `NoteInput` is the shared note box (mentions + voice); `NoteText` highlights mentions in timelines.
- Voice notes (`src/lib/speech.ts`): on-device speech recognition only (`processLocally`, Chrome/Edge 139+);
  otherwise the button says to use the keyboard's microphone. Never use an online speech service. Needs
  `microphone=(self)` in the Permissions-Policy (next.config.ts).
- Quiet hours (`users.quiet_hours`, `inQuietHours` in notifications.ts, Settings → Notifications): `sendPush`
  skips people in their quiet hours or days off (Dubai time) unless `urgent` (new leads) or kind
  `security`/`test`; a keyed reminder skipped this way isn't marked sent.
- Automatic follow-ups (`src/lib/follow-up-sequence.ts` pure, `follow-up-runner.ts`, `follow-up-actions.ts`,
  `follow_up_runs`, `workspace_settings` key `follow_up_sequence`): after a lead's first contact (not a note),
  each step (day N: remind the owner with a task, or email a template from the owner's name) runs once,
  09:00–19:00 Dubai, from the every-minute timer, until the client replies (`lastReplyByLead` in
  `lead-contact-queries.ts`), the lead is won/lost or someone stops it on the lead. On by default (day 2, 7,
  30, reminders) for leads first contacted after it was turned on (`since`). The admin edits it in Settings →
  Follow-ups. The timer now always starts (push reminders only when push is set up).
- System health (Settings → System health, the admin only; `src/lib/system-health.ts` pure, `health-actions.ts`):
  database and migrations, Firebase, the two-step key, email, WhatsApp, push, the reminder timer, follow-ups,
  portal feeds, backups (newest `manifest.json` in `BACKUP_DIR`) and storage space. Services record their last
  success and failure with `recordServiceOk`/`recordServiceError` (`service_status`; plain problem text only,
  never client data or setting values).
- Property brochure (`src/lib/pdf.ts`, a small PDF writer with no dependencies; `brochure.ts` pure layout;
  `brochure-images.ts` crops photos on the device): a one-page A4 PDF (logo, photos, price, facts, permit number,
  the agent's name and email; never notes or matching leads), shared from the phone or downloaded.
- Calculator (`src/lib/mortgage.ts`, `MortgageCalculator.tsx`, on a property and on sale deals): UAE Central Bank
  loan limits, monthly payment, Dubai fees (estimates, labelled so) and off-plan payment plans, copied as text.
- Phone and desktop comfort: "Move all overdue to tomorrow" (`src/lib/reschedule.ts`, `schedule-actions.ts`: the
  person's own items only), pull-to-refresh with "Updated … ago" (`src/mobile/PullToRefresh.tsx`; the browser's
  own pull-to-reload is off on phones), placeholder outlines while loading (`src/components/Skeleton.tsx`,
  `app/(frontend)/loading.tsx`; use them instead of "Loading…"), lead changes shown at once and put back if
  saving fails (`persistLead`), and text size 90–150% per device (`src/lib/text-size.ts`): every font size
  is `calc(Npx * var(--text-scale))` (Tailwind sizes too, via `@theme`), so write new sizes the same way.
- Sharing a property: `src/lib/property-share.ts`; the Share button uses the phone's
  share menu with the photos as files (fetched with the session, never made public) and
  copies the text on computers; an optional lead gets a timeline note.
- Profile pictures: `profile-actions.ts` (anyone may change their own, admins
  anyone's), files in private storage at `avatars/<users.avatar_id>`, served to
  signed-in staff by `/api/avatars/[id]`; `ProfilePhoto.tsx` crops to a 512 px
  square JPEG on the device (dropping photo metadata) before upload.
- `src/components/realestate/` – Properties (with photos), viewings, deals,
  KYC, reports, WhatsApp composer, duplicate warning and admin settings, shared
  by desktop and mobile. Charts use one hue (`--ui-chart`) with values labelled. Wrap new
  shared UI in `ui-scope` and use the `--ui-*` colour tokens so it follows the theme.
- `src/components/CRMApp.tsx` holds the app's state and picks the desktop or phone UI. Desktop
  screens live one per file in `src/components/desktop/` (`shared.tsx` for small shared pieces,
  `Shell.tsx` sidebar/top bar, `Dashboard`, `LeadsPage`, `LeadDetail`, `CalendarPage`, ...); the
  phone app is `src/mobile/MobileApp.tsx` with its screens beside it (`parts.tsx`, `MobileHome`,
  `MobileLeads`, `MobileLeadDetail`, `MobileSheets`, `MobileFeaturePage` for the More pages, ...).
  Screens load with `next/dynamic` when first opened (a computer never downloads the phone app and
  vice versa), and `preloadScreens` in CRMApp fetches the rest once signed in so offline mode has
  them: add a new screen to both. `src/lib/crm-actions.ts` wraps the Server Actions so demo logins
  stay in the browser.
- "Are you sure?" questions use `confirmAction()` (`src/components/confirm.tsx`, an in-app dialog
  that follows the theme on desktop and phone); never `window.confirm`/`alert`. Browser tests accept
  it with `autoConfirm(page)` from tests/e2e/lib.cjs.
- Desktop dashboard: My day and Hot leads (`src/components/desktop/MyDay.tsx`, the same `buildMyDay`
  and lead scores as the phone). Desktop Calendar page: a Monday–Sunday week of viewings, tasks and
  follow-ups (`src/lib/week-view.ts`, pure, from `calendarItems`; Mine/Everyone for managers and the
  admin).
- Reports: fixed periods or custom dates (`periodRange`), each headline figure compared with the
  period before (`previousRange`, `compareFigures` in `src/lib/reports.ts`), Download Excel
  (`src/lib/report-export.ts`, built in the browser from the figures on screen: totals only, never
  client details) and Print or save as PDF (desktop). Each download is audited (`export.report`,
  `report-actions.ts`).

## Roles

Admin: everything. Manager: their team's leads, tasks and documents; cannot add
users. Agent: only leads and tasks assigned to them; no admin changes. New
sign-ups are inactive Agents until an admin activates them on the Team page.

Hierarchy (`src/lib/team-structure.ts` on the server, `src/lib/hierarchy.ts` for
the screens): the admin is above everyone; each manager runs exactly one team (a
new manager always gets a team of their own); each agent works in at most one
manager's team. Agents in no team, or in a team without a manager, see no leads
until a manager takes them on (`setAgentManagerAction`): managers can take free
agents and release their own, never another manager's; admins can move anyone.
When someone leaves a team their clients stay with that team's manager
(`leaveTeam`); with no manager there, the clients move with them
(`moveLeadsToTeam` also moves tasks, documents, viewings, deals and payments).

Lead ownership: every lead has an owner, a manager or an agent, never an admin.
A lead nobody is chosen for stays with the manager or agent who saves it; admins
must choose. "Won" is never picked by hand: "Convert to deal" (`ConvertToDeal`)
creates the deal, and a lead with a live deal is Won; cancelling or deleting its
last deal puts it back to Negotiation (`syncLeadStage` in `deal-actions.ts`).

## Database changes

All times are stored in UTC: the app sets `time_zone = '+00:00'` on every
connection (`src/db/index.ts`), so `CURRENT_TIMESTAMP` defaults are UTC even when
the MySQL server runs in local time. Any new script that writes to MySQL must do
the same.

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
  `NEXT_PUBLIC_FIREBASE_APP_ID`, `FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY`,
  `MFA_SECRET_KEY` (secret, 32+ random characters; without it admins can't finish signing in, and
  changing it means admins set up two-step again).
  Optional: `STORAGE_DIR`, `DATABASE_SSL_CA`, `DATABASE_SSL`, `ENABLE_DEMO_LOGIN`,
  `TEST_DATABASE_URL` (integration tests; database name must end in `_test`),
  `BACKUP_DIR`, `BACKUP_KEEP`, `MYSQLDUMP_PATH`, `MYSQL_PATH`,
  `NEXT_PUBLIC_VAPID_PUBLIC_KEY` + `VAPID_PRIVATE_KEY` (push; private key is secret),
  `VAPID_SUBJECT`, `PUSH_REMINDERS=off`, `APP_URL`, `WHATSAPP_TOKEN` +
  `WHATSAPP_APP_SECRET` + `WHATSAPP_VERIFY_TOKEN` (secrets) + `WHATSAPP_PHONE_NUMBER_ID`,
  `WHATSAPP_OPENING_TEMPLATE`, `WHATSAPP_TEMPLATE_LANGUAGE`, `WHATSAPP_API_VERSION`, `SMTP_HOST`,
  `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD` (secret), `EMAIL_FROM`.
- Use Tailwind utilities for new UI; `styles.css` holds the existing design
  tokens and component styles.
- Never hard-code colours. Dark mode works only through tokens defined once with
  a light and a dark value: desktop `--page`, `--surface`, `--surface-2`, `--ink`,
  `--ink-2`, `--muted`, `--line`, `--accent-text` (maroon text; `--navy` is for
  fills), `--red-text`, `--green-text`; status labels and notices use `--tone-*`
  (`bg-[var(--tone-amber-bg)]` etc.) on desktop and mobile. `tests/e2e/demo-contrast.cjs`
  checks text contrast on every desktop screen in light and dark.
- Logo: only the client's official artwork in `public/brand/`, unchanged and never
  redrawn. On black (login panel) use `svish-realty-reversed.svg`
  (white & burgundy, background removed); on white use `svish-realty-primary.svg`.
  The desktop sidebar and the phone's top bars are white in light mode and black in
  dark mode, so they carry both (`<Brand themed />`; `.m-logo-for-light/-dark` on the
  phone) and CSS shows the matching one. Phone bars use the `--m-head-*` tokens,
  never fixed black. Never put the logo in a
  white box. Sidebar buttons are the Uiverse pill style (credit kept in styles.css):
  burgundy `--navy` on hover and for the current page, never another hue.
- Other Uiverse pieces (credit kept in the component and in styles.css): `BellButton`
  (no circle, bar text colour), `SettingsNav` (glider radio, burgundy `--accent-text`),
  `GalaxyButton` (Convert to deal; `--galaxy-*` tokens: burgundy & black glow in light,
  burgundy & white in dark), `TaskTick` (task tick boxes, green tick, desktop and phone)
  `GlassRadio` (phone List / Board / Calendar) and `ContactButton` (Call, WhatsApp and
  Email on a lead's page, desktop and phone; fills on hover/focus, `--contact-*` tokens: WhatsApp
  green-teal, Call burgundy, Email slate; the phone shrinks all three a little to fit one row).
  Each keeps a real, focusable input or button underneath.
- React Bits pieces (credit kept in the component and in styles.css; they use the
  `motion` package): `TimeWheel` (the wheel behind every due-time field in
  `DueDateTimePicker`; typing a time still works, phones get the wheel instead of
  the keyboard) and `SwipeRow` (swipe a notification left to delete it, desktop and
  phone; deleted ids are kept per person on the device, `deletedAlertIds` in
  crm-insights, like read/unread). Install packages with pnpm (`pnpm-lock.yaml`).
- Server Actions: call `throttle(user)` after the session check, log unexpected
  errors with `logError`, and `audit()` important changes.
- No sample or hard-coded data in real screens; demo data lives only in
  `demoLeads()`/`demoTasks()` for the one-click demo logins.
- Before finishing a change run `npm test`, `npm run build`, and with the app
  running `npm run test:e2e` (and `npm run test:e2e:live` for data changes).
  Add tests for new behaviour in `tests/`.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
