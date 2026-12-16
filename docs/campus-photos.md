# Campus photos

Open a facility and choose **Upload photo** under **Campus photos**. No account is required. Choose a photo you took, add an optional credit and confirm permission to publish it. Avoid people, license plates and restricted details.

## Review

Map uploads use the same guest submission service as **Suggest edit**. The app verifies the challenge and binds the pending image to the suggestion. Only the image and its credit are proposed for the selected facility. Admins review it in **Suggestions** before it appears as the facility photo. Review credit, privacy, rights and the location before approving. No rewards are issued.

For a photo added through **Upload photo** or **Suggest edit**, the server records `photoPermission: "campus-map-v1"` in the pending suggestion after the contributor confirms they took the photo and allow publication on the campus map. The review process excludes this acknowledgement from the facility fields.

## Existing gallery

Previously submitted gallery photos are separate from guest edits. The gallery shows the latest 12 approved photos. The legacy authenticated gallery API and **Admin → Suggestions → Campus photos** still support moderation. Removing an image hides it before deletion. If cleanup fails, retry it from the moderation queue. A deleted pin retires its images.

The migration `20261216090823_campus_photos.sql` creates a private gallery bucket and a service-only moderation table. Keep the Supabase service key, Turnstile secret and rate-limit pepper server-side. The gallery uses status-checked image endpoints. Guest suggestions use the original SmartMap suggestion upload bucket and review process.

The hosted project assigned version `20261216090823` when it applied the reviewed migration. The earlier draft had version `20261212042708`. If a separate environment ran that draft, compare its table, triggers, policies and bucket with the reviewed SQL and reconcile its migration history before deploying. Do not replay the table and policy creation against an existing gallery.

## Local checks

```sh
node --experimental-test-module-mocks --import tsx --test app/api/campus-photos/route.test.ts
node scripts/check-campus-review.mjs
PGLITE_ROOT=/path/to/isolated-fixture node scripts/check-campus-photos.mjs
```

The second check runs the admin panel in Playwright with simulated requests, including a failed deletion and a retry after reload. Use PLAYWRIGHT_CHROMIUM to select an existing browser binary. The third check uses an isolated package containing @electric-sql/pglite 0.3.15. It creates synthetic roles, facilities and storage tables in memory. None of the checks use real accounts or uploads.
