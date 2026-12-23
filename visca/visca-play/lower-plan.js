/*! Lower court frame and rail plan read from "Visayas State University Map" by Help.NGO,
 * 2025-11-28, OpenAerialMap item 692ee3b5d8bbcb4858341c4e, CC BY 4.0
 * (https://creativecommons.org/licenses/by/4.0/). Changes: redrawn as plain coordinates.
 */
// Rendering and walking share this plan, so it must stay free of three.js.

// Metres on the court grid: u runs along the short side of the Sports Center,
// v away from the avenue.
export const lowerPoint = (u, v) => [-199.2 + .85714 * u + .515084 * v, 145.5 - .515084 * u + .85714 * v];

// Rail heights, spacing and entry positions are estimates.
export const LOWER_RAIL = Object.freeze({
  height: 1.15, bay: 2.9,
  // Straight runs [u, v] to [u, v]. The spaces between them are entry gaps.
  runs: Object.freeze([
    [[-34.2, 14], [-14.9, 14]],
    [[-14.9, 14], [-14.9, 21]], [[-14.9, 23.4], [-14.9, 61]], [[-14.9, 63.4], [-14.9, 87]],
    [[-14.9, 87], [-34.2, 87]],
    [[-34.2, 87], [-34.2, 53.2]], [[-34.2, 50.8], [-34.2, 14]],
  ]),
});
