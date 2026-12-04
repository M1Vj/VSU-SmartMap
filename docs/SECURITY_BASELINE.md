# Production security baseline

Last reviewed: 2026-12-04

This document records the controls that protect the public VSU SmartMap source,
build, deployment, and production data. It is an operational baseline, not a
claim that the system can never be compromised.

## Repository and change control

- `main` accepts changes only through pull requests.
- History rewrites and branch deletion are blocked, with no bypass actors.
- Required checks run against the current `main`, review threads must be
  resolved, stale reviews are dismissed, and history remains linear.
- Workflow tokens default to read-only, cannot approve pull requests, and
  Actions must be GitHub-owned or explicitly allowlisted and SHA-pinned.
- CODEOWNERS identifies the maintainer for the repository and its high-risk
  automation, authentication, API, and database boundaries.
- Web commits require sign-off, merged branches are deleted automatically, and
  private vulnerability reporting is enabled.

## Automated security gates

- Quality gates cover types, lint, the full test suite (across `app/`,
  `components/`, `hooks/`, `lib/`, and `tools/`), 2-stage chat evaluations
  (12 golden fixtures + 8 production pipeline checks), production build,
  dependency audit (`npm audit --omit=dev --audit-level=high`), local database
  reset, navigation DB integration tests, adversarial RLS matrices, and
  release-version consistency.
- Security gates (`security.yml`) enforce `npm audit --omit=dev
  --audit-level=high` (rejecting high/critical advisories across production
  dependencies), lockfile install hygiene, sensitive tracked file paths,
  high-confidence credential formats, and `zizmor` GitHub Actions workflow
  auditing.
- GitHub Dependabot, dependency security updates, secret scanning with push
  protection, and CodeQL default setup are enabled.
- Third-party Actions are pinned to immutable commit SHAs and checkout does not
  persist credentials.

## Application and deployment controls

- Vercel production deployments are restricted to protected branches; preview
  deployments accept branch builds. Environment administrators cannot bypass
  these branch policies.
- `proxy.ts` explicitly matches `/admin/:path*`, `/owner/:path*`, and
  `/api/:path*` (even when paths end in image-like extensions) alongside all
  application pages. It sets per-request CSP script nonces
  (`script-src 'self' 'nonce-...'`), clickjacking (`X-Frame-Options: DENY` and
  `frame-ancestors 'none'`), MIME-sniffing (`nosniff`), referrer, COOP,
  permissions policies, and production HSTS
  (`max-age=63072000; includeSubDomains; preload`).
- Framework disclosure through `X-Powered-By` is disabled (`poweredByHeader: false`).
- Request identifiers (`x-request-id`) are generated at the server boundary
  rather than trusted from clients.
- Abuse-prone public writes — including server-backed bug and navigation route
  reports (`app/actions/bug-reports.ts`), suggestions, chat, and admin login —
  use strict Zod validation (rejecting forged fields and enforcing
  `safeHttpUrlSchema` for HTTP/HTTPS URLs), unified trusted-IP extraction
  (`getTrustedClientIp`), HMAC-peppered durable quotas (`consumeRateLimit`),
  Cloudflare Turnstile where anonymous, generic failures, and server-only
  privileged clients.
- **Vercel edge trust contract (`lib/security/rate-limit.ts`)**: Production
  trusted-IP extraction prioritizes `x-vercel-forwarded-for`, which the Vercel
  Edge Network overwrites with the verified client IP so untrusted callers
  cannot spoof rate-limit subjects. `x-forwarded-for` and `x-real-ip` remain
  fallbacks for local/non-Vercel proxies; any alternative reverse proxy must
  strip and overwrite client-supplied forwarding headers before forwarding to
  Next.js.
- PostgREST `.or()` filters escape query metacharacters (`buildEventSearchFilter`
  and `buildRoomSearchFilter`), and Chat Ops CSV exports neutralize spreadsheet
  formula payloads.
- Daily cron retention (`/api/cron/storage-retention`, Bearer-secret gated via
  constant-time comparison) reclaims expired pending uploads, event proofs,
  verification documents, Chat Ops rows, and expired rate-limit buckets in
  bounded batches (`cleanup_security_rate_limit_buckets(p_older_than, p_limit)`
  with `p_limit = 1000`, clamped `1..5000`).

## Authentication and data controls

- Every protected `/admin/*` page calls `requireAdminSession()` as
  defense-in-depth (in addition to `proxy.ts` session refresh and
  `assertAdminAction()` on server mutations). Editable user metadata is never an
  authorization source; roles are resolved from `app_user_roles` plus the
  server-only break-glass allowlist.
- Admin password sign-in (`app/admin/login/actions.ts`) is rate-limited per
  trusted IP (`auth:admin-login`, 10 attempts per 15 minutes) and returns a
  uniform error message for invalid credentials and unauthorized accounts.
- Owner media uploads enforce content verification rather than trusting client
  MIME types: images are decoded and re-encoded to WebP via `sharp`
  (`lib/uploads/policy.ts`, `app/owner/actions.ts`), verification PDFs require
  `%PDF-` magic header bytes (`hasPdfMagicBytes`), and kept offering room-photo
  paths are strictly verified against both the DB-loaded existing path set and
  `^<listingId>/rooms/[0-9a-f-]+\.webp$` (`isValidKeptOfferingImagePath`) to
  block path traversal and cross-listing object references.
- **Private bug report screenshots (`bug-report-screenshots`)**: New bug and
  navigation route screenshots upload server-side to the private
  `bug-report-screenshots` bucket (`<reportId>/<uploadId>.webp`, `screenshot_url`
  stored as `NULL`) and are served exclusively to authenticated admins through
  `/api/admin/bug-screenshots/[id]` via 60-second signed URLs with
  `cache-control: private, no-store` and generic 404 denials.
- **Atomic v2 database RPCs and write boundaries
  (`supabase/migrations/20261204000000_v2_security_and_atomicity.sql`)**:
  - Direct `anon` and `authenticated` `INSERT`/`UPDATE`/`DELETE` privileges on
    `boarding_house_listings`, `boarding_house_offerings`, and
    `boarding_house_photos` are revoked so all mutations route through server
    actions and `service_role`-only `SECURITY DEFINER` RPCs (`SET search_path = ''`).
  - `public.approve_owner_application(UUID, UUID, TEXT)` verifies both durable
    `identity` and `authority` verification document rows in
    `owner_verification_documents` before granting `boarding_house_owner`.
  - `public.update_owner_listing_atomic(...)` enforces optimistic concurrency
    (`expected_status`, `expected_updated_at`), blocks suspended edits, forces
    `pending_review` when required, and updates listing fields (including
    `thumbnail_url`), offerings, photos, and moderation audit events in one
    Postgres transaction; Storage deletions run strictly after commit.
  - `public.approve_map_suggestion_atomic(...)` locks pending suggestions
    `FOR UPDATE`, applies `ADD_FACILITY`/`EDIT_FACILITY`/`ADD_ROOM`/`EDIT_ROOM`,
    and marks `suggestions.status = 'APPROVED'` in a single transaction,
    deferring image deletion strictly until after commit.
- Public-schema tables use RLS and explicit grants. Privileged database
  functions use fixed search paths, narrow execution grants, internal identity
  or role checks, and adversarial tests.
- Private uploads, bug screenshots, proof records, rate-limit buckets, answer
  caches, and alert claims are inaccessible to browser roles by design.
- Production database security advisors are reviewed alongside the automated
  local RLS matrices.

## Acceptance contract

```gherkin
Feature: Protected production delivery
  Rule: Unreviewed source cannot become the production main branch

    Scenario: A contributor proposes a change
      Given the change is on a non-default branch
      When a pull request targets main
      Then current required quality and security checks must pass
      And every review thread must be resolved
      And the result must preserve linear history

  Rule: A compromised workflow has least-privilege credentials

    Scenario: A workflow runs for untrusted source
      Given repository workflow permissions default to read-only
      When the workflow checks out the repository
      Then Git credentials are not persisted
      And third-party actions must match an immutable allowlisted SHA

  Rule: Browser responses receive defense-in-depth headers

    Scenario: A user requests a dynamic application route
      When the server returns the response
      Then scripts, frames, forms, objects, and network destinations are constrained
      And clickjacking and MIME-sniffing defenses are present
```

## Known residual risks and review triggers

- `proxy.ts` enforces per-request CSP nonces on `script-src`, while `style-src`
  still permits `'unsafe-inline'` for runtime inline styles required by the
  current map and UI styling stack. Removing `'unsafe-inline'` from `style-src`
  remains a dedicated browser-verified follow-up tracked in
  [issue #58](https://github.com/M1Vj/VSU-SmartMap/issues/58).
- Supabase leaked-password protection is a hosted Auth plan/account control. It
  should be enabled when available. Google OAuth remains the preferred student
  sign-in path, and existing password users remain subject to the configured
  Supabase Auth policy. This is tracked in
  [issue #60](https://github.com/M1Vj/VSU-SmartMap/issues/60).
- Administrative password accounts do not yet require an enrolled second
  factor. Enforcing AAL2 before enrollment and recovery are operationally ready
  could lock out the only maintainer, so this is a staged identity-control
  change rather than an untested toggle.
- A single maintainer cannot provide an independent human approval. Required
  automated gates, no bypass actors, CODEOWNERS, signed-off web commits, and
  resolved review threads provide compensating controls; add one required
  approval when a second trusted maintainer joins. This is tracked in
  [issue #59](https://github.com/M1Vj/VSU-SmartMap/issues/59).
- Routine Dependabot pull requests intentionally exclude semver-major updates
  because framework and database majors require migration verification. Review
  available major updates at least quarterly, record the disposition, and open
  a dedicated migration pull request for each accepted major.
- Review this baseline after framework, GitHub, Vercel, Supabase, authentication,
  upload, LLM, or public-write changes, and at least quarterly.
