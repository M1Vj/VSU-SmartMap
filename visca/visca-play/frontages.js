// VSU street-facing components. Dimensions in metres, +Z toward the viewer.
// Public photo sources and visually estimated details are listed in LANDMARKS.md.
export function conventionEntry({ box, beam, face, sheet }) {
  const green = 0x285d45, edge = 0x204737, cream = 0xe9e4cf, gold = 0xb88b3d, shadow = 0x6e7466, inset = 0xc8c7af;
  const W = 6.05, E = 4.94, R = 6.6, F = 10.7;
  for (const s of [-1, 1]) {
    const x = s * 5.74, q = s * W;
    for (const z of [2, 5.8, 9.7]) {
      box(shadow, x, 0.1, z, 0.68, 0.2, 0.68);
      box(cream, x, 2.355, z, 0.5, 4.31, 0.5);
      box(gold, x, 4.57, z, 0.68, 0.12, 0.68);
    }
    box(cream, x, 4.73, 5.26, 0.46, 0.2, 10.5);
    sheet(green, [0, R, 0], [q, E, 0], [q, E, F], [0, R, F]);
    face(shadow, [0, R - 0.13, F], [q, E - 0.13, F], [q, E - 0.13, 0], [0, R - 0.13, 0]);
    face(edge, [q, E, F], [q, E, 0], [q, 4.72, 0], [q, 4.72, F]);
    face(edge, [0, R, F], [q, E, F], [q, E - 0.15, F], [0, R - 0.15, F]);
    for (let i = 1; i <= 8; i++) {
      const a = q * i / 9, b = a + s * 0.025;
      const h = (u) => R - (R - E) * Math.abs(u) / W + 0.012;
      face(edge, [a, h(a), 0.08], [b, h(b), 0.08], [b, h(b), F - 0.08], [a, h(a), F - 0.08]);
    }
  }
  for (const z of [0.35, 2, 3.9, 5.8, 7.75, 9.7]) {
    beam(shadow, [-5.69, 4.55, z], [5.69, 4.55, z], 0.16);
    for (const s of [-1, 1]) {
      beam(cream, [s * 5.7, 4.56, z], [0, 6.39, z], 0.1);
      beam(shadow, [s * 2.85, 4.55, z], [0, 6.39, z], 0.08);
    }
  }
  const g = 10.53;
  box(cream, 0, 4.77, g, 11.98, 0.25, 0.25);
  face(cream, [-5.88, 4.91, g], [5.88, 4.91, g], [0, 6.49, g]);
  face(inset, [-4.82, 5.02, g + 0.02], [4.82, 5.02, g + 0.02], [0, 6.32, g + 0.02]);
  const P = (r, a, z) => [r * Math.cos(a), 5.58 + r * Math.sin(a), z];
  for (let i = 0; i < 32; i++) {
    const a = i * Math.PI / 16, b = (i + 1) * Math.PI / 16;
    face(shadow, P(0.44, a, 10.56), P(0.44, b, 10.56), P(0.44, b, 10.62), P(0.44, a, 10.62));
    face(gold, P(0.44, a, 10.62), P(0.44, b, 10.62), P(0.36, b, 10.62), P(0.36, a, 10.62));
    face(green, [0, 5.58, 10.62], P(0.36, a, 10.62), P(0.36, b, 10.62));
  }
  beam(cream, [0, 5.38, 10.64], [0, 5.78, 10.64], 0.035);
  for (const s of [-1, 1]) {
    face(gold, [0, 5.52, 10.65], [s * 0.16, 5.56, 10.65], [s * 0.21, 5.68, 10.65], [s * 0.09, 5.65, 10.65]);
  }
}
export function adminGallery({ box, beam, face }, w, h) {
  const stone = 0xe5d4ab, cap = 0xf3e7c9, shade = 0xb49c70;
  const trim = 0x6b6155, glass = 0x3c535a;
  const B = (c, x0, x1, y0, y1, z0, z1) => box(c, (x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, x1 - x0, y1 - y0, z1 -
  z0);
  const r = w / 2 - 0.09, L = r - 0.055, n = Math.ceil(2 * L / 0.11);
  const g = w * 0.35, low = 0.88, high = h - 0.66, back = -1.5;
  face(shade, [-r, 0.012, -1.48], [r, 0.012, -1.48], [r, 0.012, -0.14], [-r, 0.012, -0.14]);
  B(stone, -r - 0.028, r + 0.028, 0.018, 0.1, -0.19, -0.026);
  B(shade, -r, r, 0.145, 0.205, -0.129, -0.027);
  B(stone, -r, r, 0.955, 1.025, -0.125, -0.033);
  B(cap, -r - 0.022, r + 0.022, 1.028, 1.073, -0.137, -0.012);
  for (const s of [-1, 1]) {
    const x = s * r;
    B(stone, x - 0.055, x + 0.055, 0.08, 1.02, -0.133, -0.022);
  }
  for (let i = 1; i < n; i++) {
    const x = -L + 2 * L * i / n;
    B(cap, x - 0.0135, x + 0.0135, 0.199, 0.962, -0.1, -0.055);
  }
  for (const s of [-1, 1]) {
    face(shade, [s * (g + 0.065), low - 0.04, back], [s * g, low, -1.451], [s * g, high, -1.451], [s * (g + 0.065),
    high + 0.04, back]);
    const x = s * g;
    B(trim, x - 0.03, x + 0.03, low, high, -1.445, -1.397);
  }
  face(shade, [-g - 0.065, high + 0.04, back], [g + 0.065, high + 0.04, back], [g, high, -1.451], [-g, high, -1.451]);
  B(cap, -g - 0.055, g + 0.055, low - 0.04, low, -1.471, -1.347);
  for (const y of [low + 0.029, high - 0.029]) {
    B(trim, -g + 0.028, g - 0.028, y - 0.027, y + 0.027, -1.443, -1.399);
  }
  const split = low + (high - low) * 0.72;
  for (let i = 0; i < 3; i++) {
    const x0 = -g + 2 * g * i / 3, x1 = -g + 2 * g * (i + 1) / 3;
    B(glass, x0 + 0.023, x1 - 0.023, low + 0.047, split - 0.019, -1.48, -1.45);
    B(0x597078, x0 + 0.023, x1 - 0.023, split + 0.019, high - 0.049, -1.477, -1.449);
    if (i > 0) B(trim, x0 - 0.018, x0 + 0.018, low + 0.044, high - 0.046, -1.444, -1.396);
  }
  B(trim, -g + 0.029, g - 0.029, split - 0.016, split + 0.016, -1.44, -1.394);
  const p = w * 0.21;
  B(shade, -p, p, 0.68, 0.855, -1.378, -1.104);
  B(stone, -p - 0.022, p + 0.022, 0.828, 0.877, -1.392, -1.087);
  B(0x635343, -p + 0.025, p - 0.025, 0.875, 0.889, -1.355, -1.124);
  for (let i = 0; i < 7; i++) {
    const x = p * (i - 3) / 3.7, z = -1.245 + i % 2 * 0.036;
    const y = 0.9, hL = 0.14 + i % 3 * 0.031;
    beam(0x536746, [x, y - 0.018, z], [x + 0.025, y + hL, z], 0.015);
    face(0x708345, [x, y, z], [x - 0.095, y + hL * 0.72, z + 0.05], [x - 0.012, y + hL * 0.58, z + 0.032]);
    face(0x4d6438, [x + 0.025, y + 0.025, z], [x + 0.116, y + hL * 0.81, z + 0.058], [x + 0.046, y + hL * 0.64, z + 0.042]);
  }
}
export function libraryPanel({ box, face, beam }) {
  {
    const cy = 7.65, dark = 0x173e34, edge = 0x40534b;
    // Wrap the sign into a shallow tower that rests on the porch slab.
    box(0x087d62, 0, 7.55, -1.06, 5.35, 5.62, 2.08);
    box(0xf3f1dc, 0, 10.37, -1.02, 5.59, .12, 2.35);
    for(const s of [-1,1]){
      box(0x1d9e75,s*2.696,7.61,-1.07,.067,5.40,2.05);
      for(let k=0;k<12;k++){
        const a=4.95+.42*k;
        beam(0x6bc596,[s*2.75,a,-2.05],[s*2.75,a+.54,-.05],.071);
      }
      box(0xf1eed9,s*2.71,10.38,-1,.22,.17,2.35);
    }
    box(0x00775c, 0, cy, 0.041, 5.3, 5.12, 0.114);
    for (const side of [-1, 1]) {
      box(edge, side * 2.705, cy, 0.09, 0.09, 5.08, 0.1);
      box(edge, 0, cy + side * 2.595, 0.09, 5.5, 0.11, 0.1);
    }
    for (let i = -11; i <= 11; i++) {
      const x = i * 0.225;
      box(i % 2 ? 0x00a879 : 0x009970, x, cy, 0.109, 0.072, 5.04, 0.047);
    }
    const ey = 7.6, N = 40;
    const point = (a, r, z) => [.77*r * Math.cos(a), ey + .77*r * Math.sin(a), z];
    for (let i = 0; i < N; i++) {
      const a = 2 * Math.PI * i / N, b = 2 * Math.PI * (i + 1) / N;
      face(0x005552,[0,ey,.147],point(a,2.57,.147),point(b,2.57,.147));
      face(dark, point(a, 0.91, 0.147), point(b, 0.91, 0.147), point(b, 0.91, 0.168), point(a, 0.91, 0.168));
      for (const [r0, r1, c] of [[0.83, 0.91, edge], [0.75, 0.83, 0xdfd4a8], [0.71, 0.75, 0xc5a660]]) {
        face(c, point(a, r0, 0.168), point(a, r1, 0.168), point(b, r1, 0.168), point(b, r0, 0.168));
      }
      face(dark, [0, ey, 0.168], point(a, 0.71, 0.168), point(b, 0.71, 0.168));
    }
    const glyph = (c, ...p) => face(c, ...p.map(([x, y]) => [x, ey + y, 0.174]));
    const gold = 0xd7bb70, cream = 0xe6dfb9;
    for (const s of [-1, 1]) {
      glyph(cream, [s * 0.025, -0.36], [s * 0.43, -0.24], [s * 0.43, -0.08], [s * 0.025, -0.2]);
      glyph(gold, [s * 0.045, 0.04], [s * 0.29, 0.15], [s * 0.32, 0.34], [s * 0.15, 0.27]);
    }
    glyph(gold, [-0.025, -0.18], [0.025, -0.18], [0.025, 0.38], [-0.025, 0.38]);
    glyph(gold, [0, 0.55], [0.075, 0.47], [0, 0.39], [-0.075, 0.47]);
  }
}
export function maboloLetters({ box, cyl, face }) {
  const white = 0xf7f6ed, side = 0xdadcd4, D = 0.11, H = 1.3, base = 0.12;
  const widths = [1.1, 1.02, 0.98, 1.09, 0.86, 1.1], gap = 0.11;
  let left = -3.35;
  box(0x9a9886, 0, 0.06, 0, 6.9, 0.12, 0.39);
  for (const [g, w] of widths.entries()) {
    const edges = /* @__PURE__ */ new Map(), id = (p) => p.map((v) => Math.round(v * 1e8)).join(",");
    const pt = ([x, y], z) => [left + w * x, base + H * y, z];
    const panel = (...p) => {
      face(white, ...p.map((v) => pt(v, D)));
      face(side, ...p.slice().reverse().map((v) => pt(v, -D)));
      p.forEach((a, i) => {
        const b = p[(i + 1) % p.length], k = [id(a), id(b)].sort().join("|");
        if (edges.has(k)) edges.delete(k);
        else edges.set(k, [a, b]);
      });
    };
    const rect = (x, y, u, v) => panel([x, y], [u, y], [u, v], [x, v]);
    const ring = (outer, inner) => outer.forEach((a, i) => {
      const j = (i + 1) % outer.length;
      panel(a, outer[j], inner[j], inner[i]);
    });
    if (g === 0) {
      for (const [x, u] of [[0, 0.2], [0.8, 1]]) {
        rect(x, 0, u, 0.68);
        rect(x, 0.68, u, 1);
      }
      panel([0.2, 0.68], [0.5, 0.34], [0.5, 0.63], [0.2, 1]);
      panel([0.5, 0.34], [0.8, 0.68], [0.8, 1], [0.5, 0.63]);
    } else if (g === 1) {
      const L = (y) => 0.42 * y, I = (y) => 0.22 + 0.28 * y / 0.76;
      const levels = [0, 0.36, 0.5, 0.76];
      for (let j = 0; j < 3; j++) {
        const y = levels[j], t = levels[j + 1];
        panel([L(y), y], [I(y), y], [I(t), t], [L(t), t]);
        panel([1 - I(y), y], [1 - L(y), y], [1 - L(t), t], [1 - I(t), t]);
        if (j === 1) panel([I(y), y], [1 - I(y), y], [1 - I(t), t], [I(t), t]);
      }
      panel([L(0.76), 0.76], [0.5, 0.76], [0.5, 1], [L(1), 1]);
      panel([0.5, 0.76], [1 - L(0.76), 0.76], [1 - L(1), 1], [0.5, 1]);
    } else if (g === 2) {
      const bowl = (y, ry, l, rx) => {
        const p = [[l, y - ry]];
        for (let j = 0; j <= 12; j++) {
          const a = Math.PI * (j / 12 - 0.5);
          p.push([0.43 + rx * Math.cos(a), y + ry * Math.sin(a)]);
        }
        p.push([l, y + ry]);
        return p;
      };
      for (const [y, r, rx] of [[0.25, 0.25, 0.57], [0.75, 0.25, 0.49]]) {
        ring(bowl(y, r, 0, rx), bowl(y, 0.137, 0.22, rx - 0.18));
      }
    } else if (g === 4) {
      rect(0, 0, 0.22, 0.19);
      rect(0.22, 0, 1, 0.19);
      rect(0, 0.19, 0.22, 1);
    } else {
      const oval = (rx, ry) => Array.from({ length: 24 }, (_, i) => {
        const a = i * Math.PI / 12;
        const y = 0.5 + ry * Math.sin(a);
        return [0.5 + rx * Math.cos(a), rx === 0.5 ? Math.max(0, (y - 0.018) / 0.982) : y];
      });
      ring(oval(0.5, 0.5), oval(0.285, 0.32));
    }
    for (const [a, b] of edges.values()) if (a[1] !== 0 || b[1] !== 0) face(side, pt(a, -D), pt(b, -D), pt(b, D), pt(
    a, D));
    left += w + gap;
  }
  for (let i = 0; i < 19; i++) {
    const x = -3.42 + 0.38 * i, z = -0.43 + 0.06 * Math.sin(i * 2.1), h = 0.13 + 0.06 * (i % 3);
    cyl(i % 3 === 0 ? 0x52713a : 0x355831, x, h / 2, z, 0.095 + 0.016 * (i % 3), h);
  }
}
export function gymFrame({ box, beam }) {
  {
    const chords = 0xb2aea2, web = 0xa29f93, ties = 0x929186;
    const xs = [];
    for (let x = -26; x < -8; x += 3) xs.push(x);
    for (let x = -8; x <= 8; x += 4) xs.push(x);
    for (let x = 11; x <= 26; x += 3) xs.push(x);
    const pitch = (x) => Math.min(1, (26 - Math.abs(x)) / 18);
    const top = (x, z) => [x, 8.7 + 7.3 * pitch(x), z];
    const low = (x, z) => [x, 8.7 + 1.2 * pitch(x), z];
    const a = -0.28, b = 0.28;
    for (let i = 0; i < xs.length; i++) {
      const x = xs[i], inner = i > 0 && i < xs.length - 1;
      beam(ties, top(x, a), top(x, b), 0.095);
      if (inner) beam(ties, low(x, a), low(x, b), 0.09);
      for (const z of [a, b]) {
        if (inner) {
          beam(web, low(x, z), top(x, z), 0.085);
          if (i % 2 === 0) {
            box(ties, x, low(x, z)[1] + 0.1, z + Math.sign(z) * 0.065, 0.24, 0.25, 0.05);
          }
        }
        if (i + 1 === xs.length) continue;
        const next = xs[i + 1];
        beam(chords, top(x, z), top(next, z), 0.16);
        beam(chords, low(x, z), low(next, z), 0.14);
        if (i > 0 && i < xs.length - 2) {
          const rise = (i + (z > 0 ? 1 : 0)) % 2 === 0;
          beam(web, rise ? low(x, z) : top(x, z), rise ? top(next, z) : low(next, z), 0.07);
        }
      }
      if (i + 1 < xs.length) {
        const next = xs[i + 1], s = i % 2 === 0 ? a : b, t = s === a ? b : a;
        beam(ties, top(x, s), top(next, t), 0.055);
        beam(ties, low(x, t), low(next, s), 0.055);
      }
    }
  }
}
export function vetFront(kit) {
  const W = 16.5,
    a = W / 2,
    cream = 0xcac4a9,
    gray = 0x969a90;
  const b = (...args) => kit.box(...args);
  const f = (...args) => kit.face(...args);
  b(gray, 0, 4.39, 2.16, W, 1.08, 0.28);
  b(0x827d6a, 0, 3.88, 1.21, W - 0.02, 0.13, 1.78);
  b(cream, 0, 6.27, 0.72, W, 2.68, 0.12);
  b(0x625a49, 0, 7.69, 1.11, W, 0.21, 1.99);
  const supports = [-7.84, -2.7, 2.7, 7.84];
  for (const x of supports) {
    const L = x - 0.23,
      R = x + 0.23;
    const section = [
      [2.42, 0.33],
      [3.83, 2.27],
      [3.83, 0.33],
    ];
    const p = (x, i) => [x, ...section[i]];
    f(cream, p(L, 0), p(L, 1), p(L, 2));
    f(cream, p(R, 2), p(R, 1), p(R, 0));
    for (let i = 0; i < 3; i++) {
      const j = (i + 1) % 3;
      f(i === 0 ? 0xb4ad94 : cream, p(L, i), p(R, i), p(R, j), p(L, j));
    }
    b(cream, x, 1.22, 0.32, 0.46, 2.44, 0.6);
  }
  for (let i = 0; i < 3; i++) {
    const l = supports[i] + 0.3,
      r = supports[i + 1] - 0.3;
    const w = r - l,
      x = (l + r) / 2;
    b(0x695f50, x, 6.24, 0.81, w, 2.38, 0.09);
    for (let j = 0; j < 5; j++) {
      const X = l + (w * (j + 0.5)) / 5;
      b(
        i === 1 && j === 0 ? 0x92705c : j % 2 ? 0x434e4c : 0x4d5753,
        X,
        6.23,
        0.868,
        w / 5 - 0.055,
        2.21,
        0.022,
      );
    }
  }
  for(let k=0;k<3;k++){
    const h=.15*(k+1),depth=2.08-.36*k;
    b(0xbdb7a3,0,h-.08,depth-.18,3.64,.16,.36);
    b(0xf3ebce,0,h,depth-.018,3.65,.035,.05);
  }
  b(0xafa997,0,.22,.5,3.64,.44,1);
  for(const s of [-1,1]){
    b(0xb1aaa0,s*4.88,.24,1.31,3.38,.48,.65);
    for(let k=0;k<13;k++)b(k%2?0x507440:0x70984b,s*(3.34+k*.26),.59,1.31,.27,.3+(k%3)*.09,.5);
  }
  // Ground-floor windows stay behind the projecting cantilever.
  for (const s of [-1, 1])
    for (let j = 0; j < 4; j++) {
      const x = s * (3.55 + j * 1.1);
      b(0xe9dfc4, x, 1.86, 0.085, 1.1, 1.91, 0.1);
      b(0x365151, x, 1.86, 0.15, 1.0, 1.8, 0.04);
      b(0xb7afa3, x, 2.36, 0.18, 1.07, 0.05, 0.04);
    }
}
// The floor plan separates entry and exit. Split each glazed bay around
// the spine, with transoms and continuous white bars into both sidelights.
export function libraryEntry({ box, beam }) {
  const white=0xf9f8ef,green=0x008467;
  box(green,0,2.11,0,.90,4.22,.21);
  box(white,0,4.08,-.04,11,.28,.2);
  for(const s of [-1,1]){
    const pane=(x,y,z,w,h,d,c)=>box(c,s*x,y,z,w,h,d);
    pane(5.41,1.97,-.07,.18,3.94,.22,white);
    pane(2.89,3.32,-.16,4.84,1.16,.08,0x618489);
    for(const y of [2.67,3.91])pane(2.9,y,-.025,4.9,.1,.13,white);
    pane(3.91,.14,-.04,2.92,.28,.21,white);
    pane(3.91,1.47,-.16,2.92,2.37,.08,0x486a72);
    pane(.55,1.34,-.1,.2,2.65,.19,white);
    for(const x of [.68,1.55,2.45,3.41,4.37,5.31])pane(x,1.97,-.04,.085,3.94,.1,white);
    for(const x of [1.1,2.0]){
      pane(x,1.34,-.19,.84,2.56,.06,x<1.5?0x304f59:0x3e6570);
      pane(x,.09,-.10,.85,.14,.11,0xc1d4cb);
      const handle=s*(x<1.5?1.40:1.70);
      beam(0xf7df96,[handle,.94,.05],[handle,1.49,.05],.023);
      for(const y of [.97,1.46])beam(0xcab075,[handle,y,-.16],[handle,y,.05],.021);
    }
  }
}
export function entryGarden({ cyl, face }) {
  const C = 2 * Math.PI, N = 40;
  const p = (r, a, y, x = 0, z = 0) => [x + r * Math.cos(a), y, z + r * Math.sin(a)];
  const rim = [[1.48, 0], [1.54, 0.07], [1.54, 0.2], [1.49, 0.27], [1.32, 0.27], [1.27, 0.225], [1.27, 0.1]];
  const stone = [0x92785c, 0xa1896d, 0xb49b7c, 0xc2a887, 0xa88e70, 0x79694e];
  for (let i = 0; i < N; i++) {
    const a = i * C / N, b = (i + 1) * C / N;
    for (let j = 0; j < rim.length - 1; j++) {
      const [r, y] = rim[j], [s, h] = rim[j + 1];
      const col = j === 3 && i % 7 === 1 ? 0xc9b392 : stone[j];
      face(col, p(r, a, y), p(r, b, y), p(s, b, h), p(s, a, h));
    }
    face(0x476b60, [0, 0.182, 0], p(1.27, a, 0.182), p(1.27, b, 0.182));
  }
  for (const [r, start, steps, col] of [[0.42, 0.35, 9, 0x6e9281], [0.76, 3, 12, 0x618678]]) {
    for (let i = 0; i < steps; i++) {
      const a = start + i * 0.115, b = a + 0.115, d = 0.01 * Math.sin(Math.PI * (i + 0.5) / steps);
      face(col, p(r, a, 0.184), p(r + d, a, 0.184), p(r + d, b, 0.184), p(r, b, 0.184));
    }
  }
  for (const [a, s] of [[0.05, 1], [2.7, 0.84], [4.6, 1.04]]) {
    const [x, , z] = p(1.87, a, 0), clay = 0x956045;
    cyl(0x724d39, x, 0.09, z, 0.143, 0.18);
    cyl(clay, x, 0.181, z, 0.166, 0.052);
    cyl(0x4d4630, x, 0.211, z, 0.135, 0.027);
    cyl(0x756049, x, 0.33, z, 0.027, 0.23);
    const tiers = [[0.15, 0.39], [0.207, 0.47], [0.22, 0.56], [0.185, 0.66], [0.09, 0.72]];
    const pt = (r, t, h) => p(r * s, t, 0.22 + (h - 0.22) * s, x, z);
    for (let i = 0; i < 12; i++) {
      const u = i * C / 12, v = (i + 1) * C / 12;
      const c = [0x3a572f, 0x48683a, 0x587542][i * 7 % 3];
      face(0x354c2b, [x, 0.22 + 0.15 * s, z], pt(tiers[0][0], v, tiers[0][1]), pt(tiers[0][0], u, tiers[0][1]));
      for (let j = 0; j < tiers.length - 1; j++) {
        const [r, y] = tiers[j], [t, h] = tiers[j + 1];
        face(j % 3 === 2 ? 0x466333 : c, pt(r, u, y), pt(r, v, y), pt(t, v, h), pt(t, u, h));
      }
      face(0x5f7c43, pt(0.09, u, 0.72), pt(0.09, v, 0.72), pt(0, u, 0.755));
    }
  }
}
export function aricFront({ box }) {
  {
    const yellow = 0xf9c928, cap = 0xf5cc2a, taupe = 0x9f9387;
    const shade = 0x655e58, grey = 0xa9abad, dark = 0x343c40, glass = 0x45616d;
    const B = (c, l, r, b, t, k, f) => box(c, (l + r) / 2, (b + t) / 2, (k + f) / 2, r - l, t - b, f - k);
    const wall = (c, l, r, b, t, f = 0.21) => B(c, l, r, b, t, -0.12, f);
    wall(taupe, -24.6, 24.6, 0, 10.2, 0.09);
    wall(cap, -31, 31, 10.2, 11.5, 0.43);
    wall(shade, -24.6, 24.6, 10.07, 10.2, 0.45);
    const L = -31, R = -24.6, a = -30.22, d = -25.38;
    wall(yellow, L, R, 0, 3.67);
    wall(yellow, L, a, 3.67, 10.2);
    wall(yellow, d, R, 3.67, 10.2);
    const levels = [[4.14, 5.82], [7.47, 9.23]];
    let sill = 3.67;
    for (const [b, t] of levels) {
      wall(yellow, a, d, sill, b);
      B(shade, a, d, b, t, -0.105, 8e-3);
      const p = (d - a) / 3;
      for (let i = 0; i < 3; i++) {
        const x = a + i * p;
        B(i===1?0x617f85:0x385663, x + 0.069, x + p - 0.069, b + 0.085, t - 0.085, 0.011, 0.062);
      }
      for (let i = 0; i <= 3; i++) {
        const x = a + i * p;
        B(0xe4dcca, x - 0.074, x + 0.074, b + 0.01, t - 0.01, 0.048, 0.158);
      }
      B(grey, a, d, b, b + 0.065, 0.042, 0.175);
      B(grey, a, d, t - 0.065, t, 0.042, 0.175);
      sill = t;
    }
    wall(yellow, a, d, sill, 10.2);
    wall(yellow, 24.6, 31, 0, 10.2, 0.2);
    for (const [b, t] of levels) {
      B(dark, -24.6, 24.6, b, t, 0.094, 0.112);
      B(glass, -24.46, 24.46, b + 0.07, t - 0.07, 0.116, 0.148);
      for (const y of [b, t - 0.046]) B(grey, -24.6, 24.6, y, y + 0.046, 0.151, 0.206);
      for (let i = 1; i < 40; i++) {
        const x = -24.46 + 48.92 * i / 40;
        B(dark, x - 0.022, x + 0.022, b + 0.053, t - 0.053, 0.149, 0.192);
      }
      B(taupe, -24.6, 24.6, b - 0.23, b - 0.019, 0.1, 0.38);
    }
    for (const x of [-19.6, -9.8, 0, 9.8, 19.6]) {
      for (const [b, t] of [[3.69, 3.88], [5.86, 7.21], [9.27, 10.05]]) B(grey, x - 0.2, x + 0.2, b, t, 0.11, 0.51);
    }
    for (const s of [-1, 1]) {
      for (let i = 0; i < 7; i++) {
        const x = s * (4.35 + i * 2.85);
        B(dark, x - 1.23, x + 1.23, 0.83, 2.83, 0.093, 0.118);
        B(glass, x - 1.16, x + 1.16, 0.92, 2.75, 0.12, 0.143);
        B(grey, x - 0.028, x + 0.028, 0.87, 2.79, 0.147, 0.197);
      }
      B(grey, s * 1.39 - 0.073, s * 1.39 + 0.073, 0, 2.91, 0.1, 0.3);
      B(dark, s * 0.674 - 0.652, s * 0.674 + 0.652, 0.025, 2.67, 0.1, 0.159);
      B(glass, s * 0.674 - 0.575, s * 0.674 + 0.575, 0.105, 2.58, 0.163, 0.18);
      B(grey, s * 0.22 - 0.028, s * 0.22 + 0.028, 1, 1.38, 0.183, 0.239);
    }
    B(grey, -1.463, 1.463, 2.724, 2.91, 0.11, 0.32);
  }
}
export function gymLining({ cyl, beam, face }) {
  {
    const steel = 0x97988e, frame = 0x676d68;
    const tint = [0xbabbb2, 0xc5c4b7, 0xb3b7b2, 0xbebdb6, 0xc9c8be];
    const color = (s, i, j) => tint[(17 * s + 7 * i + 3 * j + i * j) % tint.length];
    const point = (s, t, u, drop = 0) => {
      const x = 26.9 - 26.76 * t, z = 37 - 25 * t;
      const y = 9.08 + 11.5 * t - drop, k = 2 * u - 1;
      return [[x, y, k * z], [k * x, y, z], [-x, y, k * z], [k * x, y, -z]][s];
    };
    for (let s = 0; s < 4; s++) {
      const n = s % 2 ? 12 : 16;
      for (let i = 0; i < 6; i++) {
        const t = i / 6, q = (i + 1) / 6;
        for (let j = 0; j < n; j++) {
          const u = j / n, v = (j + 1) / n;
          face(color(s, i, j), point(s, t, u), point(s, t, v), point(s, q, v), point(s, q, u));
        }
        if (i) beam(steel, point(s, t, 0, 0.12), point(s, t, 1, 0.12), 0.095);
      }
    }
    const flat = (i, j, y = 20.58) => [-.14 + .28 * i / 8, y, -12 + 24 * j / 12];
    for (let j = 0; j < 12; j++) {
      for (let i = 0; i < 8; i++) {
        face(color(4, i, j), flat(i, j), flat(i + 1, j), flat(i + 1, j + 1), flat(i, j + 1));
      }
      if (j && j % 2 === 0) beam(steel, flat(0, j, 20.63), flat(8, j, 20.63), 0.095);
    }
    for (const z of [-15.2, -7.6, 0, 7.6, 15.2]) {
      for (const x of [-7, 0, 7]) {
        beam(frame, [x, 9.68, z], [x, 9.28, z], 0.036);
        cyl(frame, x, 9.25, z, 0.083, 0.11);
        cyl(steel, x, 9.16, z, 0.25, 0.12);
        cyl(0xffedc5, x, 9.093, z, 0.211, 0.022);
      }
    }
  }
}
export function relief({ face }) {
  {
    const stone = 0xe7e7df, edge = 0xb9bcb7, shade = 0xc9cec8, hi = 0xf9faf6;
    const p = ([x, y], d) => [x, y, Math.sqrt(1.96 - x * x) - 1.4 + d];
    const clip = (a, k, s) => a.flatMap((u, i) => {
      const v = a[(i + 1) % a.length], m = (u[0] - k) * s, n = (v[0] - k) * s;
      return [...m >= 0 ? [u] : [], ...m * n < 0 ? [[k, u[1] + (v[1] - u[1]) * m / (m - n)]] : []];
    });
    const tile = (c, d, a, b = 6e-3) => {
      for (let i = -20; i < 20; i++) {
        const q = clip(clip(a, i / 20, 1), (i + 1) / 20, -1);
        for (let j = 1; j + 1 < q.length; j++) {
          const [u, v, w] = [q[0], q[j], q[j + 1]];
          if (Math.abs((v[0] - u[0]) * (w[1] - u[1]) - (w[0] - u[0]) * (v[1] - u[1])) > 1e-7) face(c, p(u, d), p(v,
          d), p(w, d));
        }
      }
      if (d === b) return;
      a.forEach((u, i) => {
        const v = a[(i + 1) % a.length], t = [0, 1];
        for (let k = -20; k <= 20; k++) {
          const f = (k / 20 - u[0]) / (v[0] - u[0]);
          if (f > 1e-6 && f < 1 - 1e-6) t.push(f);
        }
        t.sort((j, k) => j - k);
        const at = (f) => [u[0] + (v[0] - u[0]) * f, u[1] + (v[1] - u[1]) * f];
        for (let j = 1; j < t.length; j++) {
          const l = at(t[j - 1]), r = at(t[j]);
          face(edge, p(l, b), p(r, b), p(r, d), p(l, d));
        }
      });
    };
    const rect = (c, d, l, b, r, t) => tile(c, d, [[l, b], [r, b], [r, t], [l, t]]);
    rect(shade, 6e-3, -0.86, 0.19, 0.86, 2.81);
    for (const s of [-1, 1]) rect(stone, 0.052, s * 0.9 - 0.045, 0.15, s * 0.9 + 0.045, 2.85);
    rect(hi, 0.052, -0.855, 2.76, 0.855, 2.85);
    rect(edge, 0.052, -0.855, 0.15, 0.855, 0.24);
    rect(stone, 0.049, -0.65, 0.791, -0.1, 1.399);
    rect(stone, 0.049, 0.13, 0.791, 0.37, 1.399);
    rect(hi, 0.059, -0.72, 0.72, 0.43, 0.79);
    tile(hi, 0.079, [[-0.77, 1.4], [0.47, 1.4], [0.25, 1.85], [-0.43, 1.89]]);
    for (let i = 0; i < 8; i++) {
      const x = -0.64 + i * 0.132, y = 1.68 + 0.08 * Math.sin(i * 0.43);
      tile(edge, 0.083, [[x, 1.42], [x + 0.023, 1.42], [x + 0.095, y]]);
    }
    tile(stone, 0.057, [[0.51, 0.66], [0.6, 0.66], [0.65, 2.3], [0.58, 2.33]]);
    const leaf = (c, d, x, y, X, Y, k) => {
      const a = X - x, b = Y - y;
      tile(c, d, [[x, y], [x + a * 0.42 - b * k, y + b * 0.42 + a * k], [X, Y], [x + a * 0.61 + b * k * 0.46, y + b *
      0.61 - a * k * 0.46]]);
    };
    [[0.18, 2.41], [0.37, 2.62], [0.66, 2.66], [0.82, 2.56], [0.83, 2.3], [0.77, 2.06]].forEach(([x, y], i) => leaf(
    hi, 0.066 + i * 1e-3, 0.61, 2.31, x, y, 0.17));
    for (let i = 0; i < 7; i++) {
      const x = -0.72 + i * 0.2, X = x + (i % 2 ? 0.14 : -0.12), Y = 0.6 + i % 3 * 0.11;
      leaf(stone, 0.061, x, 0.29, X, Y, 0.15);
      leaf(hi, 0.068, x, 0.31, X, Y - 0.025, 0.046);
    }
  }
}
export function cellularScreen({ face }) {
  const L = -1.02, R = 1.02, B = 0.25, T = 6.02, D = -0.04;
  const rim = [[L, B], [R, B], [R, T], [L, T]], sites = [];
  const rnd = (n) => {
    const a = Math.sin(n * 91.739 + 13.3) * 43758.5453;
    return a - Math.floor(a);
  };
  const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  const v = (p, z) => [p[0], p[1], z];
  const palette = [0x28665d, 0x347568, 0x2c6d63, 0x3b796c, 0x255e57];
  for (let j = 0; j < 14; j++) for (let i = 0; i < 5; i++) {
    const k = 5 * j + i;
    sites.push([L + (R - L) * (i + 0.22 + 0.56 * rnd(2 * k)) / 5, B + (T - B) * (j + 0.22 + 0.56 * rnd(2 * k + 1)) /
    14]);
  }
  const plate = (c, ...pts) => {
    face(c, ...pts.map((p) => v(p, 0)));
    face(c, ...pts.slice().reverse().map((p) => v(p, D)));
  };
  const side = (c, a, b) => face(c, v(a, 0), v(b, 0), v(b, D), v(a, D));
  const boundary = (a, b) => [L, R].some((x) => a[0] === x && b[0] === x) || [B, T].some((y) => a[1] === y && b[1] ===
  y);
  for (let k = 0; k < sites.length; k++) {
    const s = sites[k];
    let p = rim;
    for (let n = 0; n < sites.length; n++) if (n !== k) {
      const q = sites[n], dx = q[0] - s[0], dy = q[1] - s[1];
      const cut = (a) => dx * (a[0] - (s[0] + q[0]) / 2) + dy * (a[1] - (s[1] + q[1]) / 2);
      const out = [];
      for (let i = 0; i < p.length; i++) {
        const a = p[i], b = p[(i + 1) % p.length], u = cut(a), w = cut(b);
        if (u <= 0) out.push(a);
        if (u <= 0 !== w <= 0) out.push(mix(a, b, u / (u - w)));
      }
      p = out;
    }
    p = p.map((a) => a.map((x) => Math.round(x * 1e7) / 1e7));
    const hole = p.map((a) => mix(a, s, 0.22 + 0.09 * rnd(k + 200)));
    const pairs = hole.map((a, i) => [mix(a, hole[(i + hole.length - 1) % hole.length], 0.17), mix(a, hole[(i + 1) %
    hole.length], 0.17)]);
    const c = palette[Math.floor(rnd(k + 500) * palette.length)];
    for (let i = 0; i < p.length; i++) {
      const j = (i + 1) % p.length, a = p[i], b = p[j], [u, w] = pairs[i], next = pairs[j][0];
      plate(c, a, b, next, w);
      plate(c, a, w, u);
      side(0x214c45, w, next);
      side(0x214c45, u, w);
      if (boundary(a, b)) side(0x29584e, a, b);
    }
  }
}
