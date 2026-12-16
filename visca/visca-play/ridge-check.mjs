// Expected bearings and elevations calculated against native Copernicus GLO-30.
export const viscaViews = {
  oval: {
    eye: [604, 13.327, 134],
    yaw: 64.5,
    pitch: 10,
    hfov: 24,
    points: [
      [62.875, 13.339],
      [65.25, 12.362],
      [66.125, 12.655],
    ],
  },
  gate: {
    eye: [50, 11.07, 20],
    yaw: 68.2,
    pitch: 9,
    hfov: 24,
    points: [
      [66.75, 12.203],
      [68.875, 11.314],
      [69.625, 11.577],
    ],
  },
  beach: {
    eye: [-551, 7.739, -53],
    yaw: 71.125,
    pitch: 8,
    hfov: 24,
    points: [
      [69.875, 11.101],
      [71.625, 10.319],
      [72.375, 10.551],
    ],
  },
};
export function checkViscaCrests(view, readElevation) {
  const ref = view.points;
  const hit = ref.map(([a], i) => {
    let best = null;
    for (let j = -3; j <= 3; j++) {
      const at = a + j * 0.125,
        y = readElevation(at);
      if (!Number.isFinite(y)) return null;
      if (!best || (i === 1 ? y < best[1] : y > best[1])) best = [at, y];
    }
    return best;
  });
  if (hit.some((p) => !p)) return { pass: false, reason: 'missing skyline samples' };
  const [a, b, c] = hit.map((p) => p[1]);
  const drops = [a - b, c - b];
  const expected = [ref[0][1] - ref[1][1], ref[2][1] - ref[1][1]];
  const pass =
    a > c &&
    drops[0] >= 0.55 &&
    drops[1] >= 0.15 &&
    drops.every((v, i) => Math.abs(v - expected[i]) <= 0.16) &&
    hit.every((p, i) => Math.abs(p[1] - ref[i][1]) <= 0.25);
  return { pass, hit, drops };
}
