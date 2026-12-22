# Visca Play Archive

Visca Play game mode (`<visca-game>`, game UI/activities, and Play launch hooks) is dormant and disconnected from SmartMap runtime.

## Current state

- **Preserved runtime:** `visca/visca-play/bundle-smartmap.mjs` still targets `public/visca-play/game.js` for path compatibility and syncs `VISCA_BUNDLE_SHA256` in `public/sw.js`, but only bundles `map-view.js`, `map-render-client.js`, `map-render-worker.js`, `map-mode.js`, `map-mode.css`, and `map-labels.css` to register `<visca-map>` (including street **Walk** mode) with no game imports or game UI.
- **Dormant source intact:** Game modules under `visca/visca-play/` (`game.js`, `game.css`, `game-shell.html`, `pip.svg`, expedition/minigame modules, and tests), React Play wrappers (`components/map/visca-play-control.tsx`, `components/map/play-button.tsx`, `components/map/play-from-pin.ts`, `components/map/player-pin.ts`), and legacy `<visca-game>` QA scripts (`visca/visca-play/check-embedded.mjs`, `scripts/check-visca-map.mjs`) remain on disk.
- **Home page unwired:** `app/(student)/page.tsx` no longer mounts `ViscaPlayControl`, so `registerPinLaunch` is never called and the header and settings Play entries stay hidden.

## Restoration steps

1. In `visca/visca-play/bundle-smartmap.mjs`, re-import `mountGame` from `./game.js`, inline `game.css` and `game-shell.html` (with `pip.svg`), and define the `visca-game` custom element alongside `defineViscaMap(...)`.
2. In `app/(student)/page.tsx`, dynamically import and render `ViscaPlayControl` (passing `facilities` and `onPlayingChange`) and include `playModeActive` in `Campus3dControl`'s `disabled` prop. Mounting `ViscaPlayControl` re-registers `registerPinLaunch`, restoring the header (`components/app-header.tsx`) and settings (`components/layout/settings-dropdown.tsx`) Play entries (re-add a facility-sheet hook in `components/facility/` if pin-level Play launch is also needed).
3. Rebuild the public bundle and service-worker digest with `node visca/visca-play/bundle-smartmap.mjs .`, update archive assertions in `app/(student)/page.test.ts` and `tools/visca-ci.test.mjs`, and re-verify `<visca-game>` with `visca/visca-play/check-embedded.mjs` and `scripts/check-visca-map.mjs`.
