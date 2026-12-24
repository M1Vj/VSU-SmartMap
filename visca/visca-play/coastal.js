export function seaFront(kit, width, stairSide = -1) {
  if (!Number.isFinite(width) || width < 4) return;
  const W = width / 2,
    D = 2.18,
    H = 0.72,
    X = Math.sign(stairSide || -1) * width * 0.29,
    G = 0.6;
  const white = 0xeee9db,
    gray = 0xa29b8c,
    red = 0xa24b35,
    wood = 0x836b57,
    blue = 0x527e95;
  const box = (...p) => kit.box(...p),
    beam = (...p) => kit.beam(...p);
  box(wood, 0, H - 0.09, D / 2, width, 0.18, D);
  box(white, 0, H - 0.12, D - 0.025, width, 0.24, 0.09);
  const stairs = stairSide !== 0;
  const posts = new Set(stairs ? [-W + 0.06, W - 0.06, X - G, X + G] : [-W + 0.06, W - 0.06]);
  for (const [a, b] of stairs
    ? [
        [-W + 0.06, X - G],
        [X + G, W - 0.06],
      ]
    : [[-W + 0.06, W - 0.06]]) {
    const n = Math.ceil((b - a) / 2.25);
    for (let i = 1; i < n; i++) posts.add(a + ((b - a) * i) / n);
    for (const y of [H + 0.29, H + 0.57, H + 0.89]) beam(white, [a, y, D], [b, y, D], 0.072);
  }
  for (const x of posts) {
    box(gray, x, 0.275, D - 0.17, 0.19, 0.55, 0.21);
    const tall = !stairs || Math.abs(x - X) > G + 0.001;
    const y = tall ? 2.94 : H + 0.94;
    box(white, x, (H + y) / 2, D, 0.11, y - H, 0.11);
  }
  for (const x of [-W + 0.06, W - 0.06]) {
    box(gray, x, 0.275, 0.19, 0.19, 0.55, 0.21);
    box(white, x, H + 0.47, 0.08, 0.105, 0.94, 0.105);
    for (const y of [H + 0.29, H + 0.57, H + 0.89]) beam(white, [x, y, 0.08], [x, y, D], 0.072);
  }
  const n = 5,
    run = 0.27,
    rise = H / n;
  if (stairs)
    for (let i = 1; i <= n; i++) {
      box(
        i === n ? 0xa64e36 : red,
        X,
        (i * rise) / 2,
        D + (n - i + 0.5) * run,
        2 * G - 0.14,
        i * rise,
        run,
      );
    }
  if (stairs)
    for (const x of [X - G, X + G]) {
      const z = D + n * run - 0.1;
      box(white, x, 0.49, z, 0.105, 0.98, 0.105);
      for (const dy of [0.57, 0.89]) beam(white, [x, H + dy, D], [x, rise + dy, z], 0.075);
    }
  const eave = D + 0.32,
    riseRoof = 0.58;
  // The two ends photographed from the lawn have blue cross gables
  // with a pale rake and a dark, finely screened triangular vent.
  const ridge=5.60,rake=W-.1;
  const peak=[0,ridge,.32];
  kit.face(0x6d5945,[-rake,3.48,.32],peak,[rake,3.48,.32]);
  for(const s of [-1,1]){
    const edge=[s*rake,3.48,.32];
    kit.sheet(blue,edge,peak,[0,ridge,-19.9],[s*rake,3.48,-19.9]);
    kit.face(0xa19e81,[0,3.48,-19.9],[0,ridge,-19.9],[s*rake,3.48,-19.9]);
    beam(white,peak,edge,.145);
    for(let i=1;i<18;i++){
      const x=s*rake*i/18;
      beam(0xb0a07b,[x,3.53,.34],[x,ridge-(ridge-3.48)*i/18,.34],.018);
    }
  }
  for(let i=0;i<Math.floor(width/.25);i++){
    const x=-W+.13+.25*i;
    if(stairs&&Math.abs(x-X)<G+.2)continue;
    const z=D-.2+.115*Math.sin(i*7.2),h=.12+.065*Math.cos(i*3.8);
    const o=[x,h,z],a=[x-.14,0,z+.14],c=[x+.15,0,z-.12];
    kit.face(i%3?0xdad0b6:0xb2b1a4,a,[x+.13,0,z+.15],o);
    kit.face(0xe0dbcb,o,[x+.13,0,z+.15],c);
    kit.face(0xadab98,a,o,c);
  }
  const y = (z) => 2.95 + riseRoof * (1 - z / eave);
  kit.sheet(blue, [-W, y(0), 0], [W, y(0), 0], [W, y(eave), eave], [-W, y(eave), eave]);
  beam(white, [-W, y(eave) - 0.05, eave], [W, y(eave) - 0.05, eave], 0.1);
  const seams = Math.max(1, Math.floor(width / 0.39));
  for (let i = 1; i < seams; i++) {
    const x = -W + (width * i) / seams;
    beam(0x668da1, [x, y(0.017) + 0.012, 0.017], [x, y(eave - 0.015) + 0.012, eave - 0.015], 0.019);
  }
}

export function marketStallRow(kit, width, depth) {
  if (
    !Number.isFinite(width) ||
    !Number.isFinite(depth) ||
    width < 7 ||
    width > 40 ||
    depth < 5 ||
    depth > 12
  )
    return;
  const W = width / 2,
    D = depth / 2,
    n = Math.round(width / 3.45);
  const span = (width - 0.28) / n,
    L = -W + 0.14,
    F = D - 0.72,
    R = -D + 0.16;
  const wall = 0xd5c9ab,
    post = 0x9b9a88,
    steel = 0x7e817a,
    dark = 0x62645b;
  const b = (...a) => kit.box(...a),
    f = (...a) => kit.face(...a);
  const e = 2.78,
    h = 3.54;
  for (const s of [-1, 1]) {
    f(steel, [-W, h, 0], [W, h, 0], [W, e, s * D], [-W, e, s * D]);
    f(wall, [s * (W - 0.04), e, -D], [s * (W - 0.04), h, 0], [s * (W - 0.04), e, D]);
    b(dark, 0, e - 0.08, s * (D - 0.045), width, 0.16, 0.09);
    b(wall, s * (W - 0.09), 1.31, (R + F) / 2, 0.18, 2.62, F - R);
  }
  /* Plain rear; the service access is intentionally not asserted. */ b(
    wall,
    0,
    1.31,
    R,
    width - 0.36,
    2.62,
    0.16,
  );
  b(post, 0, 2.51, F, width - 0.2, 0.24, 0.18);
  b(dark, 0, 0.05, 0, width, 0.1, depth);
  for (let i = 0; i <= n; i++) {
    const x = L + i * span;
    b(post, x, 1.31, F, 0.18, 2.62, 0.19);
    if (i === n) break;
    const c = x + span / 2,
      gap = i === Math.floor(n / 2) ? 1.05 : 0.76;
    const cw = span - 0.22 - gap,
      cx = c - gap / 2;
    b(i % 3 === 1 ? 0xb29c76 : wall, cx, 0.49, F - 0.46, cw, 0.88, 0.53);
    b(0xc8c1a5, cx, 0.965, F - 0.46, cw + 0.04, 0.07, 0.61);
    // Shadow inside each open bay keeps the back wall from appearing
    // flush with the serving counter in the ambient pass.
    b(0x514c41,c,1.27,R+.11,span-.18,2.42,.038);
    b(0x807359,c,1.65,R+.24,span-.3,.06,.29);
    b(0x5f6257,x,1.25,(F+R)/2,.11,2.46,F-R-.16);
    b(dark, c, 2.27, F + 0.08, span - 0.25, 0.14, 0.06);
  }
  const ribs = Math.ceil(width / 0.85);
  for (let i = 1; i < ribs; i++) {
    const x = -W + (width * i) / ribs;
    for (const s of [-1, 1])
      kit.beam(0x96988c, [x, h + 0.008, 0], [x, e + 0.012, s * (D - 0.04)], 0.023);
  }
  return n;
}
