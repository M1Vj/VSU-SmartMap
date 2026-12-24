# Third-party notices

Campus SmartMap is MIT-licensed, but its npm dependencies and external data
services retain their own licenses and terms. `package-lock.json` records the
exact dependency graph used for a release; distributed packages include their
upstream license files.

Notable production dependency licenses identified by the release audit include
MIT, Apache-2.0, ISC, BSD, MPL-2.0 (`@vercel/analytics`), LGPL-3.0-or-later
(`@img/sharp-libvips-*` binary packages), CC-BY-4.0 (`caniuse-lite` data), and
dual-licensed packages such as `jszip` (MIT or GPL-3.0-or-later). Campus
SmartMap uses the permissive option where a dependency offers a choice.

## Aerial roof, planting and court references

The files `aerial-roofs.js`, `landmark-roofs.js`, `roof-lodging.js`, `roof-institutes.js`,
`roof-services.js`, `roof-annexes.js` and `lower-median.js` under
`visca/visca-play/` adapt
["Visayas State University Map"](https://api.openaerialmap.org/meta?bbox=124.78,10.73,124.81,10.76&limit=100)
by Help.NGO, captured 28 November 2025, OpenAerialMap item
`692ee3b5d8bbcb4858341c4e`, licensed under
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).

An AI assistant reviewed the roof crops. The models use 37 median apparent
roof colors and 24 manually specified roof plans, with five sites in both
sets. The plans approximate visible roof planes and weathered panels within
mapped outlines. Roof pitches and hidden edges are estimates. The
colors come from one uncalibrated exposure and do not identify paint or
material. The Lower Campus planting follows the visible island lengths,
breaks and color changes. Plant heights and sign placement are estimates.
The same survey informed the redrawn Lower Sports Center slabs and line
markings in `lower-courts.js` and the equipment layout in `lower-plan.js` and
`lower-equipment.js`.
Equipment heights and small details are estimates.
The repository does not include the imagery. Help.NGO has not endorsed
this use.

## Services, marks and media

Basemap tiles, routing services, university names and marks, and user-submitted
media are not relicensed by this repository. See `docs/DATA_AND_ASSETS.md` and
the provider attribution shown in the application.
