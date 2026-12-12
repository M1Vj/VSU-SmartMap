# Visca Play in SmartMap

Use the gamepad on the map or open a facility and explore its surroundings. Exit to return at the same zoom. The marker keeps the last game heading. Directions take priority over Play. Use SmartMap for navigation. Simulated stairs, roads and entrances can differ from the real site.

**Games → Visca Expedition** combines seven chapters, six games and a choice of two routes per chapter. Drumline has a four-part set and a short practice track. Library League has four rounds with different sway patterns. Game progress is local to this browser. [Photo contributions](../docs/campus-photos.md) earn separate, server-verified points after review.

Play loads on demand. The default room uses same-origin browser tabs. Players can see messages from within 25 game metres. Everyone in the room can access the traffic. Keep personal information out of chat.

## Rebuild and check

Use Node 22.15+ or a current Node 24 release and SmartMap's locked dependencies. From the repository root run

```sh
node visca/visca-play/bundle-smartmap.mjs .
node --test visca/visca-play/*.test.mjs
node visca/visca-play/site-audit.mjs output/visca
node visca/visca-play/check-embedded.mjs . output/visca
node scripts/check-visca-map.mjs
node scripts/check-campus-review.mjs
```

The last three commands need Playwright Chromium. Set `PLAYWRIGHT_CHROMIUM` to an existing executable if needed. Browser checks use synthetic fixtures. They never submit live photos, request GPS or sign into an account.

The only runtime entry is `public/visca-play/game.js`. Keep source and bundle changes together. The HTML fragment lives inside SmartMap's custom element. Three.js r172 and its MIT license are under `campus-3d-command/vendor/three`. See [geographic inputs](visca-play/LANDMARKS.md) for attribution and limitations.
