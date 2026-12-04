# Storage contract

Supabase migrations are the source of truth for storage. Do not create broad
Dashboard policies that bypass the restrictions below.

| Bucket | Read access | Write access | Purpose |
| --- | --- | --- | --- |
| `smartmap-bucket` | Public | Narrow server/admin flows | Facility images, staged suggestion images (`suggestion-images/<tempId>/<uploadId>.webp`), and server-uploaded bug/route report screenshots (`bug-reports/<reportId>/<uploadId>.webp`) |
| `boarding-house-photos` | Signed/private | Listing owner or administrator | Listing gallery photos and room-offering photos (`<listingId>/rooms/<uuid>.webp`) |
| `boarding-house-verification` | Private | Applicant upload flow; owner/admin read rules | Temporary identity and authority evidence (images via `sharp` WebP normalization or PDFs verified by `%PDF-` magic header bytes) |
| `event-proofs` | Private | Narrow server upload flow | Temporary evidence attached to event suggestions |
| `event-images` | Public legacy read | None for ordinary authenticated users | Backward compatibility for older published event images |

## Upload verification and path contracts

- **Public bug/route report screenshots (`smartmap-bucket`)**: Uploaded strictly
  on the server via `app/actions/bug-reports.ts` to
  `bug-reports/<uuid>/<uuid>.webp` after Turnstile verification, trusted-IP rate
  limiting, and `sharp` decoding/WebP re-encoding (`inspectSuggestionImage`). If
  URL resolution or the `bug_reports` database insert fails, the uploaded object
  is deleted immediately.
- **Boarding-house room photos (`boarding-house-photos`)**: New room-offering
  photos are decoded and re-encoded to WebP via `sharp` and written to
  `<listingId>/rooms/<uuid>.webp` (`app/owner/actions.ts`). On listing updates,
  every kept room-photo path must pass `isValidKeptOfferingImagePath`
  (`lib/boarding-houses/owner-security.ts`): `listingId` must be a valid UUID,
  the path must exist in the listing's DB-loaded `oldOfferings` `image_path`
  set, and the path must strictly match `^<listingId>/rooms/[0-9a-f-]+\.webp$`
  (preventing path traversal or cross-listing/gallery object references). Newly
  uploaded objects are removed on save failure, and replaced/removed offering
  images are cleaned up once the database update succeeds.
- **Public suggestion and proof uploads**: Constrained by server-issued upload
  intents, UUID object paths, `sharp` WebP normalization (or `%PDF-` magic-byte
  verification for owner verification PDFs), size bounds, and short retention
  windows.
- Verification and event-proof objects must never be exposed through public
  URLs. Legacy `event-images` objects remain readable until a production
  inventory and migration can confirm they are no longer needed.
- Daily retention cleanup runs through `/api/cron/storage-retention`, reclaiming
  expired pending uploads, event proofs, and verification documents alongside
  Chat Ops rows and expired rate-limit buckets.

Current limits and policy details live in `supabase/migrations/`. Changes must
be made through a reviewed forward migration and verified with `npm run qa:rls`.
