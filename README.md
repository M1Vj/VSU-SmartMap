# Campus SmartMap for VSU

Smart, offline-friendly campus navigation for Visayas State University. Browse facilities, search rooms, plan a private weekly class schedule, navigate with real walking routes, find verified off-campus boarding houses, chat with an AI assistant, and manage everything through a secure admin console.

![Campus SmartMap for VSU Banner](public/vsu-banner-21x9.png)

## Quick Links
- Map: `/`
- Schedule: `/schedule`
- Boarding houses: `/boarding-houses`
- Directory: `/directory`
- Events: `/events`
- Chat: `/chat`
- Owner console: `/owner`
- Admin: `/admin`
- Offline page: `/offline`

Project policies: [Contributing](CONTRIBUTING.md) · [Security](SECURITY.md) ·
[Governance](GOVERNANCE.md) · [Data and assets](docs/DATA_AND_ASSETS.md)

## Overview
- Interactive map (OpenFreeMap vector + Esri satellite with place/road labels) with category pins rendered individually at every zoom, an accessible anchored selection popup, and a single map runtime that owns navigation state
- Turn-by-turn walking and driving navigation on an admin-editable campus path graph, with auto-fit route camera, in-HUD walking/driving mode switcher, auto-arrival banner, alternate campus routes, closure detour notices, nearest open-gate handoff (excluding closed gates) to real road routing for off-campus starts, and throttled compass & GPS reroute gating
- Directory & rooms: ranked search/filter, VSU room-code decoding with `?room=` highlighting, offline `db.rooms` fallback, upcoming events inside facility sheets, and direct map handoff
- Campus events calendar with `Asia/Manila` formatting, live `"Happening Now"` and countdown badges, timeframe tabs, multi-day end dates, one-click `.ics` export, and direct map navigation
- Boarding houses & Owner Console: owner-submitted, admin-verified off-campus listings with multi-room offerings, photos, amenities/safety checklists, reviews, price-anomaly flagging, routed walk times, student filters, persistent shortlist, side-by-side comparison tray with move-in cash calculator, 1-tap VSU college walk-time presets, a dedicated Owner Console shell (`app/owner/layout.tsx`) with sign-out & 0–100 listing completeness score, and admin offering/room review
- Private, offline-first weekly schedule with optional account-owned cross-device sync, isolated `NextClassCard` countdown & 1-tap `"Walk there"`, color-coded interactive week grid, live conflict preview, JSON backup/restore, `.ics` export (120-day default), and `.ics` import
- AI chat assistant (Gemini via `@google/genai` Google Gen AI SDK) with real key-failure rotation (RPM/RPD cooldowns), model fallback ladder, token usage tracking, answer caching, per-IP rate limits, boarding-house awareness, actionable cards (`Navigate`, `View on Map`, `View Event`, `View Details`), follow-up chips, and Stop/Copy/Export UX
- Community add/edit suggestions and server-backed bug/route reports (`app/actions/bug-reports.ts`) with Turnstile verification, rate limiting, and admin moderation
- Interactive per-page guides (spotlight tours) for students, owners, and admins
- Offline-ready PWA (`v18` service worker) with split HTML/RSC caches, cached map assets/tiles, update-ready toast, PWA shortcuts, and a built-in offline landmark guide
- Admin dashboard for facilities/rooms CRUD, boarding-house moderation, navigation graph editing, bug triage, AI knowledge management, and Chat Ops
- Accessibility-focused (WCAG AA contrast, keyboardable tabs, focus rings, ARIA labelling)

## Tech Stack
- Next.js 16 (App Router, Turbopack), React 19, TypeScript
- Tailwind CSS + shadcn/ui, lucide-react
- Supabase (Postgres + RLS, Auth, Storage)
- Leaflet + MapLibre GL (vector basemap bridge) behind a pure map-runtime controller: explicit navigation phases, committed-route identity, prepared-graph routing, and pointer/popup interaction gateways
- Google Gen AI SDK + Gemini for chat

## Requirements
- Node.js 22+
- npm 10+
- Docker Desktop, Colima, or another Docker-compatible runtime
- Supabase CLI (the project scripts run the pinned CLI with `npx`)
- Gemini API keys (optional; required only for AI chat)
- Map tiles need no key (OpenFreeMap + OSM/CARTO/Esri public endpoints)

## Getting Started

**Before resetting:** Use a disposable Docker environment with no existing
SmartMap stack. A separate checkout is not enough. `dev:bootstrap` resets the
local database. Do not rely on `.env.local` checks to protect local data: even an
accepted local URL does not prove the stack is disposable. See the
[contributor setup guide](CONTRIBUTING.md#development).

1. Install the locked dependencies.
   ```bash
   npm ci
   ```
2. Start and reset the project-local Supabase stack, create synthetic fixture
   accounts, and generate an ignored loopback `.env.local`.
   ```bash
   npm run dev:bootstrap
   ```
3. Run the app.
   ```bash
   npm run dev
   ```

Bootstrap does not need maintainer or hosted-project credentials. If your
checkout uses a hosted `.env.local`, leave it untouched and use a separate checkout
in the disposable Docker environment.

## Supabase Setup
- Local configuration is committed in `supabase/config.toml` and uses PostgreSQL 17.
- `npm run db:reset` discards existing local database state before applying migrations
  and `supabase/seed.sql`. Run it only in the disposable environment above.
- `npm run qa:seed` refreshes synthetic boarding-house fixtures; it refuses hosted Supabase URLs.
- See `docs/storage-bucket.md` for the exact public/private bucket contract.

### Google identity for schedule sync

Schedule sign-in uses Google only as a Supabase Auth identity provider. It
requests identity scopes (`openid`, email, and profile); it does not read or
write Google Calendar. This OAuth client is separate from the Gmail OAuth
credentials used for notification email.

Keep the client secret out of git. For local Supabase, set
`SUPABASE_AUTH_EXTERNAL_GOOGLE_CLIENT_ID` and
`SUPABASE_AUTH_EXTERNAL_GOOGLE_CLIENT_SECRET` in the local CLI environment. In
Google Cloud, configure:

- Authorized JavaScript origin: `http://127.0.0.1:57321`
- Authorized redirect URI: `http://127.0.0.1:57321/auth/v1/callback`

For a hosted Supabase project, replace `<project-ref>` and configure:

- Authorized JavaScript origin: `https://<project-ref>.supabase.co`
- Authorized redirect URI: `https://<project-ref>.supabase.co/auth/v1/callback`

Then configure Supabase Auth URL Configuration. Local development allows the
exact application callback `http://127.0.0.1:3000/auth/callback`. Production
uses Site URL `https://vsumap.vercel.app` and the exact redirect
`https://vsumap.vercel.app/auth/callback`. If preview authentication is
intentional, add the narrow Vercel pattern
`https://*-<vercel-team-or-account-slug>.vercel.app/auth/callback`, replacing
the placeholder with the actual slug; do not use a global `**` wildcard.
Preview and production settings must be configured in their corresponding
Supabase projects. These instructions describe required setup and do not imply
that any hosted project is already configured.

## Environment Variables
Notes:
- Variables prefixed with `NEXT_PUBLIC_` are exposed to the browser.
- Keep `SUPABASE_SERVICE_ROLE_KEY` server-only (never expose it in the client).

```
NEXT_PUBLIC_SUPABASE_URL=...           # Supabase project URL
NEXT_PUBLIC_SUPABASE_ANON_KEY=...      # Supabase anon/publishable key
SUPABASE_SERVICE_ROLE_KEY=...          # Service role key (admin actions)
NEXT_PUBLIC_SCHEDULE_ACCOUNT_SYNC_ENABLED=false # Missing/non-true disables account sync
SUPABASE_AUTH_EXTERNAL_GOOGLE_CLIENT_ID=...      # Local Supabase Auth provider
SUPABASE_AUTH_EXTERNAL_GOOGLE_CLIENT_SECRET=...  # Local only; never expose to browser
NEXT_PUBLIC_TURNSTILE_SITE_KEY=...     # Cloudflare Turnstile site key
TURNSTILE_SECRET_KEY=...               # Cloudflare Turnstile server secret
ABUSE_RATE_LIMIT_PEPPER=...            # Long random server-only value
BREAK_GLASS_ADMIN_USER_IDS=...         # Comma-separated auth user ids that always resolve as admin
NEXT_PUBLIC_GEOAPIFY_KEY=...           # (optional) walking-route provider — see Routing below
NEXT_PUBLIC_ORS_KEY=...                # (optional) OpenRouteService key — alternative provider
GEMINI_API_KEYS=key1,key2,...          # Comma-separated Gemini API keys (rotated per request)
GEMINI_MODEL_IDS=gemini-3.5-flash-lite,gemini-3.1-flash-lite  # Ordered stable Flash-Lite fallback ladder
```

### Routing (walking directions + boarding-house walk times)
Off-campus navigation and the boarding-house "walking time" use a real walking
router. With **no key**, requests use the keyless **OSRM-DE** foot router
(`routing.openstreetmap.de`) — works out of the box but is a community demo
(~1 req/s, no SLA, non-commercial), so under load some results fall back to a
labelled straight-line estimate. For production, set **one** free key
(precedence: Geoapify → OpenRouteService → OSRM):

- **Geoapify** (recommended) — https://geoapify.com. Free, no card, 3000/day.
  Restrict the key to your domain in the dashboard, then set `NEXT_PUBLIC_GEOAPIFY_KEY`.
  Keep the "Powered by Geoapify" attribution.
- **OpenRouteService** — https://account.heigit.org. Free, no card, 2000/day,
  cleanest self-host path. Set `NEXT_PUBLIC_ORS_KEY`. Its key can't be
  domain-locked, so prefer it for low-traffic / non-commercial use.

On-campus routing runs on an admin-editable path graph (nodes/edges with gate
nodes marking the external↔internal handoff); routes from outside campus enter
through whichever gate minimizes total detour.

## Scripts
- `npm run dev` — start Next.js (Turbopack)
- `npm run db:start` — start the local Supabase stack
- `npm run db:reset` — discard local database state and apply migrations/seeds
- `npm run dev:bootstrap` — start/reset local Supabase and create synthetic fixtures
- `npm run build` — production build
- `npm run start` — serve production build
- `npm run lint` — ESLint
- `npm test` — unit tests across `app/`, `components/`, `hooks/`, `lib/`, and `tools/` (`node:test` via `tsx`)
- `npm run test:map-e2e` — [isolated map smoke tests](#isolated-map-smoke-tests) against an already-running app in Google Chrome
- `npm run qa:rls` — adversarial boarding-house RLS smoke test against loopback Supabase
- `npm run qa:rls:schedules` — adversarial student-schedule RLS smoke test against loopback Supabase
- `npm run eval:chat` — 2-stage offline chat evaluation (12 golden fixtures + 8 production pipeline checks) without calling Gemini

For local chat development, run `npm run dev` and open `/chat` to test the app flow.
The provider contract tests in `npm test` and the 2-stage `npm run eval:chat` suite use synthetic fixtures and need no Gemini credentials.
Live answers in the local app still require server-only `GEMINI_API_KEYS`.

## Project Structure
- `app/(student)` — student-facing map, schedule, boarding houses, directory, events, chat, info, offline
- `app/owner` — boarding-house owner console (listings, offerings, photos, vacancy)
- `app/admin` — admin shell: facilities/rooms CRUD, boarding-house moderation, navigation editor, AI knowledge
- `app/api` — API routes (chat)
- `components` — shared UI/map/boarding-house/owner/admin/chat components
- `lib` — supabase clients, queries, context, constants, AI helpers, pathfinding
- `public/sw.js` — custom service worker for offline caching

## Offline & PWA
- Service Worker `v18` (`public/sw.js`) separates static assets (`vsu-smartmap-v18`), HTML navigations (`vsu-smartmap-html-v18`), and Next.js RSC payloads (`vsu-smartmap-rsc-v18`), and marks cached HTML documents with a CSP-safe `<meta name="vsu-offline-cache" content="1">` tag.
- OpenFreeMap styles and TileJSON (`/styles/*`, `/planet`) use stale-while-revalidate caching inside a bounded `map-assets-v1` cache, while OpenFreeMap, CARTO, and Esri tiles are stored in a bounded `map-tiles-v2` cache. OpenStreetMap Standard tiles use the browser's HTTP cache instead of the offline tile cache. API, same-origin auth, exact `*.supabase.co/auth/v1/` project requests, Supabase REST/RPC, admin/owner routes, and non-GET requests are never cached offline.
- Updates are non-disruptive: `next.config.ts` serves `/sw.js` with `Cache-Control: no-cache, no-store, must-revalidate` and `Service-Worker-Allowed: /`, and `components/service-worker-registration.tsx` displays an `"App update ready"` toast that posts `SKIP_WAITING` on user reload.
- `public/manifest.json` includes installable icons and PWA `shortcuts` for Schedule, Directory, Boarding Houses, and AI Chat; theme color matches brand green.
- After the worker takes control, disconnect and open or reload `/` or `/offline` for a searchable, north-up diagram of seven VSU Baybay landmarks. Select a place for coordinates and approximate straight-line distance and direction from Main Gate. The guide ships with the worker and needs no downloaded tiles, fonts or live services. Reconnect for the full map, walking directions and other online features.
- At `/schedule`, choose **Show guest classes** to read weekly times and locations saved as a guest in this browser. Anyone sharing the browser can do this. The guide reads only validated guest rows from the scoped v11 database. It cannot display account schedules, migrate older databases, edit classes or sync. Guest classes can be absent if storage was cleared or unavailable. Keep an open tab for features you already loaded.
- These fallback documents apply to the three bare paths on network failure. Use **Try again** or **Reconnect** to load the original page. Other pages and query URLs can still show a script-free retry page. The worker never saves the guide or class data in Cache Storage. It accepts only separate credential-free copies of eligible public HTML and Flight responses, rejecting private, no-store and nonce-bearing pages. Production Next documents currently fail those checks even for guests. Activation retires earlier page markers while retaining the static and map caches.
- Run `node --test e2e/sw-session-cache.test.mjs` with Playwright Chromium installed to exercise sign-out and offline recovery on a disposable loopback origin. Set `CHROMIUM_EXECUTABLE_PATH` to use an existing Chromium binary. To include the upgrade regression, set `SMARTMAP_OLD_SW` to a separate copy of `public/sw.js` from `a23363b5`. The test checks its digest and demonstrates synthetic replay until the waiting update takes control.
- Schedule facility fields and directory room searches use the same ranked name, code, alias, and room search as the campus map, with Dexie `db.facilities` and `db.rooms` offline fallbacks when connectivity is limited.
- Guest schedules make no schedule network requests. Optional account sync stores courses in private, account-owned Supabase rows for cross-device use; it does not share them with Google or Google Calendar.
- JSON backup and ICS exports contain private schedule details, including subjects, times, and locations. Store and share them carefully. JSON backup import is read locally on the device and replaces the current schedule only after confirmation; export a backup before clearing browser data or deleting account data.
- The Android app is a TWA wrapper around the deployed site, so web deploys update mobile automatically.

## Roles & Access
- Students browse anonymously; writing reviews requires Google sign-in.
- Boarding-house owners sign in with Google and manage listings in the dedicated Owner Console shell (`app/owner/layout.tsx`) with sign-out and a 0–100 listing completeness score; substantive edits to a live listing (including gallery or room-offering photo/label changes) send it back to admin review.
- Admin console at `/admin` uses Supabase Auth email/password (rate-limited with uniform login errors) plus break-glass allowlist, with defense-in-depth `requireAdminSession()` checks across all protected admin pages.
- Public mutations such as suggestions and server-backed bug/route reports (`app/actions/bug-reports.ts`) enforce Zod validation, Turnstile, and unified trusted-IP rate limiting (`getTrustedClientIp`) before using server-only `SUPABASE_SERVICE_ROLE_KEY`; Supabase RLS remains the hard backstop.

## Contributing
- Base branch: `main`; open a pull request from a focused branch
- Branch naming: `feature/<slug>`, `fix/<slug>`, `docs/<slug>`, or `chore/<slug>`
- Commits: Conventional Commits (`feat(scope): ...`, `fix(scope): ...`, `docs(scope): ...`, `chore(scope): ...`)
- Read `CONTRIBUTING.md`, keep PRs focused, and run the documented quality gates before opening a PR

## QA & Verification
- Lint: `npm run lint`
- Unit tests: `npm test`
- Types: `npm run typecheck`
- Chat evals: `npm run eval:chat`
- Build: `npm run build`
- Dependency audit: `npm audit --omit=dev --audit-level=high`
- RLS: `npm run qa:rls` and `npm run qa:rls:schedules`
- Manual flows to verify before release:
  - Map load, pin selection and anchored popup at multiple zooms, wheel-zoom continuity, category filter, search, turn-by-turn walking/driving navigation (on- and off-campus start), mode switcher, alternate routes, closure detours, and auto-arrival banner
  - Directory search/filter, VSU room-code `?room=` highlight, offline room lookup, facility sheet upcoming events, and "View on Map" handoff
  - Events list in `Asia/Manila` timezone, `"Happening Now"`/countdown badges, timeframe tabs, `.ics` export, and direct map navigation
  - Boarding houses: filters, persistent shortlist, comparison tray & move-in cash calculator, 1-tap college walk-time presets, detail page (photos zoom, room options, reviews), owner console create/edit & completeness score → admin offering/room review → publish
  - Schedule: `NextClassCard` countdown & `"Walk there"`, color-coded week grid, add/edit/delete with live conflict preview, TBA locations, JSON backup/restore (including the signed-in cross-device replace warning), `.ics` export (120-day default) & `.ics` import, two-device conflict resolution (including stale-revision re-review if a newer cloud sync updates the conflict while open), quota-error recovery (hitting the 200-course cloud limit preserves local courses/outbox and succeeds after freeing a slot and selecting `"Sync now"`), reload, and offline reload
  - Chat: streaming responses, actionable cards, follow-up chips, Stop/Copy/Export UX, boarding-house questions, and rate-limit messaging
  - Suggest add/edit and server-backed bug/route report flows with admin review/triage
  - Admin CRUD (facilities, rooms, images, history), boarding-house moderation, AI knowledge cache refresh, and Chat Ops review/export
  - Offline & PWA: visit `/offline`, toggle network to confirm cached tiles/data, verify `"App update ready"` toast and PWA install/shortcuts


### Isolated map smoke tests

Install Google Chrome separately. The Playwright command does not start the app
or Supabase. Use the [disposable local setup](#getting-started) with fictional
data and no production credentials, and start the app before running the tests.
Do not point this command at production or a shared environment.

In a POSIX shell, replace the address below if your isolated app uses a different port:

```bash
MAP_E2E_BASE_URL=http://127.0.0.1:3000 npm run test:map-e2e
```

This runs the map interaction and vector-style recovery specs. The repository's
hosted Quality workflow does not run this browser suite, so green Quality checks
do not establish a pass here.

## Deployment Notes
- Ensure env vars are set in the hosting platform (Supabase + Gemini; routing key optional)
- Turbopack root is pinned in `next.config.ts` to avoid multi-lockfile resolution issues
- Use `npm run build && npm run start` for production runs

### Schedule sync rollout, privacy, and rollback

`NEXT_PUBLIC_SCHEDULE_ACCOUNT_SYNC_ENABLED` is disabled-first: missing values
and every value other than the literal `true` keep the local guest planner.
Apply the schedule migration and pass RLS isolation checks before enabling a
preview. Keep production set to `false` for the first compatible application
deployment, apply and verify the production schema separately, and enable it
only in a later deliberate deployment. Do not treat this repository
configuration as evidence that production OAuth, schema, or flags are active.

Guest schedules stay on the current device unless the student explicitly signs
in and consents to copying or reconciling them with an account. Signing in alone
does not upload the guest schedule. Students can remove the local account copy
from a shared browser without deleting the cloud copy. Deleting an account
schedule clears active cloud payloads and retains only content-free
synchronization tombstones so offline devices cannot resurrect deleted courses;
account deletion must invoke the same schedule deletion path before the auth
user is removed. A JSON backup should be offered before destructive deletion.

Forward rollback means deploying the compatible app with account sync disabled,
not reverting the database migration. This revokes browser access to the sync
path while retaining private user rows and tombstones for a later re-enable or
controlled deletion. Keep RLS in force during rollback.

The daily retention endpoint also requires server-only `CRON_SECRET`,
`NEXT_PUBLIC_SUPABASE_URL`, and `SUPABASE_SERVICE_ROLE_KEY`. Vercel Cron must
send the exact bearer secret. The service-role key must never enter client
bundles; it is required for bounded retention and account-deletion operations.
After deployment, verify the scheduled job and its logs rather than assuming
cleanup is active.

## License

Project-authored code and assets are available under the [MIT License](LICENSE).
University names, marks, third-party data, and external map services retain
their respective rights and terms.

## Troubleshooting
- Turbopack root warnings: already pinned via `turbopack.root` in `next.config.ts`
- Stale browser baseline warning: update `baseline-browser-mapping` (dev dep) if tooling requests
- Service worker cache misses: clear browser storage and revisit the map to warm caches
- Blank picker maps: Leaflet surfaces need raster tile URLs (`MAP_TILES.rasterStreetUrl`/`rasterDarkUrl`), not the MapLibre vector style URLs
