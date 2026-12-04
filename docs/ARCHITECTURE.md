# Architecture

Campus SmartMap (`v2.0.0`) is a Next.js 16 (App Router, React 19, TypeScript)
application backed by Supabase (PostgreSQL 17 with RLS, Auth, and Storage). The
public map, directory, events, student schedule (guest mode), chat, and verified
boarding-house listings are usable without an account. Owner and administrator
workflows require Supabase Auth and database-backed roles enforced with Row
Level Security (RLS).

## Application surfaces

- **Student app (`app/(student)/` + `app/offline/page.tsx`)**:
  - `/` — interactive campus map (Leaflet + MapLibre GL vector basemap bridge,
    OpenFreeMap + Esri satellite) with turn-by-turn walking/driving navigation,
    prepared campus path graph, nearest open-gate off-campus handoff, alternate
    routes, closure detour notices, auto-arrival detection, and throttled
    compass/GPS tracking.
  - `/directory` — ranked building/office/room directory with VSU room-code
    decoding (`?room=` highlight), offline `db.rooms` fallback, and facility
    sheets showing upcoming events.
  - `/events` — campus events in `Asia/Manila`, live `"Happening Now"` /
    countdown status, timeframe tabs, `.ics` export, and direct map navigation.
  - `/boarding-houses` & `/boarding-houses/[slug]` — verified off-campus
    listings with persistent shortlist, comparison tray + move-in cash
    calculator, 1-tap college walk-time presets, room offerings, and reviews.
  - `/schedule` — offline-first weekly schedule with `NextClassCard`, color-coded
    interactive week grid, live conflict preview, JSON backup/restore, `.ics`
    import/export (120-day default), and optional disabled-first account sync.
  - `/chat` — grounded campus assistant with SSE streaming, actionable cards,
    follow-up chips, Stop/Copy/Export UX, and anonymous turn feedback.
  - `/info` & `/offline` — app information, guides, and offline fallback.
- **Owner Console (`app/owner/layout.tsx` + `OwnerConsoleShell`)**:
  - Authenticated boarding-house owner workspace (`/owner`, `/owner/apply`,
    `/owner/listings/new`, `/owner/login`) with sign-out, 0–100 listing
    completeness scoring, room-offering management, and re-review detection on
    substantive edits.
- **Admin Console (`app/admin/`)**:
  - Protected moderation and operations shell covering dashboard, facilities and
    rooms CRUD, navigation path-graph editor, events, boarding-house and room
    offering review, community suggestions, bug/route reports, notifications,
    logs, AI knowledge management, and Chat Ops. Every protected admin page
    calls `requireAdminSession()` in addition to layout/proxy protections.
- **Route handlers (`app/api/`)**:
  - `/api/chat`, `/api/chat/feedback`, `/api/health/chat`,
    `/api/boarding-houses`, `/api/logs`, `/api/upload-suggestion-image`,
    `/api/admin/chat-ops/export`, `/api/admin/event-proofs/[id]`,
    `/api/admin/logs/export`, and `/api/cron/storage-retention`.

## Edge proxy and security headers (`proxy.ts`)

`proxy.ts` explicitly matches `/admin/:path*`, `/owner/:path*`, and
`/api/:path*` (including paths ending in image-like extensions) alongside all
non-static page routes. On each matched request it:

1. Generates a server-owned `x-request-id` and per-request cryptographic CSP
   nonce (`script-src 'self' 'nonce-...'`).
2. Applies defense-in-depth headers: CSP, `Cross-Origin-Opener-Policy: same-origin`,
   `Permissions-Policy`, `Referrer-Policy`, `X-Content-Type-Options: nosniff`,
   `X-Frame-Options: DENY`, and `Strict-Transport-Security` (`max-age=63072000;
   includeSubDomains; preload`) in production.
3. Refreshes Supabase SSR sessions via `updateSession`.

## Trust boundaries and server-action mutation pipeline

- The browser holds only public configuration and the Supabase anon key. It
  must never receive `SUPABASE_SERVICE_ROLE_KEY`, email credentials, cron/health
  secrets, or `ABUSE_RATE_LIMIT_PEPPER`.
- Server actions (`app/actions/bug-reports.ts`, `app/owner/actions.ts`,
  `app/admin/**/actions.ts`, `lib/actions/events.ts`) validate inputs with Zod
  (including strict object schemas and `safeHttpUrlSchema`), verify
  authentication and roles (`assertAdminAction`, owner ownership checks), enforce
  Cloudflare Turnstile on anonymous writes, and apply unified trusted-IP rate
  limiting (`getTrustedClientIp` + `consumeRateLimit`) before performing
  privileged database or storage operations.
- Image uploads are decoded and re-encoded to WebP with `sharp`; verification
  PDFs are checked for `%PDF-` magic header bytes; kept owner room-photo paths
  are validated against DB state and `<listingId>/rooms/<uuid-or-hex>.webp`; and
  uploaded objects are cleaned up on database write failure.
- Supabase RLS remains the final authorization boundary for browser-accessible
  tables. Administrator status is stored in `app_user_roles`, never inferred
  from an email address or editable user metadata.
- Public search filters that use PostgREST `.or()` escape query metacharacters
  (`buildEventSearchFilter`, `buildRoomSearchFilter`).
- External AI and routing providers receive only the request data needed for
  their feature. Gemini, hosted route-provider keys, email notifications,
  telemetry, cron jobs, and Vercel hosting are optional integrations; Supabase
  is required for the full application.

## Offline, caching, and PWA (`public/sw.js` `v18`)

- Service Worker `v18` splits caches by content type:
  - `vsu-smartmap-v18` — versioned Next.js `/_next/static/*` chunks and static assets
  - `vsu-smartmap-html-v18` — cached student HTML navigations tagged with a
    CSP-safe `<meta name="vsu-offline-cache" content="1">` marker
  - `vsu-smartmap-rsc-v18` — warmed Next.js RSC (`text/x-component`) payloads
  - `map-tiles-v2` — bounded (400 entries) OpenFreeMap, CARTO, and Esri tiles
  - `map-assets-v1` — bounded (128 entries) OpenFreeMap styles/TileJSON
    (stale-while-revalidate) plus sprites and fonts
- OSM Standard tiles bypass SW Cache Storage and rely on the browser HTTP cache.
  `/admin/*`, `/owner/*`, `/api/*`, `/auth/*`, `*.supabase.co/auth/v1/*`,
  Supabase REST/RPC, and non-GET requests remain network-only.
- `/sw.js` is served with `Cache-Control: no-cache, no-store, must-revalidate`
  and `Service-Worker-Allowed: /`. Waiting updates surface a non-disruptive
  `"App update ready"` toast that triggers `SKIP_WAITING` on user confirmation.
- Client IndexedDB (Dexie) stores offline facility/room lookup tables
  (`db.facilities`, `db.rooms`) and account-scoped personal schedule data,
  keeping private schedules out of service-worker Cache Storage.

## AI Chat and 2-stage evaluation pipeline

- Chat generation uses `@google/genai` with `ApiKeyManager` key-failure rotation
  (60-second RPM cooldowns and Pacific-midnight RPD cooldowns), ordered model
  fallbacks, token usage tracking, grounding validation, answer caching
  (`chat_answer_cache`), and LLMOps trace/feedback/alert recording.
- Admin AI Knowledge edits invalidate both the Next.js retrieval cache
  (`updateTag("ai-knowledge")`) and `chat_answer_cache`.
- `npm run eval:chat` (`tools/evals/run-chat-evals.mjs`) runs two offline stages
  with zero external network calls:
  1. **Golden dataset** — 12 deterministic cases in `tools/evals/chat-golden.v1.jsonl`
  2. **Production pipeline stage** — 8 P0 checks covering multi-intent retrieval,
     stopword code guard, history dominance, room hoisting, boarding-house
     filtering, markdown link safety, grounding validation, and prompt-injection
     detection.

## Main data paths

1. Public reads use the anon client and RLS-filtered views/tables (with bounded
   server caching where appropriate).
2. Authenticated owner actions use the signed-in session and verified ownership;
   RLS limits owners to their own profile and listings.
3. Administrator actions resolve a server-verified role (`assertAdminAction`)
   and use narrow service-role operations for moderation, cache invalidation,
   and storage cleanup.
4. Anonymous suggestions and bug/route reports pass Turnstile, trusted-IP rate
   limiting, strict schema validation, and server-side media inspection before
   database writes.
5. Client telemetry is disabled on loopback and is privacy-sanitized and
   rate-limited when sent from a hosted application.

Local development uses the Supabase CLI configuration in `supabase/config.toml`.
`npm run dev:bootstrap` starts and resets only the project-local stack, creates
synthetic fixture accounts, and writes ignored loopback credentials.
