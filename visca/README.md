# Visca 3D Map in SmartMap

Tilt the campus map to open the 3D view (`<visca-map>`) via two-finger drag up, Shift+drag or Shift+wheel, or `Shift+Up` on the tilt slider. Flatten back to 2D or press Escape to exit. Controls include orbit/zoom, compass reset, optional location follow, landmark labels, and street **Walk** mode (joystick or WASD/Arrows). Directions take priority over 3D mode. Use SmartMap for navigation; modeled buildings, stairs, roads, and entrances are approximate and can differ from the real site.

`<visca-map>` loads on demand from `public/visca-play/game.js` (also reused as its Web Worker renderer) and makes no network requests, direct geolocation calls, or chat/storage connections. Visca Play game mode (`<visca-game>`, expeditions, minigames, and Play launch buttons) is archived and disconnected from the SmartMap runtime; see [ARCHIVE.md](visca-play/ARCHIVE.md).

For [campus photos](../docs/campus-photos.md), open a facility and choose **Upload photo** under **Campus photos**. Guests can submit photos without an account through SmartMap's **Suggest edit** flow for admin review in **Suggestions**. No points or rewards are issued. Legacy gallery photos remain moderated separately under **Admin → Suggestions → Campus photos**.

## Rebuild and check

Use Node 22.15+ or a current Node 24 release and SmartMap's locked dependencies. From the repository root run:

```sh
node visca/visca-play/bundle-smartmap.mjs .
node visca/visca-play/bundle-smartmap.mjs --check .
node --test visca/visca-play/*.test.mjs
node visca/visca-play/site-audit.mjs output/visca
node scripts/check-campus-3d.mjs
node scripts/check-campus-review.mjs
```

`npm test` runs the app tests, `visca/visca-play/*.test.mjs`, and `bundle-smartmap.mjs --check .`. The last two commands above need Playwright Chromium (set `PLAYWRIGHT_CHROMIUM` to an existing executable if needed). Browser checks use synthetic fixtures and never submit live photos, request real GPS, or sign into an account. Legacy `<visca-game>` scripts (`visca/visca-play/check-embedded.mjs`, `scripts/check-visca-map.mjs`) only apply if Play mode is restored.

The only runtime entry is `public/visca-play/game.js` (kept at that path for compatibility), and `bundle-smartmap.mjs` keeps the `VISCA_BUNDLE_SHA256` digest in `public/sw.js` in sync. Keep source, bundle, and service-worker digest changes together. `<visca-map>` renders its UI and bundled styles inside its shadow DOM. Three.js r172 and its MIT license are under `campus-3d-command/vendor/three`. See [geographic inputs](visca-play/LANDMARKS.md) for attribution and limitations.
