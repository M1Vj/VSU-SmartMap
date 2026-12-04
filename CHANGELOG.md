# Changelog

## v2.0.0
- Add turn-by-turn walking/driving guidance, auto-fit route camera, in-HUD mode switcher, auto-arrival detection, alternate campus routes, and closure detour notices
- Fix live GPS reroute storms, 60Hz compass DOM thrash, iOS Safari compass resume, closed-gate handoffs, closure date/time bugs, boarding-house popup routing storms, Leaflet listener rebinding, and the infinite bottom-right `"Loading route..."` toast race (delayed loading indicator, Sonner macrotask-safe dismiss, and JSON-body/route timeout caps)
- Fix floating `Clear Route` and map pill contrast across light and dark themes, unify smooth cursor-anchored mouse/trackpad continuous scroll-zoom across all four map surfaces (main map, location picker, location preview, and admin navigation editor), and lighten dark-mode roads, campus walkways, and buildings on both vector and raster basemaps
- Add AI Knowledge categories (9 VSU campus domains, additive migration with non-destructive backfill, category-weighted search, chatbot `[Category]` context, and Grouped/Flat admin filter UI)
- Optimize site-wide performance: remove 1,277-line `guides.tsx`, Dexie sync-queue, and Cloudflare Turnstile from root layout critical JS; add `AVIF/WebP`, `optimizePackageImports`, immutable icon/image caching, preconnect hints, parallel `/` startup cache reads, lazy-mounted modals, and instant `/directory` cache-hit rendering
- Add VSU room-code decoding with `?room=` highlighting, offline room lookup, and upcoming events inside facility sheets
- Upgrade Events with `Asia/Manila` formatting, live status/countdown badges, multi-day end dates, one-click `.ics` export, direct map navigation, and hardened PostgREST query escaping
- Add persistent boarding-house shortlist, side-by-side comparison tray with move-in cash calculator, 1-tap college walk-time presets, Owner Console shell with listing completeness scores, and admin offering review
- Upgrade Student Schedule with isolated NextClassCard countdown and 1-tap navigation, color-coded interactive week grid, live conflict preview, `.ics` import/export defaults, and sync reconciliation/drain reliability fixes
- Harden Service Worker (`v18`) with split HTML/RSC caches, CSP-safe offline cache metadata, stale-while-revalidate OpenFreeMap styles, update-ready toast, PWA shortcuts, and resilient Dexie cache helpers
- Upgrade AI Chat retrieval, boarding-house ranking, key-failure rotation, SSE/abort handling, actionable cards, follow-up chips, Stop/Copy/Export UX, Chat-Ops integrity, and a 2-stage production pipeline eval harness
- Harden security and reliability across admin pages (`requireAdminSession`), Turnstile replay protection, unified trusted IP rate limiting with 429 audit throttling, proxy/middleware route matchers and HSTS, owner room-photo path-traversal protection, server-backed bug/route reports, PostgREST `PT409` conflict codes, storage cleanup ordering, and safe HTTP URL validation
- Upgrade light-mode WCAG AA contrast, rich VSU dark palette, UI primitives, safe-area insets, global accessibility (skip-link target, error boundary headings), SEO canonical/sitemap/robots (`/geo-debug` noindex), help guides, CI bootstrap readiness, SHA-pinned CodeQL Advanced Setup, and dependency hygiene

## v1.6.1
- Isolate release CI from untrusted pull-request npm caches to prevent dependency cache poisoning

## v1.6.0
- Add a private, offline-first student schedule with recurring meetings, next-class guidance, conflict warnings, and campus map handoff
- Share ranked facility name, code, alias, and room search between the campus map and schedule
- Add local JSON backup/restore and standards-compliant ICS calendar export
- Add Settings controls for student navigation visibility; Map, Schedule, Directory, and Chat are enabled by default
- Prevent stale route requests and competing map camera transitions during rapid navigation handoffs
- Make service-worker installation bounded and resilient, precache `/schedule`, and keep personal schedule data out of Cache Storage
- Add disabled-first, private account schedule sync setup and disclose explicit consent, sensitive exports, deletion tombstones, and rollback requirements
- Keep auth, API, Supabase REST/RPC, and non-GET requests network-only in the service worker
- Restore complete optimal long-route navigation and make route camera changes explicit through My Location
- Normalize every uploaded and previewed image through decoded WebP re-encoding, including HEIC/HEIF sources
- Add an auditable chat-operations console, bounded feedback, release-bound traces, health checks, retention, alerting, and deterministic evaluations
- Harden public event reads against transient provider failures without caching failure states
- Remove duplicate Gemini registry initialization errors while preserving bounded key and model fallback
- Establish protected-main governance, least-privilege SHA-pinned CI, CodeQL, secret scanning, dependency review, private vulnerability reporting, and a documented production security baseline
- Add full local Supabase reset, navigation integration, and adversarial RLS matrices to required CI

## v1.5.0
- Add boarding-house discovery with map/list views, listing details, reviews, and room options
- Add owner onboarding and listing management flows
- Add admin boarding-house moderation and management tools
- Improve AI chat grounding, answer caching, markdown rendering, and boarding-house responses
- Improve map labeling, pin decluttering, routing behavior, and in-app help guidance

## v1.2.5
- Standardize admin dialog layouts with a shared scaffold
- Fix bug report and room suggestion dialogs overflowing when images are attached
- Remove duplicate target facility label in suggestion review
- Allow clearing optional facility codes (store as NULL)

## v1.2.4
- Add image credits and contact fields for facilities and rooms
- Display photo credits in facility, room, and zoom views
- Extend admin and suggestion flows to capture credits and contacts
- Improve image uploads with adaptive compression and old-image cleanup
- Tighten facility sheet layout and reduce map pin size
- Bump facilities and service worker cache versions
- Fix offline cached map navigation loop on mobile
- Improve mobile geolocation reliability with low-accuracy fallback

## v1.2.3
- Fix chat page duplicate title suffix
- Add Turnstile captcha to bug report dialog
- Hide exposed database URLs in admin bug reports
- Force fresh data on admin dashboard for recent activity
- Add pinch-to-zoom gesture support for all image dialogs
- Improve image dialog mobile sizing (85vh height)
- Optimize dialog animations with GPU acceleration
- Add Google site verification meta tag

## v1.2.2
- Fix revalidate admin suggestions after submissions
- Fix preserve room suggestion fields when adding images
- Fix stabilize PH date formatting for hydration
- Fix fallback upload for suggestion images
- Fix suggestions flow and map loading hotfix
- Add Vercel Analytics
- Add Open Graph and Twitter card metadata

## v1.2.0
- Add Cloudflare Turnstile captcha to suggestion modals
- Add bulk reject action for admin suggestions
- Add Supabase realtime subscription for suggestions
- Add Philippine timezone date formatting
- Refactor Turnstile to use native API with idempotency support

## v1.1.0
- Add satellite map view toggle in settings
- Optimize mobile pinch-to-zoom smoothness
- Fix mobile modal stacking with Select z-index
- Fix RLS for public suggestion submissions
- Add CSS touch and GPU optimizations for mobile zoom
- Update branding icons

## v1.0.0
- Campus map with category pins, selection, and directory handoff
- Directory search/filter with URL sync and cached facilities
- AI chat assistant with streaming responses and facility matches
- User suggestion flows (add/edit) with admin approval and history tracking
- Admin console for facilities/rooms CRUD, image upload, and activity feed
- Offline-ready PWA: cached tiles/data, offline page, installable manifest
- Accessibility pass (focus handling, ARIA labels, keyboard nav)
- Performance tuning (lazy map loading, bundle analyzer, caching)
