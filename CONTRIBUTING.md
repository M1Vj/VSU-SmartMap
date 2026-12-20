# Contributing

Thanks for helping improve Campus SmartMap. The project welcomes corrections,
accessibility improvements, tests, documentation, and carefully sourced campus
data.

## Development

**Before running `npm run dev:bootstrap`:** Use a disposable Docker environment
with no existing SmartMap stack. A separate checkout is not enough: the project
uses a fixed local Supabase project ID and ports. Bootstrap resets the local
database and can erase existing local data before it checks `.env.local`. If
`.env.local` points to a hosted project, the script refuses to overwrite it,
but that refusal does not prevent the earlier local reset.

1. Fork and clone the repository.
2. Run `npm ci`.
3. Run `npm run dev:bootstrap` to set up the local Supabase database and
   synthetic fixture accounts.
4. Run `npm run dev` and make a focused change on a branch from `main`.

Never include `.env.local`, raw source documents, personal exports, credentials,
or generated tool state in a pull request.

## Before a pull request

Run the database checks below only in the disposable Docker environment
described above. `npm run db:reset` discards existing local database state.

Run:

```bash
npm run typecheck
npm run lint
npm test
npm run eval:chat
npm run build
npm audit --omit=dev --audit-level=high
npm run db:reset
node tools/dev/bootstrap-local.mjs --skip-env-file
npm run qa:rls
npm run qa:rls:schedules
node tools/qa/rls-authenticated-student-hardening.mjs
```

`npm test` (`tools/run-tests.mjs`) discovers and runs tests across `app/`,
`components/`, `hooks/`, `lib/`, and `tools/` (including
`tools/map-attribution.test.mjs`). `npm run eval:chat` runs the 2-stage
offline evaluation (12 golden fixtures + 8 production pipeline checks) without
calling Gemini.

Use Conventional Commits and explain user-visible behavior, data provenance,
security impact, and verification evidence in the pull request. New campus data
or media must follow `docs/DATA_AND_ASSETS.md`. Report vulnerabilities through
`SECURITY.md`, not a public issue.

Pull requests must come from a focused branch (`feature/<slug>`, `fix/<slug>`,
`docs/<slug>`, or `chore/<slug>`), stay current with `main`, pass every
required Quality, Security (`--audit-level=high`, sensitive-file policy,
`zizmor`), and CodeQL check, and resolve all review threads. Repository owners
may close changes that bypass data provenance, privacy, dependency review, or
least-privilege requirements.

## Dependency notes

`leaflet` is pinned to the exact released version (no caret range) because
`lib/map/leaflet-continuous-zoom.ts` intentionally drives Leaflet's internal
zoom pipeline (`_limitZoom`, `_limitCenter`, `_moveStart`, `_move`, `_moveEnd`)
and fails fast at startup if that internal surface changes. When upgrading
Leaflet:

1. Update the pin and lockfile together.
2. Run `npm test`; the continuous-zoom suite exercises the internal API contract.
3. Manually verify wheel zooming, keyboard zoom, and pinch behavior on the
   campus map before merging.

The map Playwright smoke suite (`npm run test:map-e2e`) requires a deployed
app exposed through `MAP_E2E_BASE_URL` and intentionally fails closed when the
variable is missing. It is not part of CI; run it manually for changes that
affect map interaction, controls, or popups.
