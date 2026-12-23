// Balay Alumni, b-360085706. Drawn from observations of the VSU photo at
// https://www.vsu.edu.ph/gs/327-accommodation-events (Balay_Alumni.jpg).
// https://hrtm135vsu.blogspot.com/2010/08/where-to-stay-in-vsu.html (August 2010)
// shows the same name board with paler walls. The VSU photo is undated, so this
// is a historical appearance and the present colours are unconfirmed.
// Neither photo is shipped. VSU describes an old and a new Balay Alumni facing
// each other, so matching the photos to this outline rather than the extension
// or its neighbours is inferred. Dimensions, bay spacing, the front edge, board
// directions and the sides out of view are estimates.
const gold = 0xe2a93f, groove = 0xb98127, ochre = 0xe6d3a2, brown = 0x432d21, slat = 0x74533b;
const white = 0xf6f4ea, dark = 0x1d2524, green = 0x3b7a55, stone = 0xb8b2a3;
const walnut = [0x4b3123, 0x573a29, 0x432a1e], hedge = 0x3c6732, clipped = 0x5b8742;
const deck = 3.7, eave = 8;

// Angular strokes on a unit square.
const letters = {
  A: [[[.04,0],[.5,1],[.96,0]], [[.24,.34],[.76,.34]]],
  B: [[[.12,0],[.12,1]], [[.12,.93],[.78,.76],[.24,.52],[.86,.27],[.12,.07]]],
  I: [[[.5,0],[.5,1]]],
  L: [[[.14,1],[.14,.09],[.88,.09]]],
  M: [[[.06,0],[.14,1],[.5,.32],[.86,1],[.94,0]]],
  N: [[[.1,0],[.1,1],[.9,0],[.9,1]]],
  U: [[[.1,1],[.2,.09],[.8,.09],[.9,1]]],
  Y: [[[.04,1],[.5,.48],[.96,1]], [[.5,.52],[.5,0]]]
};

function lettering({ block, at }, word, x, y, d, step, size) {
  [...word].forEach((name, k) => {
    const left = x+(k-(word.length-1)/2)*step-size/2, low = y+(k%2 ? .012 : -.01);
    for (const line of letters[name]) for (let i = 1; i < line.length; i++) {
      const [p, q] = [line[i-1], line[i]].map(([u,v]) => [left+u*size, low+v*.37]);
      const run = Math.hypot(q[0]-p[0], q[1]-p[1]), a = (q[0]-p[0])/run*.036, b = (q[1]-p[1])/run*.036;
      const cut = [[p[0]-a*.6+b,p[1]-b*.6-a], [q[0]+a*.6+b,q[1]+b*.6-a],
        [q[0]+a*.6-b,q[1]+b*.6+a], [p[0]-a*.6-b,p[1]-b*.6+a]];
      block.face(white, ...cut.map(([u,v]) => at(u,v,d+.03)));
      cut.forEach(([u,v], j) => {
        const [s,t] = cut[(j+1)%4];
        block.face(0xd5d2c5, at(u,v,d), at(s,t,d), at(s,t,d+.03), at(u,v,d+.03));
      });
    }
  });
}

function nameBoard(side, grade) {
  const { rect, shape } = side, x = 3.4, d = 2.95, y = grade(x,d);
  for (const s of [-1.22,1.22]) rect(white, x+s-.032, x+s+.032, y-.2, y+2.28, d-.08, d-.145);
  const edges = [[.02,-.015],[-.018,.02],[.012,-.01],[-.02,.016],[.01,-.02]];
  // The narrow final I needs a small shift to centre the lower word.
  [['ALUMNI',.98,.5,.39,.08],['BALAY',1.6,.57,.43,0]].forEach(([word,h,step,size,shift], row) => {
    for (let i = 0; i < 4; i++) {
      const l = x-1.66+i*.83, r = l+.83, [a,b] = edges[i], [p,q] = edges[i+1];
      shape(walnut[(i+row)%3], [[l,y+h+a],[r,y+h+p],[r,y+h+.54+q],[l,y+h+.54+b]], d, d-.08);
    }
    for (const g of [.05,.27,.49]) rect(0x34211a, x-1.6, x+1.6, y+h+g, y+h+g+.012, d+.008);
    lettering(side, word, x+shift, y+h+.085, d+.004, step, size);
  });
}

function clippedHedge({ rect }, grade, l, r, near, far, height) {
  const n = Math.max(1, Math.round((r-l)/1.5));
  for (let i = 0; i < n; i++) {
    const a = l+(r-l)*i/n, b = l+(r-l)*(i+1)/n-.035, y = grade((a+b)/2,far), h = y+height+(i%2)*.045;
    rect(hedge, a, b, y-.15, h-.09, far, near);
    rect(clipped, a+.025, b-.025, h-.09, h, far-.025, near+.025);
  }
}

function boards({ rect }, l, r, lo, hi, upright) {
  const n = Math.round((upright ? r-l : hi-lo)/.27);
  for (let i = 1; i < n; i++) {
    if (upright) rect(groove, l+(r-l)*i/n-.012, l+(r-l)*i/n+.012, lo, hi, .015);
    else rect(groove, l, r, lo+(hi-lo)*i/n-.012, lo+(hi-lo)*i/n+.012, .015);
  }
}

function jalousies({ block, at, rect }, x, half, sashes) {
  const l = x-half, r = x+half, lo = 4.9, bar = 6.45, hi = 7.2;
  rect(brown, l-.11, r+.11, lo-.12, hi+.11, .08, 0);
  rect(dark, l, r, lo, hi, .095);
  const blades = (from, to, n) => {
    for (let i = 0; i < n; i++) {
      const y = from+(to-from)*i/n+.025, h = (to-from)/n*.55;
      block.face(slat, at(l,y,.165), at(r,y,.165), at(r,y+h,.105), at(l,y+h,.105));
    }
  };
  blades(lo, bar, 8);
  blades(bar+.08, hi, 5);
  rect(brown, l, r, bar, bar+.08, .185);
  for (let i = 1; i < sashes; i++) {
    const p = l+(r-l)*i/sashes;
    rect(brown, p-.045, p+.045, lo, hi, .19);
  }
}

function grille({ rect }, x, half) {
  const l = x-half, r = x+half, lo = 1, hi = 2.45;
  rect(white, l-.08, r+.08, lo-.08, hi+.08, .035);
  rect(dark, l, r, lo, hi, .05);
  for (let i = 0; i <= 6; i++) rect(white, l+(r-l)*i/6-.016, l+(r-l)*i/6+.016, lo, hi, .1);
  for (let i = 0; i <= 3; i++) rect(white, l, r, lo+(hi-lo)*i/3-.018, lo+(hi-lo)*i/3+.018, .11);
}

function canopy({ block, at, rect, width }) {
  const n = 2*Math.round(width/.42), step = width/n, high = 3.62, low = 3.36, reach = 1.05;
  for (let i = 0; i < n; i++) {
    const l = i*step, r = l+step, a = i%2*.045, b = .045-a;
    block.face(i%2 ? green : 0x34704d, at(l,low+a,reach), at(r,low+b,reach), at(r,high+b,0), at(l,high+a,0));
  }
  block.face(white, at(0,high-.06,0), at(width,high-.06,0), at(width,low-.06,reach), at(0,low-.06,reach));
  rect(brown, -.03, width+.03, low-.19, low+.05, reach+.05, reach-.01);
  block.face(brown, at(0,high-.06,0), at(0,low-.06,reach), at(0,low,reach), at(0,high,0));
  block.face(brown, at(width,low-.06,reach), at(width,high-.06,0), at(width,high,0), at(width,low,reach));
}

function recessedEntry({ block, at, rect }, l, r, hi) {
  const back = -1.25;
  rect(0x6d5a45, l, r, 0, hi, back);
  block.face(ochre, at(l,0,back), at(l,hi,back), at(l,hi,0), at(l,0,0));
  block.face(ochre, at(r,0,0), at(r,hi,0), at(r,hi,back), at(r,0,back));
  block.face(stone, at(l,0,0), at(r,0,0), at(r,0,back), at(l,0,back));
  block.face(white, at(l,hi,back), at(r,hi,back), at(r,hi,0), at(l,hi,0));
  for (const x of [l+.82,r-.82]) {
    rect(brown, x-.55, x+.55, 0, 2.28, back+.03);
    rect(0x2b211b, x-.46, x+.46, .04, 2.2, back+.05);
    for (const [a,b] of [[.2,1],[1.18,2.05]]) rect(0x4d382b, x-.33, x+.33, a, b, back+.065);
  }
}

export function alumniWall(side, { front, bottom, grade }) {
  const { width, rect } = side, door = [5.35,8.55,2.75];
  rect(stone, 0, width, bottom, 0);
  if (front) {
    rect(ochre, 0, door[0], 0, deck);
    rect(ochre, door[1], width, 0, deck);
    rect(ochre, door[0], door[1], door[2], deck);
  } else rect(ochre, 0, width, 0, deck);
  rect(gold, 0, width, deck, eave);
  if (!front) {
    rect(brown, 0, width, deck-.16, deck+.08, .07, 0);
    boards(side, 0, width, deck+.08, eave, false);
    const bays = Math.floor(width/3.4), pitch = width/Math.max(1,bays);
    for (let i = 0; i < bays; i++) {
      grille(side, (i+.5)*pitch, .72);
      jalousies(side, (i+.5)*pitch, 1.12, 2);
    }
    return;
  }

  recessedEntry(side, ...door);
  for (const x of [1.45,3.85,10.05,12.45]) grille(side, x, .76);
  const groups = [2.45,width/2,width-2.45], half = 1.62;
  boards(side, 0, width, deck, 4.78, false);
  boards(side, 0, width, 7.31, eave, true);
  [0,...groups].forEach((x, i) => {
    boards(side, i ? x+half+.11 : 0, (groups[i] ?? width+half+.11)-half-.11, 4.78, 7.31, true);
  });
  for (const x of groups) jalousies(side, x, half, 3);
  const ac = width-2.2;
  rect(white, ac-.4, ac+.4, 4.14, 4.64, .44, 0);
  rect(0x8b918e, ac-.33, ac+.2, 4.2, 4.58, .45);
  for (let i = 1; i < 5; i++) rect(white, ac-.33, ac+.2, 4.2+i*.076-.012, 4.2+i*.076+.012, .46);
  canopy(side);
  // Dark rafter tails leave the roof helper's white soffit showing between them.
  const n = Math.round(width/.6);
  for (let i = 0; i <= n; i++) {
    const p = .05+(width-.1)*i/n;
    rect(brown, p-.045, p+.045, 7.83, 8.01, .53, 0);
  }
  rect(brown, -.54, width+.54, 7.98, 8.28, .61, .54);
  clippedHedge(side, grade, .5, 4.95, .55, 1.15, .52);
  clippedHedge(side, grade, 8.95, width-.4, .55, 1.15, .52);
  clippedHedge(side, grade, 1.75, 5.05, 3.12, 3.62, .4);
  nameBoard(side, grade);
}
