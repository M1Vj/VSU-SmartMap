# Storage contract

Supabase migrations are the source of truth for storage. Do not create broad
Dashboard policies that bypass the restrictions below.

| Bucket | Read access | Write access | Purpose |
| --- | --- | --- | --- |
| `smartmap-bucket` | Public | Narrow server/admin flows | Facility images, staged suggestion images (`suggestion-images/<tempId>/<uploadId>.webp`), and legacy dual-read bug report screenshots (`bug-reports/<reportId>/<uploadId>.webp`) |
| `bug-report-screenshots` | Private (admin-only 60s signed URL via `/api/admin/bug-screenshots/[id]`) | Server-only (`app/actions/bug-reports.ts`) | Server-uploaded WebP bug and navigation route report screenshots (`<reportId>/<uploadId>.webp`) |
| `boarding-house-photos` | Signed/private | Server-only (`service_role` owner/admin flows; direct `authenticated` write policies dropped) | Listing gallery photos and room-offering photos (`<listingId>/rooms/<uuid>.webp`) |
| `boarding-house-verification` | Private | Server-only (`service_role` applicant upload flow; direct `authenticated` write policies dropped) | Temporary identity and authority evidence (images via `sharp` WebP normalization or PDFs verified by `%PDF-` magic header bytes) |
| `event-proofs` | Private | Narrow server upload flow | Temporary evidence attached to event suggestions |
| `event-images` | Public legacy read | None for ordinary authenticated users | Backward compatibility for older published event images |

## Upload verification and path contracts

- **Public bug/route report screenshots (`bug-report-screenshots`)**: Uploaded
  strictly on the server via `app/actions/bug-reports.ts` to the private
  `bug-report-screenshots` bucket at `<reportId>/<uploadId>.webp` after
  Turnstile verification, trusted-IP rate limiting, and `sharp` decoding/WebP
  re-encoding (`inspectSuggestionImage`). Rows store `screenshot_object_path`
  (validated by a DB `CHECK` constraint) with `screenshot_url = NULL`. Admins
  view screenshots through `/api/admin/bug-screenshots/[id]`, which verifies
  admin authorization, validates the UUID, and redirects to a 60-second signed
  URL with `cache-control: private, no-store`. Legacy `smartmap-bucket`
  `screenshot_url` rows remain dual-read in the admin table and are cleaned up
  on report deletion (`app/admin/bugs/actions.ts`) under a shared Postgres
  row-scoped claim lease (`public.claim_bug_report_for_admin_delete` /
  `public.release_bug_screenshot_migration`, 15-minute lease) in two strict
  phases: first, the action acquires the row-scoped Postgres claim (failing
  closed with a retryable error and zero Storage/DB mutations whenever an
  active cross-host migration worker holds the row or the row is mid-migration
  with both `screenshot_object_path` and `screenshot_url` populated); Phase A
  finishes all read-only ownership checks and paginated cross-row legacy
  reference checks strictly before the first Storage object removal; Phase B
  deletes planned owned Storage objects before deleting the `bug_reports` row
  bound to the active `screenshot_migration_claim_token`, releasing the claim in
  `finally` whenever deletion does not complete so the row and remaining
  pointers stay intact for retry. To migrate legacy
  `smartmap-bucket/bug-reports/*` objects into private `bug-report-screenshots`,
  run the default dry-run inventory first
  (`node tools/migrations/migrate-bug-screenshots.mjs`) and rehearse an
  interrupted, resumed, and repeated completion on disposable/staging objects
  before running against production. Execution strictly requires both
  `--execute` and a durable `--receipt-file <path>`
  (`node tools/migrations/migrate-bug-screenshots.mjs --execute --receipt-file <durable-path>`),
  which acquires BOTH the local exclusive `O_CREAT | O_EXCL` (`wx`) write-fence
  lockfile at `<receipt-file>.lock` (failing closed if held locally and
  releasing in `finally`) AND a shared Postgres row-scoped claim lease per
  candidate and resumed leftover row (`public.claim_bug_screenshot_migration` /
  `public.release_bug_screenshot_migration`, 15-minute lease) so concurrent
  migration workers across hosts and live admin deletions cannot race each
  other. Under that row claim, execution writes fsynced project-origin-bound
  SHA-256 receipts, persists `screenshot_object_path` bound to
  `screenshot_migration_claim_token` while preserving `screenshot_url`, gates
  both normal candidate retirement and resumed orphan/leftover retirement
  through the shared `verifyAndRetireLegacySource` verifier (verifying live row
  state, active claim token ownership, paginated cross-row references, and
  current public bytes == current private bytes == durable receipt), and clears
  `screenshot_url` bound to `screenshot_migration_claim_token` before releasing
  the claim in `finally`. On every execute/rerun, completion performs a fresh
  post-run live `bug_reports` rescan (`liveUnresolvedRows`), verifies every live
  private-path row against Storage and any persisted project-bound receipt
  (`retentionVerification.verifiedMigratedRows`, `verifiedPrivateRows`, and
  `unverifiedRows`), and re-lists the public source prefix
  (`inventoryEvidence.publicPrefixEmpty`, inventory evidence only), reporting
  `complete: true` strictly when `unresolved.total === 0`,
  `liveUnresolvedRows === 0`, `remainingLegacyObjects === 0`, and
  `retentionVerification.unverifiedRows === 0`. If the `bug_reports` database
  insert fails, the uploaded object is deleted immediately.
- **Boarding-house room photos (`boarding-house-photos`)**: New room-offering
  photos are decoded and re-encoded to WebP via `sharp` and written to
  `<listingId>/rooms/<uuid>.webp` (`app/owner/actions.ts`). On listing updates,
  every kept room-photo path must pass `isValidKeptOfferingImagePath`
  (`lib/boarding-houses/owner-security.ts`): `listingId` must be a valid UUID,
  the path must exist in the listing's DB-loaded `oldOfferings` `image_path`
  set, and the path must strictly match `^<listingId>/rooms/[0-9a-f-]+\.webp$`
  (preventing path traversal or cross-listing/gallery object references). Listing
  fields, `thumbnail_url`, offerings, gallery photo rows, and moderation events
  commit atomically via `public.update_owner_listing_atomic(...)` (with direct
  `authenticated` `boarding-house-photos` Storage write policies removed). When
  the RPC fails or throws an uncertain/network error, the server reads back
  `boarding_house_listings.thumbnail_url`, `boarding_house_photos.storage_path`,
  and `boarding_house_offerings.image_path` before removing only unreferenced
  uploads (skipping cleanup if readback fails). Replaced/removed gallery and
  offering images are deleted from Storage strictly after the transaction
  commits.
- **Map suggestion & catalog image cleanup**: `approveSuggestion` commits
  catalog mutations and `suggestions.status = 'APPROVED'` atomically via
  `public.approve_map_suggestion_atomic(...)` before removing replaced images;
  direct admin facility/room edits and deletes (`app/admin/facilities/actions.ts`)
  verify no other `facilities` or `rooms` row references an image URL before
  deleting it from Storage.
- **Public suggestion and proof uploads**: Constrained by server-issued upload
  intents, UUID object paths, `sharp` WebP normalization (or `%PDF-` magic-byte
  verification for owner verification PDFs), size bounds, and short retention
  windows. Owner applications cannot be approved by
  `public.approve_owner_application(...)` until both durable `identity` and
  `authority` document rows exist in `owner_verification_documents` with
  server-confirmed `uploaded_at IS NOT NULL` (direct `authenticated` table and
  `boarding-house-verification` Storage write policies are revoked/dropped).
- Verification, bug-screenshot, and event-proof objects must never be exposed
  through public URLs. Legacy `event-images` objects remain readable until a
  production inventory and migration can confirm they are no longer needed.
- Daily retention cleanup runs through `/api/cron/storage-retention`, reclaiming
  expired pending uploads, event proofs, and verification documents alongside
  Chat Ops rows and bounded batches (`p_limit = 1000`) of expired rate-limit
  buckets via `public.cleanup_security_rate_limit_buckets(p_older_than, p_limit)`.

Current limits and policy details live in `supabase/migrations/`. Changes must
be made through a reviewed forward migration and verified with `npm run qa:rls`.
