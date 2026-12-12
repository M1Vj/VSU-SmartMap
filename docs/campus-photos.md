# Campus photos

Choose **Upload photo** in the facility sheet, while exploring in Play mode, or on a building tour. While exploring, choose a SmartMap pin before you upload. Confirm the pin, sign in, select an angle and submit a photo you took. Choose an exterior without people, plates, personal information or restricted details. Google sign-in returns to the map. Reopen the intended pin after signing in.

## Moderation

Open Admin → Suggestions → Campus photos. Compare the larger preview against the pin name, angle and previous views. Reject unrelated, mislabeled, duplicate, low-quality or privacy-sensitive submissions. The server blocks self-review. Use a second administrator for a photo you submitted.

Approval adds the image to the shared gallery and gives its contributor 10 points. Only one pending or approved contribution per account, pin and angle is allowed. The four angles are front, side, back and entrance. Removal hides the image and reverses its points. A Wrong pin decision allows resubmission of the same photo at the correct pin. Other rejection reasons keep the duplicate block. If deletion fails, the photo stays hidden. Open Cleanup in the review panel and retry the private file deletion. The queue persists across reloads until cleanup succeeds. Deleting a pin hides its photos, reverses active credits and queues the files under Retired pin. Prior rejection reasons stay on record. The gallery shows the latest 12 approved photos. A new reference does not overwrite the facility hero image or modify game geometry automatically.

## Runtime

The migration `20261212042708_campus_photos.sql` creates a private bucket, a service-only moderation table and an eight-submissions-per-account rolling 24-hour limit. Apply through the ordinary reviewed SmartMap migration process before enabling the feature in production. No new public storage permissions are needed. Keep server credentials server-side. Existing Google sign-in, Turnstile, trusted proxy headers, rate-limit secret and Supabase service client are required.

The server validates consent, pin, user, origin, challenge, dimensions and image contents. It accepts at most 3 MiB after client compression and stores a metadata-free WebP up to 768 KiB. Low-contrast frames and identical normalized photo hashes are rejected. Re-encoding and cropping can evade an exact hash. Human inspection determines whether the image depicts the right place. IP limits are shared by devices behind a common gateway.

No signed links are given to the browser. The image endpoint checks status on each request. Rejected rows retain the moderation category and hash. Review storage errors for leftovers after failed deletion or an interrupted insert. Compare private bucket keys against the corresponding row UUID plus `.webp`, allow in-flight writes to settle and confirm absence or rejection before cleanup. A rejected record cannot be read through the photo endpoint. Removal cannot recall copies already saved by viewers. Review retention and take-down procedures before a public launch.

## Local checks

```sh
node --experimental-test-module-mocks --import tsx --test app/api/campus-photos/route.test.ts
node scripts/check-campus-review.mjs
PGLITE_ROOT=/path/to/isolated-fixture node scripts/check-campus-photos.mjs
```

The second check runs the admin panel in Playwright with simulated requests, including a failed deletion and a retry after reload. Use PLAYWRIGHT_CHROMIUM to select an existing browser binary. The third check uses an isolated package containing @electric-sql/pglite 0.3.15. It creates synthetic roles, facilities and storage tables in memory. None of the checks use real accounts or uploads.
