import * as THREE from 'three';
import { modelKit, frontage } from './model-kit.js';

// Department of Computer Science and Technology (DCST / CSAT, b-191786985).
// Two-storey ochre-peach and light-butter plaster academic block with an
// asymmetric blank tall ochre projecting stair tower left of the open internal
// corner, two intersecting layers of deep shaded open galleries, bold flat-roof
// parapet, square columns, dark fine horizontal railings, black gridded windows,
// AC compressors, notice panels, stepped ramp flanked by two spreading shrubs,
// twin-post DCST sign, and right walkway bordered by low clipped dark hedges.

const TARGET_ID = 'b-191786985';

// Vertical datums in metres above the ground-floor open gallery deck (base).
const SOFFIT1 = 3.22;
const FLOOR2 = 3.54;
const SOFFIT2 = 6.74;
const ROOF_DECK = 7.06;
const PARAPET_TOP = 8.18;
const COPING_TOP = 8.28;
const TOWER_TOP = 10.18;
const TOWER_COPING = 10.30;
const GALLERY_DEPTH = 2.35;

// Vertex-color palette tuned for visca-play daylight (Hemisphere + warm Sun).
// Only GLASS / GLASS_DOOR satisfy Block.face's b > 1.4*r && g > 1.25*r check.
const OCHRE = 0xda9b67;
const OCHRE_DEEP = 0xc4824d;
const OCHRE_SEAM = 0x7a4b2a;
const BUTTER = 0xf3e1b2;
const BUTTER_WARM = 0xe6cf9a;
const BUTTER_HIGH = 0xfaf0cd;
const GALLERY_WALL = 0xcab68a;
const SOFFIT = 0x897c66;
const DECK = 0x9f988c;
const DECK_JOINT = 0x7c766c;
const PLINTH = 0x999488;
const PLINTH_DARK = 0x7b766c;
const ROOF_MEMB = 0x8c887f;
const IRON = 0x1c2224;
const IRON_MID = 0x30383b;
const GLASS = 0x234252;
const GLASS_DOOR = 0x1b3340;
const AC_SHELL = 0xdcd9ce;
const AC_SHADE = 0xbeb9ad;
const BOARD_GREEN = 0x244e2e;
const BOARD_CORK = 0xb38552;
const SIGN_GOLD = 0xe3b457;
const HEDGE_DARK = 0x1c3f24;
const HEDGE_MID = 0x27512c;
const HEDGE_TOP = 0x346334;
const SHRUB_DARK = 0x2a542c;
const SHRUB_MID = 0x457435;
const SHRUB_TIP = 0x6d933c;
const SHRUB_GOLD = 0x8fa844;
const STEM = 0x5c4632;
const SOIL = 0x5c4c3a;
const WALK_SLAB = 0xc8c1b1;
const WALK_CURB = 0x9a9385;

// Single-stroke geometric glyphs on a 3x5 grid for the DCST post sign.
const GLYPHS = {
  D: ['01', '15', '5b', 'bd', 'dc', 'c0'],
  C: ['20', '0c', 'ce'],
  S: ['20', '06', '68', '8e', 'ec'],
  T: ['02', '1d'],
};

function drawSignText(kit, text, cx, cy, z, unit, color) {
  const pos = (hex, idx) => {
    const p = parseInt(hex, 16);
    const col = p % 3;
    const row = Math.floor(p / 3);
    const offset = (idx - (text.length - 1) / 2) * 3.45;
    return [cx + (offset + col - 1) * unit, cy + (2 - row) * unit, z];
  };
  for (let i = 0; i < text.length; i++) {
    const strokes = GLYPHS[text[i]];
    if (!strokes) continue;
    for (const seg of strokes) {
      kit.beam(color, pos(seg[0], i), pos(seg[1], i), unit * 0.44);
    }
  }
}

// Emit an exact vertical quad on a surveyed CCW edge a -> b so every original
// footprint vertex appears verbatim in block.positions.
function edgeFace(block, a, b, low, high, color) {
  block.face(color, [a.x, low, a.y], [a.x, high, a.y], [b.x, high, b.y], [b.x, low, b.y]);
}

// Create a rotated local sub-kit around (ox, oy, oz) in a parent frame.
function subKit(block, parentAt, ox, oy, oz, rotY = 0) {
  const c = Math.cos(rotY);
  const s = Math.sin(rotY);
  return modelKit(block, (x, y, z) => parentAt(ox + x * c + z * s, oy + y, oz - x * s + z * c));
}

// Build a plaster wall face articulated with real 3D incised vertical and
// horizontal reveal seams (proud plaster tiles over a recessed dark-ochre back).
function drawIncisedWall(kit, x0, x1, y0, y1, zFront, plasterColor, hSeams, vSeams, seamDepth = 0.036) {
  const seamW = 0.056;
  const xs = [x0, ...vSeams.filter((v) => v > x0 + 0.08 && v < x1 - 0.08).sort((a, b) => a - b), x1];
  const ys = [y0, ...hSeams.filter((v) => v > y0 + 0.08 && v < y1 - 0.08).sort((a, b) => a - b), y1];

  // Recessed seam backing seated cleanly behind the plaster tiles.
  const backZ = zFront - seamDepth;
  kit.box(OCHRE_SEAM, (x0 + x1) / 2, (y0 + y1) / 2, backZ - 0.025, x1 - x0, y1 - y0, 0.05);

  // Proud plaster panels separated by crisp recessed grooves.
  for (let j = 0; j < ys.length - 1; j++) {
    const lo = j === 0 ? ys[j] : ys[j] + seamW / 2;
    const hi = j === ys.length - 2 ? ys[j + 1] : ys[j + 1] - seamW / 2;
    if (hi - lo < 0.04) continue;
    for (let i = 0; i < xs.length - 1; i++) {
      const l = i === 0 ? xs[i] : xs[i] + seamW / 2;
      const r = i === xs.length - 2 ? xs[i + 1] : xs[i + 1] - seamW / 2;
      if (r - l < 0.04) continue;
      kit.box(plasterColor, (l + r) / 2, (lo + hi) / 2, zFront - seamDepth / 2, r - l, hi - lo, seamDepth);
    }
  }
}

// Bold rectangular parapet with fascia beam, recessed shadow reveal, solid wall
// return, and overhanging top coping cap. Local z=0 is the surveyed outer face.
function drawParapet(kit, w, parapetDepth = 0.34) {
  const half = parapetDepth / 2;
  // Upper beam fascia below the flat roof deck.
  kit.box(BUTTER, 0, (SOFFIT2 + ROOF_DECK) / 2, -half + 0.015, w + 0.02, ROOF_DECK - SOFFIT2, parapetDepth + 0.03);
  // Recessed shadow reveal separating fascia from the bold ochre parapet.
  kit.box(OCHRE_SEAM, 0, ROOF_DECK + 0.03, -half - 0.01, w, 0.06, parapetDepth - 0.02);
  // Bold rectangular ochre parapet wall standing proud of the reveal groove.
  const wallLo = ROOF_DECK + 0.06;
  kit.box(OCHRE, 0, (wallLo + PARAPET_TOP) / 2, -half + 0.015, w + 0.02, PARAPET_TOP - wallLo, parapetDepth + 0.03);
  // Overhanging top coping cap.
  kit.box(BUTTER_HIGH, 0, (PARAPET_TOP + COPING_TOP) / 2, -half + 0.02, w + 0.08, COPING_TOP - PARAPET_TOP, parapetDepth + 0.12);
}

// Black gridded window: dark charcoal perimeter frame, sky-gradient glazing,
// fine black vertical mullions and horizontal muntins, and a crisp sill ledge.
function drawGriddedWindow(kit, cx, cy, z, w, h, cols = 4, rows = 3) {
  const frameT = 0.062;
  // Outer dark aluminum/steel perimeter frame.
  kit.box(IRON, cx, cy + h / 2 - frameT / 2, z + 0.032, w, frameT, 0.072);
  kit.box(IRON, cx, cy - h / 2 + frameT / 2, z + 0.032, w, frameT, 0.072);
  kit.box(IRON, cx - w / 2 + frameT / 2, cy, z + 0.032, frameT, h, 0.072);
  kit.box(IRON, cx + w / 2 - frameT / 2, cy, z + 0.032, frameT, h, 0.072);

  // Recessed glass plane (offset cleanly behind the grid bars to prevent z-fighting).
  const innerW = w - frameT * 2;
  const innerH = h - frameT * 2;
  kit.face(
    GLASS,
    [cx - innerW / 2, cy - innerH / 2, z + 0.022],
    [cx + innerW / 2, cy - innerH / 2, z + 0.022],
    [cx + innerW / 2, cy + innerH / 2, z + 0.022],
    [cx - innerW / 2, cy + innerH / 2, z + 0.022]
  );

  // Black gridded vertical mullions.
  for (let i = 1; i < cols; i++) {
    const mx = cx - innerW / 2 + (innerW * i) / cols;
    kit.box(IRON, mx, cy, z + 0.044, 0.036, innerH, 0.044);
  }
  // Black gridded horizontal muntins / transoms.
  for (let j = 1; j < rows; j++) {
    const my = cy - innerH / 2 + (innerH * j) / rows;
    kit.box(IRON, cx, my, z + 0.044, innerW, 0.034, 0.044);
  }
  // Concrete sill ledge & subtle top drip header.
  kit.box(BUTTER_HIGH, cx, cy - h / 2 - 0.038, z + 0.065, w + 0.14, 0.076, 0.15);
  kit.box(BUTTER_WARM, cx, cy + h / 2 + 0.028, z + 0.048, w + 0.08, 0.056, 0.10);
}

// Recessed dark-framed academic door (single or double leaf) with gridded glass
// upper lights, dark kickplate, transom light, and vertical handles.
function drawGalleryDoor(kit, cx, y0, z, w, h, isDouble = false) {
  const frameT = 0.072;
  const transomY = y0 + h - 0.54;
  // Perimeter dark frame.
  kit.box(IRON, cx, y0 + h - frameT / 2, z + 0.04, w, frameT, 0.09);
  kit.box(IRON, cx - w / 2 + frameT / 2, y0 + h / 2, z + 0.04, frameT, h, 0.09);
  kit.box(IRON, cx + w / 2 - frameT / 2, y0 + h / 2, z + 0.04, frameT, h, 0.09);
  kit.box(IRON, cx, transomY, z + 0.044, w - frameT, 0.055, 0.08);

  const innerW = w - frameT * 2;
  const leafH = transomY - y0 - 0.03;
  // Glazed transom panel above door.
  kit.face(
    GLASS,
    [cx - innerW / 2, transomY + 0.03, z + 0.022],
    [cx + innerW / 2, transomY + 0.03, z + 0.022],
    [cx + innerW / 2, y0 + h - frameT, z + 0.022],
    [cx - innerW / 2, y0 + h - frameT, z + 0.022]
  );
  if (isDouble) {
    kit.box(IRON, cx, (transomY + y0 + h - frameT) / 2, z + 0.044, 0.036, h - frameT - (transomY - y0), 0.04);
  }

  // Lower kickplate & upper dark glazed door leaf(s).
  const kickH = 0.72;
  kit.box(IRON_MID, cx, y0 + kickH / 2 + 0.02, z + 0.03, innerW, kickH, 0.045);
  kit.face(
    GLASS_DOOR,
    [cx - innerW / 2, y0 + kickH + 0.02, z + 0.024],
    [cx + innerW / 2, y0 + kickH + 0.02, z + 0.024],
    [cx + innerW / 2, y0 + leafH, z + 0.024],
    [cx - innerW / 2, y0 + leafH, z + 0.024]
  );
  // Horizontal mid-rail on glazed door leaf.
  kit.box(IRON, cx, y0 + kickH + 0.04, z + 0.044, innerW, 0.05, 0.045);
  kit.box(IRON, cx, y0 + kickH + (leafH - kickH) * 0.52, z + 0.044, innerW, 0.034, 0.04);

  if (isDouble) {
    kit.box(IRON, cx, y0 + leafH / 2, z + 0.048, 0.058, leafH, 0.052);
    for (const s of [-1, 1]) {
      kit.box(0xd2cfc4, cx + s * 0.11, y0 + 1.12, z + 0.088, 0.024, 0.36, 0.034);
    }
  } else {
    kit.box(0xd2cfc4, cx + innerW * 0.36, y0 + 1.06, z + 0.085, 0.024, 0.24, 0.032);
  }
}

// Split-type outdoor AC compressor unit on steel wall brackets with fan shroud,
// horizontal louver grille, side service panel, and refrigerant conduit.
function drawAcCompressor(kit, cx, cy, z) {
  const w = 0.86;
  const h = 0.58;
  const d = 0.33;
  // Twin dark steel L-brackets anchoring to the wall.
  for (const s of [-1, 1]) {
    kit.box(IRON_MID, cx + s * 0.30, cy - h / 2 - 0.03, z + d * 0.52, 0.045, 0.045, d + 0.05);
    kit.box(IRON_MID, cx + s * 0.30, cy - h / 2 - 0.20, z + 0.025, 0.045, 0.34, 0.045);
    kit.beam(IRON_MID, [cx + s * 0.30, cy - h / 2 - 0.30, z + 0.04], [cx + s * 0.30, cy - h / 2 - 0.04, z + d * 0.82], 0.034);
  }
  // Main condenser cabinet.
  kit.box(AC_SHELL, cx, cy, z + d / 2 + 0.04, w, h, d);
  kit.box(AC_SHADE, cx, cy + h / 2 + 0.012, z + d / 2 + 0.04, w + 0.02, 0.024, d + 0.02);
  // Dark fan grille aperture on the left two-thirds of the front face.
  const fanX = cx - 0.12;
  const frontZ = z + d + 0.045;
  kit.box(IRON, fanX, cy, frontZ, 0.48, 0.44, 0.022);
  // Horizontal fan louver slats.
  for (let i = -3; i <= 3; i++) {
    kit.box(0x464f52, fanX, cy + i * 0.058, frontZ + 0.016, 0.46, 0.016, 0.014);
  }
  // Right service panel accent & conduit elbow into wall.
  kit.box(AC_SHADE, cx + 0.28, cy, frontZ, 0.22, 0.46, 0.016);
  kit.box(IRON_MID, cx + 0.28, cy + 0.12, frontZ + 0.012, 0.12, 0.04, 0.012);
  kit.box(0x525757, cx + w / 2 + 0.045, cy - 0.08, z + 0.12, 0.055, 0.24, 0.065);
  kit.box(0x525757, cx + w / 2 + 0.045, cy + 0.04, z + 0.06, 0.055, 0.055, 0.12);
}

// Wall-mounted departmental notice panel / bulletin board with dark frame,
// green-felt + cork backing, dark header strip, and pinned paper notices.
function drawNoticePanel(kit, cx, cy, z, w = 1.56, h = 1.08) {
  const frameT = 0.055;
  kit.box(IRON, cx, cy, z + 0.032, w, h, 0.064);
  const innerW = w - frameT * 2;
  const innerH = h - frameT * 2;
  // Split dark green felt (left) and warm cork (right) panels.
  kit.box(BOARD_GREEN, cx - innerW * 0.24, cy - 0.06, z + 0.068, innerW * 0.50, innerH - 0.14, 0.016);
  kit.box(BOARD_CORK, cx + innerW * 0.25, cy - 0.06, z + 0.068, innerW * 0.48, innerH - 0.14, 0.016);
  // Header strip across top of notice panel.
  kit.box(0x1b3a24, cx, cy + innerH / 2 - 0.065, z + 0.072, innerW, 0.12, 0.018);
  kit.box(SIGN_GOLD, cx, cy + innerH / 2 - 0.065, z + 0.084, innerW * 0.52, 0.034, 0.01);

  // Arranged miniature pinned flyers & department notices.
  const notes = [
    [-0.36, 0.16, 0.21, 0.25, 0xf6f3e7],
    [-0.10, 0.17, 0.19, 0.23, 0xf2d978],
    [-0.35, -0.17, 0.22, 0.24, 0xdbe6e8],
    [-0.10, -0.15, 0.18, 0.26, 0xf6f3e7],
    [0.14, 0.15, 0.22, 0.26, 0xf4eee0],
    [0.39, 0.16, 0.19, 0.24, 0xe7a283],
    [0.15, -0.18, 0.20, 0.22, 0xf2d978],
    [0.38, -0.16, 0.21, 0.25, 0xf6f3e7],
  ];
  for (const [fx, fy, nw, nh, col] of notes) {
    kit.box(col, cx + fx * innerW, cy - 0.06 + fy * (innerH - 0.18), z + 0.082, nw, nh, 0.008);
  }
}

// Dark fine horizontal railing spanning between (x0, z0) and (x1, z1) at deck y0.
function drawHorizontalRailing(kit, x0, z0, x1, z1, y0, height = 1.00) {
  const len = Math.hypot(x1 - x0, z1 - z0);
  if (len < 0.25) return;
  // Bold slim top handrail.
  kit.beam(IRON, [x0, y0 + height, z0], [x1, y0 + height, z1], 0.048);
  // Five fine horizontal bars for the signature delicate horizontal railing rhythm.
  for (const frac of [0.16, 0.33, 0.50, 0.67, 0.84]) {
    const ry = y0 + height * frac;
    kit.beam(IRON, [x0, ry, z0], [x1, ry, z1], 0.022);
  }
  // Slender intermediate vertical stanchions.
  const spans = Math.max(1, Math.round(len / 1.35));
  for (let i = 0; i <= spans; i++) {
    const t = i / spans;
    const px = x0 + (x1 - x0) * t;
    const pz = z0 + (z1 - z0) * t;
    kit.box(IRON_MID, px, y0 + height / 2, pz, 0.032, height, 0.032);
  }
}

// Square structural gallery column with plinth base collar and capital trim.
function drawSquareColumn(kit, cx, cz, y0, y1, groundLevel) {
  const w = 0.36;
  kit.box(BUTTER, cx, (y0 + y1) / 2, cz, w, y1 - y0, w);
  if (groundLevel) {
    kit.box(OCHRE_DEEP, cx, y0 + 0.14, cz, w + 0.05, 0.28, w + 0.05);
  }
  kit.box(BUTTER_WARM, cx, y1 - 0.06, cz, w + 0.04, 0.12, w + 0.04);
}

// Asymmetric blank tall ochre projecting stair tower on surveyed edges 8, 9, 10
// plus its roof penthouse bulkhead extending back inside the footprint.
function drawStairTower(block, ring, base, bottom) {
  const hSeams = [1.22, FLOOR2, 5.42, ROOF_DECK, PARAPET_TOP + 0.02, 9.38];

  // Exact plinth skirts + blank incised ochre faces on edges 8, 9, 10.
  const towerEdges = [
    { i: 8, vSeams: [-0.24] }, // East cheek facing courtyard/viewer (2.24m), seam 0.88m from front corner
    { i: 9, vSeams: [0.36] },  // Blank front face (2.73m), asymmetric 63/37 vertical seam
    { i: 10, vSeams: [0.26] }, // West cheek (2.28m), seam 0.88m from front corner
  ];
  for (const { i, vSeams } of towerEdges) {
    const a = ring[i];
    const b = ring[(i + 1) % ring.length];
    const w = a.distanceTo(b);
    edgeFace(block, a, b, bottom, base, PLINTH);
    const kit = frontage(block, a, b, base);
    // Ochre base skirt band right above the concrete plinth.
    kit.box(OCHRE_DEEP, 0, 0.19, 0.012, w + 0.02, 0.38, 0.048);
    drawIncisedWall(kit, -w / 2, w / 2, 0.38, TOWER_TOP, 0.036, i === 9 ? OCHRE : OCHRE_DEEP, hSeams, vSeams, 0.036);
    // Overhanging rectangular crown coping on the projecting faces.
    kit.box(BUTTER_HIGH, 0, (TOWER_TOP + TOWER_COPING) / 2, -0.12, w + 0.12, TOWER_COPING - TOWER_TOP, 0.40);
  }

  // Extend the stair tower bulkhead cleanly backward above the flat roof
  // (from the surveyed front face ring[9]->ring[10] back 5.85m into the block)
  // so it forms a substantial, watertight rectangular stairwell tower from every angle.
  const frontKit = frontage(block, ring[9], ring[10], base);
  const fw = ring[9].distanceTo(ring[10]); // 2.73m
  const projDepth = (ring[8].distanceTo(ring[9]) + ring[10].distanceTo(ring[11])) / 2; // ~2.26m
  const bulkBack = -(projDepth + 3.55); // ~ -5.81m behind front plane

  // Upper bulkhead side walls above the main roof deck behind edges 8 & 10.
  const bulkDepth = -bulkBack - projDepth;
  const bulkCenterZ = -projDepth - bulkDepth / 2;
  for (const s of [-1, 1]) {
    frontKit.box(OCHRE_DEEP, s * (fw / 2 - 0.15), (ROOF_DECK + TOWER_TOP) / 2, bulkCenterZ, 0.30, TOWER_TOP - ROOF_DECK, bulkDepth);
    // Continue upper incised horizontal seam bands along the roof penthouse cheeks.
    for (const sy of [PARAPET_TOP + 0.02, 9.38]) {
      frontKit.box(OCHRE_SEAM, s * (fw / 2 + 0.004), sy, bulkCenterZ, 0.024, 0.044, bulkDepth);
    }
    // Side coping return above the roof penthouse.
    frontKit.box(BUTTER_HIGH, s * (fw / 2 - 0.12), (TOWER_TOP + TOWER_COPING) / 2, bulkCenterZ, 0.38, TOWER_COPING - TOWER_TOP, bulkDepth + 0.08);
  }
  // Rear (north-facing) bulkhead wall above the roof deck, with a discreet high louver vent.
  frontKit.box(OCHRE, 0, (ROOF_DECK + TOWER_TOP) / 2, bulkBack + 0.15, fw, TOWER_TOP - ROOF_DECK, 0.30);
  frontKit.box(IRON, 0, 8.92, bulkBack - 0.012, 1.24, 0.52, 0.04);
  for (let k = -2; k <= 2; k++) {
    frontKit.box(0x525b5e, 0, 8.92 + k * 0.085, bulkBack - 0.028, 1.14, 0.024, 0.02);
  }
  frontKit.box(BUTTER_HIGH, 0, (TOWER_TOP + TOWER_COPING) / 2, bulkBack + 0.12, fw + 0.10, TOWER_COPING - TOWER_TOP, 0.38);

  // Recessed flat roof membrane inside the stair tower parapet crown.
  const totalDepth = -bulkBack;
  frontKit.box(ROOF_MEMB, 0, TOWER_TOP - 0.34, -totalDepth / 2, fw - 0.24, 0.14, totalDepth - 0.24);
  // Inner parapet returns of the tower crown.
  frontKit.box(OCHRE_DEEP, 0, TOWER_TOP - 0.16, -0.15, fw - 0.06, 0.32, 0.26);
}

// Two intersecting layers of deep shaded open galleries along edges 5 and 6,
// physically meeting at the open internal corner ring[6].
function drawIntersectingGalleries(block, ring, base, bottom) {
  const p6 = ring[6];
  const p5 = ring[5];
  const p7 = ring[7];
  const L5 = p6.distanceTo(p5); // 16.60m along right/north wing
  const L6 = p6.distanceTo(p7); // 11.59m along left/west wing
  const ex = p5.clone().sub(p6).normalize(); // +X runs right along edge 5
  const ez = p7.clone().sub(p6).normalize(); // +Z runs forward along edge 6

  // Right-handed gallery coordinate frame: (0,0,0) = pt[6] at floor base.
  const atGal = (x, y, z) => [p6.x + x * ex.x + z * ez.x, base + y, p6.y + x * ex.y + z * ez.y];
  const gal = modelKit(block, atGal);
  const D = GALLERY_DEPTH; // 2.35m deep shaded gallery

  // Exact surveyed plinth skirts along edges 5 and 6 (preserving ring[5], ring[6], ring[7]).
  edgeFace(block, p5, p6, bottom, base, PLINTH);
  edgeFace(block, p6, p7, bottom, base, PLINTH);

  // Ground-floor gallery deck slab (L-shaped, covering both wings + intersection corner).
  gal.box(DECK, (L5 - D) / 2, -0.14, -D / 2, L5 + D, 0.28, D);
  gal.box(DECK, -D / 2, -0.14, L6 / 2, D, 0.28, L6);
  // Subtle expansion joint strips on the ground-floor open gallery deck.
  for (const x of [0, 4.73, 8.63, 12.53]) {
    gal.box(DECK_JOINT, x, 0.004, -D / 2, 0.035, 0.008, D - 0.08);
  }
  for (const z of [0, 3.75, 7.58]) {
    gal.box(DECK_JOINT, -D / 2, 0.004, z, D - 0.08, 0.008, 0.035);
  }

  // Second-floor structural gallery slab & soffit (y = SOFFIT1..FLOOR2) + beam fascia.
  const slabH = FLOOR2 - SOFFIT1;
  const slabMidY = (SOFFIT1 + FLOOR2) / 2;
  gal.box(SOFFIT, (L5 - D) / 2, SOFFIT1 + 0.04, -D / 2, L5 + D, 0.08, D);
  gal.box(SOFFIT, -D / 2, SOFFIT1 + 0.04, L6 / 2, D, 0.08, L6);
  gal.box(DECK, (L5 - D) / 2, FLOOR2 - 0.10, -D / 2, L5 + D, 0.20, D);
  gal.box(DECK, -D / 2, FLOOR2 - 0.10, L6 / 2, D, 0.20, L6);
  // Crisp outer light-butter edge beams with warm ochre lower reveal along both wings.
  gal.box(BUTTER, L5 / 2, slabMidY, -0.09, L5 + 0.02, slabH, 0.20);
  gal.box(OCHRE, L5 / 2, SOFFIT1 + 0.04, 0.015, L5 + 0.02, 0.06, 0.03);
  gal.box(BUTTER, -0.09, slabMidY, L6 / 2, 0.20, slabH, L6 + 0.02);
  gal.box(OCHRE, 0.015, SOFFIT1 + 0.04, L6 / 2, 0.03, 0.06, L6 + 0.02);

  // Upper ceiling soffits (y = SOFFIT2) & recessed roof slab soffit over both galleries.
  gal.box(SOFFIT, (L5 - D) / 2, SOFFIT2 + 0.05, -D / 2, L5 + D, 0.10, D);
  gal.box(SOFFIT, -D / 2, SOFFIT2 + 0.05, L6 / 2, D, 0.10, L6);

  // Subtle recessed corridor light strips along the deep shaded gallery soffits.
  for (const soffY of [SOFFIT1 - 0.015, SOFFIT2 - 0.015]) {
    for (const lx of [2.3, 6.7, 10.6, 14.4]) {
      gal.box(BUTTER_HIGH, lx, soffY, -D * 0.52, 1.15, 0.024, 0.14);
    }
    for (const lz of [1.8, 5.7, 9.4]) {
      gal.box(BUTTER_HIGH, -D * 0.52, soffY, lz, 0.14, 0.024, 1.15);
    }
  }

  // Bold rectangular parapet wrapping edges 5 and 6 seamlessly around the corner.
  for (const i of [5, 6]) {
    const a = ring[i];
    const b = ring[(i + 1) % ring.length];
    drawParapet(frontage(block, a, b, base), a.distanceTo(b), 0.34);
  }
  // Fill the tiny outer miter seam at the top of the internal corner parapet.
  gal.box(OCHRE, -0.17, (ROOF_DECK + PARAPET_TOP) / 2, -0.17, 0.36, PARAPET_TOP - ROOF_DECK, 0.36);
  gal.box(BUTTER_HIGH, -0.17, (PARAPET_TOP + COPING_TOP) / 2, -0.17, 0.44, COPING_TOP - PARAPET_TOP, 0.44);

  // Solid far-end closing walls of both open galleries (joining cleanly to edges 4 and 7).
  gal.box(BUTTER_WARM, L5 - 0.19, SOFFIT2 / 2, -D / 2, 0.38, SOFFIT2, D);
  gal.box(OCHRE, L5 - 0.19, 0.46, -D / 2, 0.40, 0.92, D);
  gal.box(BUTTER_WARM, -D / 2, SOFFIT2 / 2, L6 - 0.19, D, SOFFIT2, 0.38);
  gal.box(OCHRE, -D / 2, 0.46, L6 - 0.19, D, 0.92, 0.40);

  // Square columns along edge 5 (bay 0 widened slightly so mapped walkway at x=3.23
  // arrives cleanly into the open bay without colliding with a column).
  const cols5 = [-0.19, 4.73, 8.63, 12.53];
  const cols6 = [3.75, 7.58];
  for (const cx of cols5) {
    drawSquareColumn(gal, cx, -0.19, 0, SOFFIT1, true);
    drawSquareColumn(gal, cx, -0.19, FLOOR2, SOFFIT2, false);
  }
  for (const cz of cols6) {
    drawSquareColumn(gal, -0.19, cz, 0, SOFFIT1, true);
    drawSquareColumn(gal, -0.19, cz, FLOOR2, SOFFIT2, false);
  }

  // Dark fine horizontal railings:
  // Second floor — full continuous spans along every bay on BOTH wings.
  const spans5 = [
    [-0.01, 4.55],
    [4.91, 8.45],
    [8.81, 12.35],
    [12.71, L5 - 0.38],
  ];
  const spans6 = [
    [-0.01, 3.57],
    [3.93, 7.40],
    [7.76, L6 - 0.38],
  ];
  for (const [l, r] of spans5) drawHorizontalRailing(gal, l, -0.15, r, -0.15, FLOOR2, 1.00);
  for (const [l, r] of spans6) drawHorizontalRailing(gal, -0.15, l, -0.15, r, FLOOR2, 1.00);

  // Ground floor — leave the stepped-ramp arrival opening (x = 1.92..4.55) completely open!
  drawHorizontalRailing(gal, -0.01, -0.15, 1.92, -0.15, 0, 0.96);
  for (const [l, r] of spans5.slice(1)) drawHorizontalRailing(gal, l, -0.15, r, -0.15, 0, 0.96);
  for (const [l, r] of spans6) drawHorizontalRailing(gal, -0.15, l, -0.15, r, 0, 0.96);

  // Recessed shaded gallery back walls (meeting tightly at internal corner (-D, -D)).
  // Edge 5 back wall (facing +Z): x in [-D, L5], z = -D.
  const wall5Len = L5 + D;
  const wall5Mid = (L5 - D) / 2;
  gal.box(OCHRE_DEEP, wall5Mid, 0.48, -D - 0.14, wall5Len, 0.96, 0.28);
  gal.box(GALLERY_WALL, wall5Mid, (0.96 + SOFFIT1) / 2, -D - 0.14, wall5Len, SOFFIT1 - 0.96, 0.28);
  gal.box(OCHRE_DEEP, wall5Mid, FLOOR2 + 0.45, -D - 0.14, wall5Len, 0.90, 0.28);
  gal.box(GALLERY_WALL, wall5Mid, (FLOOR2 + 0.90 + SOFFIT2) / 2, -D - 0.14, wall5Len, SOFFIT2 - (FLOOR2 + 0.90), 0.28);

  // Edge 6 back wall (facing +X): z in [-D, L6], x = -D.
  const wall6Len = L6 + D;
  const wall6Mid = (L6 - D) / 2;
  gal.box(OCHRE_DEEP, -D - 0.14, 0.48, wall6Mid, 0.28, 0.96, wall6Len);
  gal.box(GALLERY_WALL, -D - 0.14, (0.96 + SOFFIT1) / 2, wall6Mid, 0.28, SOFFIT1 - 0.96, wall6Len);
  gal.box(OCHRE_DEEP, -D - 0.14, FLOOR2 + 0.45, wall6Mid, 0.28, 0.90, wall6Len);
  gal.box(GALLERY_WALL, -D - 0.14, (FLOOR2 + 0.90 + SOFFIT2) / 2, wall6Mid, 0.28, SOFFIT2 - (FLOOR2 + 0.90), wall6Len);

  // Recessed openings, AC compressors, and notice panels on Edge 5 back wall (facing +Z).
  // Ground floor:
  drawNoticePanel(gal, 0.65, 1.62, -D, 1.54, 1.06);
  drawGalleryDoor(gal, 3.18, 0, -D, 1.84, 2.48, true);
  drawGriddedWindow(gal, 6.72, 1.76, -D, 2.66, 1.56, 4, 3);
  drawGalleryDoor(gal, 9.48, 0, -D, 1.06, 2.38, false);
  drawGriddedWindow(gal, 11.24, 1.76, -D, 1.98, 1.56, 3, 3);
  drawGriddedWindow(gal, 14.32, 1.76, -D, 2.58, 1.56, 4, 3);
  drawAcCompressor(gal, 8.22, 2.26, -D);
  // Second floor:
  drawGalleryDoor(gal, 0.85, FLOOR2, -D, 1.06, 2.38, false);
  drawGriddedWindow(gal, 3.16, FLOOR2 + 1.74, -D, 2.52, 1.54, 4, 3);
  drawGriddedWindow(gal, 6.68, FLOOR2 + 1.74, -D, 2.68, 1.54, 4, 3);
  drawGalleryDoor(gal, 9.48, FLOOR2, -D, 1.06, 2.38, false);
  drawGriddedWindow(gal, 11.24, FLOOR2 + 1.74, -D, 1.98, 1.54, 3, 3);
  drawGriddedWindow(gal, 14.32, FLOOR2 + 1.74, -D, 2.58, 1.54, 4, 3);
  drawAcCompressor(gal, 4.92, FLOOR2 + 1.82, -D);
  drawAcCompressor(gal, 12.68, FLOOR2 + 2.26, -D);

  // Recessed openings, AC compressors, and notice panels on Edge 6 back wall (facing +X).
  // Use a +90deg rotated sub-kit where local +X runs along -Z and local +Z faces +X outdoors!
  const wall6Kit = subKit(block, atGal, -D, 0, 0, Math.PI / 2);
  // Ground floor (local x = -z, so z = 1.0 -> local x = -1.0):
  drawNoticePanel(wall6Kit, -1.05, 1.62, 0, 1.58, 1.08);
  drawGalleryDoor(wall6Kit, -2.92, 0, 0, 1.08, 2.38, false);
  drawGriddedWindow(wall6Kit, -5.68, 1.76, 0, 2.66, 1.56, 4, 3);
  drawGriddedWindow(wall6Kit, -9.38, 1.76, 0, 2.56, 1.56, 4, 3);
  drawAcCompressor(wall6Kit, -4.18, 2.24, 0);
  // Second floor:
  drawGriddedWindow(wall6Kit, -1.86, FLOOR2 + 1.74, 0, 2.52, 1.54, 4, 3);
  drawGalleryDoor(wall6Kit, -4.64, FLOOR2, 0, 1.08, 2.38, false);
  drawGriddedWindow(wall6Kit, -6.38, FLOOR2 + 1.74, 0, 1.94, 1.54, 3, 3);
  drawGriddedWindow(wall6Kit, -9.38, FLOOR2 + 1.74, 0, 2.56, 1.54, 4, 3);
  drawAcCompressor(wall6Kit, -3.52, FLOOR2 + 2.22, 0);

  return { atGal, gal, L5, L6 };
}

// Non-gallery perimeter elevations (edges 0, 1, 2, 3, 4, 7, 11): light butter
// plaster walls, ochre stringcourses, bold rectangular parapet, vertical
// pilasters, black gridded windows, AC units, and rear walkway service entrance.
function drawOuterElevations(block, ring, base, bottom, ground) {
  for (const i of [0, 1, 2, 3, 4, 7, 11]) {
    const a = ring[i];
    const b = ring[(i + 1) % ring.length];
    const w = a.distanceTo(b);
    const kit = frontage(block, a, b, base);

    // Exact surveyed plinth and main wall plane (stopping cleanly below parapet
    // to prevent any coplanar z-fighting with drawParapet or drawIncisedWall).
    edgeFace(block, a, b, bottom, base, PLINTH);
    if (i !== 7) edgeFace(block, a, b, base, base + SOFFIT2, BUTTER);

    // Bold rectangular parapet wrapping every non-tower edge cleanly.
    drawParapet(kit, w, 0.34);

    // Edge 7 (south return between open gallery corner pt[7] and stair tower pt[8], 4.25m):
    // Blank warm ochre/butter plaster end wall with incised horizontal & vertical seams.
    if (i === 7) {
      kit.box(OCHRE_DEEP, 0, 0.19, 0.012, w + 0.02, 0.38, 0.048);
      // frontage(ring[7], ring[8]) maps x = -w/2 to ring[8] and x = +w/2 to ring[7].
      drawIncisedWall(kit, -w / 2, w / 2, 0.38, SOFFIT1, 0.036, BUTTER, [1.22], [0.22], 0.036);
      kit.box(BUTTER_WARM, 0, (SOFFIT1 + FLOOR2) / 2, 0.026, w + 0.02, FLOOR2 - SOFFIT1, 0.068);
      kit.box(OCHRE, 0, SOFFIT1 + 0.03, 0.062, w + 0.02, 0.06, 0.02);
      drawIncisedWall(kit, -w / 2, w / 2, FLOOR2, SOFFIT2, 0.036, OCHRE, [5.14], [0.22], 0.036);
      // Solid vertical ochre corner pilaster at ring[7] (x = +w/2).
      kit.box(OCHRE, w / 2 - 0.19, SOFFIT2 / 2, 0.040, 0.38, SOFFIT2, 0.080);
      continue;
    }

    // Edge 2 (tiny 1.48m rear step-in): clean banded plaster return.
    if (i === 2) {
      kit.box(OCHRE, 0, 0.42, 0.015, w, 0.84, 0.03);
      kit.box(OCHRE, 0, (SOFFIT1 + FLOOR2) / 2, 0.035, w + 0.02, FLOOR2 - SOFFIT1, 0.07);
      continue;
    }

    // Standard two-storey ochre-peach and light-butter plaster elevations.
    kit.box(OCHRE_DEEP, 0, 0.42, 0.014, w, 0.84, 0.028);
    kit.box(OCHRE, 0, (SOFFIT1 + FLOOR2) / 2, 0.036, w + 0.02, FLOOR2 - SOFFIT1, 0.072);

    // Edge 4 (east end of east wing, 8.64m): enclosed classroom bay + solid gallery end pier.
    if (i === 4) {
      // Note: in frontage(ring[4], ring[5]), x = +w/2 is ring[4] (rear), x = -w/2 is ring[5] (gallery front).
      kit.box(OCHRE, -w / 2 + GALLERY_DEPTH / 2, SOFFIT2 / 2, 0.022, GALLERY_DEPTH, SOFFIT2, 0.044);
      drawIncisedWall(kit, -w / 2, -w / 2 + GALLERY_DEPTH, 0.84, SOFFIT1, 0.036, OCHRE, [1.85], [], 0.028);
      drawIncisedWall(kit, -w / 2, -w / 2 + GALLERY_DEPTH, FLOOR2, SOFFIT2, 0.036, OCHRE, [5.12], [], 0.028);
      // Black gridded windows on the enclosed room section.
      const winX = GALLERY_DEPTH / 2 + 0.18;
      drawGriddedWindow(kit, winX, 1.84, 0, 2.35, 1.48, 3, 3);
      drawGriddedWindow(kit, winX, FLOOR2 + 1.78, 0, 2.35, 1.48, 3, 3);
      kit.box(OCHRE, w / 2 - 0.18, SOFFIT2 / 2, 0.04, 0.36, SOFFIT2, 0.08);
      continue;
    }

    // Long perimeter walls: edges 0 (21.84m), 1 (25.05m), 3 (18.48m), 11 (19.82m).
    const bays = Math.max(2, Math.round(w / 4.05));
    const pitch = w / bays;
    for (let j = 0; j <= bays; j++) {
      const px = -w / 2 + j * pitch;
      const pilW = j === 0 || j === bays ? 0.38 : 0.30;
      const clampedX = j === 0 ? -w / 2 + pilW / 2 : j === bays ? w / 2 - pilW / 2 : px;
      kit.box(OCHRE, clampedX, SOFFIT2 / 2, 0.042, pilW, SOFFIT2, 0.084);
    }

    for (let j = 0; j < bays; j++) {
      const cx = -w / 2 + (j + 0.5) * pitch;
      const winW = Math.min(2.75, pitch - 1.12);

      // Edge 1 rear walkway arrival (sm-822-40 touches edge 1 near 19.78m from pt[1]).
      // In frontage(ring[1], ring[2]), x = +w/2 is ring[1] and x = -w/2 is ring[2],
      // so 19.78m from pt[1] corresponds to x = w/2 - 19.78 ≈ -7.26m (bay j = 1).
      const isRearEntry = i === 1 && j === 1;
      if (isRearEntry) {
        drawGalleryDoor(kit, cx, 0, 0, 1.74, 2.42, true);
        // Protective rear entry canopy & concrete steps down to local grade.
        kit.box(OCHRE, cx, 2.58, 0.62, 2.46, 0.18, 1.24);
        kit.box(BUTTER_HIGH, cx, 2.68, 0.64, 2.52, 0.05, 1.28);
        const [wx, , wz] = [
          (a.x + b.x) / 2 + ((a.x - b.x) / w) * cx - ((a.y - b.y) / w) * 0.9,
          0,
          (a.y + b.y) / 2 + ((a.y - b.y) / w) * cx + ((a.x - b.x) / w) * 0.9,
        ];
        const drop = Math.max(0.18, base - ground(wx, wz));
        kit.box(PLINTH, cx, -drop / 2 - 0.12, 0.42, 2.10, drop + 0.24, 0.84);
        kit.box(WALK_SLAB, cx, -drop * 0.55 - 0.12, 1.02, 2.10, drop * 0.45 + 0.24, 0.36);
      } else {
        drawGriddedWindow(kit, cx, 1.84, 0, winW, 1.50, 4, 3);
      }
      drawGriddedWindow(kit, cx, FLOOR2 + 1.78, 0, winW, 1.50, 4, 3);

      // Exterior wall-mounted AC compressor units on select bays.
      if ((i === 11 && (j === 1 || j === 3)) || (i === 0 && j === 2) || (i === 3 && j === 1)) {
        drawAcCompressor(kit, cx + pitch * 0.26, FLOOR2 + 0.68, 0);
      }
    }
  }
}

// Watertight triangulated recessed flat roof deck over the 12-vertex footprint.
function drawFlatRoof(block, ring, base) {
  const roofY = base + ROOF_DECK;
  const tris = THREE.ShapeUtils.triangulateShape(ring, []);
  for (const tri of tris) {
    // Reverse CCW 2D triangle so vertex normal points +Y up in Three.js XZ.
    block.face(
      ROOF_MEMB,
      ...tri.slice().reverse().map((idx) => [ring[idx].x, roofY, ring[idx].y])
    );
  }
}

// Sculptural ornamental spreading shrub with radiating woody stems and arching
// tiered foliage fans — distinctly wider and looser than the clipped hedges.
function drawSpreadingShrub(kit, cx, cz, radius, height, seed) {
  let state = (seed | 0) ^ 0x3a91c25b;
  const rnd = () => {
    state = (Math.imul(state, 1664525) + 1013904223) | 0;
    return (state >>> 0) / 4294967296;
  };
  // Low soil mound / stone bed ring at ground contact.
  kit.cyl(SOIL, cx, 0.025, cz, radius * 0.46, 0.10);

  const tones = [SHRUB_DARK, SHRUB_MID, SHRUB_TIP, SHRUB_GOLD];
  // Dense inner foliage core and central apical tuft so the spreading crown
  // reads lush from both eye level and elevated angles.
  const apex = [cx, height * 0.90, cz];
  for (let i = 0; i < 6; i++) {
    const a = i * (Math.PI / 3) + 0.3 * rnd();
    const b = (i + 1) * (Math.PI / 3) + 0.3 * rnd();
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const coreR = radius * (0.30 + 0.14 * rnd());
    const coreH = height * (0.76 + 0.18 * rnd());
    const rimA = [cx + Math.cos(a) * coreR * 0.68, coreH * 0.72, cz + Math.sin(a) * coreR * 0.68];
    const rimB = [cx + Math.cos(b) * coreR * 0.68, coreH * 0.72, cz + Math.sin(b) * coreR * 0.68];
    kit.face(tones[(i + 1) % 3], rimA, rimB, apex);
    const basePt = [cx, 0.22, cz];
    const midPt = [cx + ca * coreR * 0.55, coreH * 0.88, cz + sa * coreR * 0.55];
    const tipPt = [cx + ca * coreR, coreH * 0.68, cz + sa * coreR];
    const sideL = [midPt[0] - sa * 0.16, midPt[1] - 0.05, midPt[2] + ca * 0.16];
    const sideR = [midPt[0] + sa * 0.16, midPt[1] - 0.05, midPt[2] - ca * 0.16];
    kit.face(tones[i % 2], basePt, sideL, midPt);
    kit.face(tones[i % 2], midPt, sideL, tipPt);
    kit.face(tones[(i + 2) % 4], basePt, midPt, sideR);
    kit.face(tones[(i + 2) % 4], midPt, tipPt, sideR);
  }

  const branches = 15;
  for (let i = 0; i < branches; i++) {
    const angle = i * 2.399963 + (rnd() - 0.5) * 0.24;
    const tier = i % 3;
    const reach = radius * (0.58 + 0.18 * tier + 0.12 * rnd());
    const tipH = height * (0.54 + 0.16 * (2 - tier) + 0.14 * rnd());
    const ca = Math.cos(angle);
    const sa = Math.sin(angle);

    const p0 = [cx + ca * 0.04, -0.04, cz + sa * 0.04];
    const p1 = [cx + ca * reach * 0.46, tipH * 0.62, cz + sa * reach * 0.46];
    const p2 = [cx + ca * reach, tipH * 0.84, cz + sa * reach];
    kit.beam(STEM, p0, p1, 0.036);
    kit.beam(STEM, p1, p2, 0.022);

    // Arching leaf blades / foliage fans along each spreading branch.
    for (let k = 0; k < 5; k++) {
      const f = 0.26 + k * 0.17;
      const bx = p1[0] + (p2[0] - p1[0]) * f;
      const by = p1[1] + (p2[1] - p1[1]) * f;
      const bz = p1[2] + (p2[2] - p1[2]) * f;
      const fanA = angle + (k % 2 ? 1 : -1) * (0.34 + 0.48 * rnd());
      const fc = Math.cos(fanA);
      const fs = Math.sin(fanA);
      const leafL = 0.26 + 0.15 * rnd();
      const leafW = 0.11 + 0.05 * rnd();
      const archY = 0.08 + 0.10 * rnd();

      const root = [bx, by, bz];
      const mid = [bx + fc * leafL * 0.52, by + archY, bz + fs * leafL * 0.52];
      const tip = [bx + fc * leafL, by + archY * 0.35, bz + fs * leafL];
      const left = [mid[0] - fs * leafW, mid[1] - 0.02, mid[2] + fc * leafW];
      const right = [mid[0] + fs * leafW, mid[1] - 0.02, mid[2] - fc * leafW];
      const cA = tones[(i + k) % 3];
      const cB = tones[(i + k + 1) % tones.length];
      kit.face(cA, root, left, mid);
      kit.face(cA, mid, left, tip);
      kit.face(cB, root, mid, right);
      kit.face(cB, mid, tip, right);
    }
  }
}

// Low clipped dark green hedge following local terrain grade between (x0, z0)
// and (x1, z1), with a low concrete/soil planting curb and faceted clipped crown.
function drawClippedHedge(block, atGal, ground, x0, z0, x1, z1, width, height, seed) {
  const len = Math.hypot(x1 - x0, z1 - z0);
  if (len < 0.25) return;
  const ux = (x1 - x0) / len;
  const uz = (z1 - z0) / len;
  const nx = -uz;
  const nz = ux;
  const segs = Math.max(2, Math.round(len / 0.52));

  const pt = (s, t, hOff) => {
    const gx = x0 + ux * s + nx * t;
    const gz = z0 + uz * s + nz * t;
    const [wx, , wz] = atGal(gx, 0, gz);
    return [wx, ground(wx, wz) + hOff, wz];
  };
  const quad = (color, a, b, c, d) => block.face(color, a, b, c, d);

  const halfW = width / 2;
  const curbW = halfW + 0.05;

  for (let i = 0; i < segs; i++) {
    const s0 = (len * i) / segs;
    const s1 = (len * (i + 1)) / segs;
    const hash = Math.abs(Math.sin((i + 1) * 19.37 + seed * 7.13));
    const h0 = height * (0.96 + 0.07 * Math.sin(i * 2.1 + seed));
    const h1 = height * (0.96 + 0.07 * Math.sin((i + 1) * 2.1 + seed));

    // Grounded soil/curb bed.
    quad(WALK_CURB, pt(s0, curbW, -0.08), pt(s1, curbW, -0.08), pt(s1, curbW, 0.07), pt(s0, curbW, 0.07));
    quad(WALK_CURB, pt(s1, -curbW, -0.08), pt(s0, -curbW, -0.08), pt(s0, -curbW, 0.07), pt(s1, -curbW, 0.07));
    quad(SOIL, pt(s0, curbW, 0.07), pt(s1, curbW, 0.07), pt(s1, -curbW, 0.07), pt(s0, -curbW, 0.07));

    // Slightly chamfered, tightly clipped rectangular dark-green hedge mass.
    const sideTone = i % 2 ? HEDGE_DARK : HEDGE_MID;
    const topTone = hash > 0.45 ? HEDGE_TOP : HEDGE_MID;
    const topW = halfW * 0.88;
    quad(sideTone, pt(s0, halfW, 0.04), pt(s1, halfW, 0.04), pt(s1, topW, h1), pt(s0, topW, h0));
    quad(sideTone, pt(s1, -halfW, 0.04), pt(s0, -halfW, 0.04), pt(s0, -topW, h0), pt(s1, -topW, h1));
    quad(topTone, pt(s0, topW, h0), pt(s1, topW, h1), pt(s1, -topW, h1), pt(s0, -topW, h0));

    // Crisp micro-clipped foliage leaf-tuft facets breaking up flat planes.
    const sm = (s0 + s1) / 2;
    const hm = (h0 + h1) / 2 + 0.045;
    const ridge = pt(sm, (hash - 0.5) * 0.12, hm);
    block.face(HEDGE_TOP, pt(s0 + 0.06, topW * 0.72, h0), pt(s1 - 0.06, topW * 0.72, h1), ridge);
    block.face(HEDGE_MID, pt(s1 - 0.06, -topW * 0.72, h1), pt(s0 + 0.06, -topW * 0.72, h0), ridge);

    if (i === 0) {
      quad(HEDGE_DARK, pt(0, -halfW, 0.04), pt(0, halfW, 0.04), pt(0, topW, h0), pt(0, -topW, h0));
      quad(WALK_CURB, pt(0, -curbW, -0.08), pt(0, curbW, -0.08), pt(0, curbW, 0.07), pt(0, -curbW, 0.07));
    }
    if (i === segs - 1) {
      quad(HEDGE_DARK, pt(len, halfW, 0.04), pt(len, -halfW, 0.04), pt(len, -topW, h1), pt(len, topW, h1));
      quad(WALK_CURB, pt(len, curbW, -0.08), pt(len, -curbW, -0.08), pt(len, -curbW, 0.07), pt(len, curbW, 0.07));
    }
  }
}

// Jointed concrete courtyard walkway hugging local terrain grade.
function drawWalkwaySegment(block, atGal, ground, x0, z0, x1, z1, width) {
  const len = Math.hypot(x1 - x0, z1 - z0);
  if (len < 0.2) return;
  const ux = (x1 - x0) / len;
  const uz = (z1 - z0) / len;
  const nx = -uz;
  const nz = ux;
  const bays = Math.max(2, Math.round(len / 1.15));
  const half = width / 2;
  const curb = half + 0.11;

  const pt = (s, t, lift) => {
    const gx = x0 + ux * s + nx * t;
    const gz = z0 + uz * s + nz * t;
    const [wx, , wz] = atGal(gx, 0, gz);
    return [wx, ground(wx, wz) + lift, wz];
  };

  for (let i = 0; i < bays; i++) {
    const s0 = (len * i) / bays;
    const s1 = (len * (i + 1)) / bays;
    const slabCol = i % 2 ? WALK_SLAB : 0xc0b9a9;
    // Main slab panel with thin dark joint strip at the end of each bay.
    const jointS = s1 - 0.035;
    block.face(slabCol, pt(s0, half, 0.045), pt(jointS, half, 0.045), pt(jointS, -half, 0.045), pt(s0, -half, 0.045));
    block.face(DECK_JOINT, pt(jointS, half, 0.043), pt(s1, half, 0.043), pt(s1, -half, 0.043), pt(jointS, -half, 0.043));
    // Left and right concrete curb borders skirted below soil grade.
    for (const side of [-1, 1]) {
      const a0 = pt(s0, side * half, 0.056);
      const a1 = pt(s1, side * half, 0.056);
      const b0 = pt(s0, side * curb, 0.056);
      const b1 = pt(s1, side * curb, 0.056);
      const c0 = pt(s0, side * curb, -0.08);
      const c1 = pt(s1, side * curb, -0.08);
      if (side > 0) {
        block.face(WALK_CURB, a0, b0, b1, a1);
        block.face(PLINTH_DARK, b0, c0, c1, b1);
      } else {
        block.face(WALK_CURB, b0, a0, a1, b1);
        block.face(PLINTH_DARK, c0, b0, b1, c1);
      }
    }
  }
}

// Twin-post framed departmental DCST sign beside the stepped ramp & walkway.
function drawPostSign(kit) {
  const postSpan = 1.38;
  const postH = 2.08;
  // Concrete footings anchored below grade.
  for (const s of [-1, 1]) {
    kit.box(PLINTH, s * (postSpan / 2), 0.02, 0, 0.28, 0.24, 0.28);
    kit.box(IRON, s * (postSpan / 2), postH / 2, 0, 0.068, postH, 0.068);
    kit.box(IRON_MID, s * (postSpan / 2), postH + 0.02, 0, 0.088, 0.04, 0.088);
  }
  // Framed departmental signboard (centered at y = 1.56m).
  const boardY = 1.56;
  const boardW = 1.60;
  const boardH = 0.80;
  kit.box(IRON, 0, boardY, 0, boardW, boardH, 0.072);
  kit.box(BUTTER_HIGH, 0, boardY, 0.036, boardW - 0.07, boardH - 0.07, 0.016);
  kit.box(BOARD_GREEN, 0, boardY, 0.046, boardW - 0.14, boardH - 0.14, 0.014);
  // Crisp gold accent rule & institutional title stripes.
  kit.box(SIGN_GOLD, 0, boardY - 0.05, 0.056, boardW - 0.30, 0.028, 0.01);
  kit.box(BUTTER_HIGH, 0, boardY - 0.15, 0.056, boardW - 0.36, 0.036, 0.01);
  kit.box(0xd9e1d6, 0, boardY - 0.23, 0.056, boardW - 0.56, 0.028, 0.01);
  // Crisp stroke lettering "DCST".
  drawSignText(kit, 'DCST', 0, boardY + 0.13, 0.064, 0.068, BUTTER_HIGH);
  // Finished back panel & mounting rails so it reads cleanly from behind too.
  kit.box(0x283230, 0, boardY, -0.040, boardW - 0.08, boardH - 0.08, 0.014);
  for (const dy of [-0.22, 0.22]) {
    kit.box(IRON_MID, 0, boardY + dy, -0.052, postSpan, 0.038, 0.026);
  }
}

// Courtyard forecourt: stepped ramp, two flanking ornamental spreading shrubs,
// twin-post DCST sign, right concrete walkway following sm-842-0 / sm-851-10,
// and low clipped dark green hedges stopping clear of road r-896491528.
function drawCourtyardForecourt(block, atGal, gal, base, ground) {
  const gradeAt = (gx, gz) => {
    const [wx, , wz] = atGal(gx, 0, gz);
    return ground(wx, wz);
  };

  // --- Stepped Ramp aligned to mapped walkway arrival (gx = 3.20, gz = 0..2.68) ---
  const rampL = 1.96;
  const rampMid = 3.18;
  const rampR = 4.44;
  const rampEndZ = 2.68;
  const footY = gradeAt(rampMid, rampEndZ) + 0.042 - base; // negative relative to base
  const skirtY = footY - 0.42;

  // Left half (gx = 1.96..3.14): landing + 3 crisp concrete steps.
  const stepW = rampMid - 0.04 - rampL;
  const stepCX = (rampL + rampMid - 0.04) / 2;
  const landEndZ = 1.36;
  gal.box(WALK_SLAB, stepCX, (skirtY + 0) / 2, landEndZ / 2, stepW, -skirtY, landEndZ);
  gal.box(BUTTER_HIGH, stepCX, -0.012, landEndZ - 0.02, stepW, 0.028, 0.05);
  const steps = 3;
  const treadD = (rampEndZ - landEndZ) / steps;
  for (let i = 0; i < steps; i++) {
    const topY = ((i + 1) / (steps + 1)) * footY;
    const zMid = landEndZ + (i + 0.5) * treadD;
    gal.box(i % 2 ? WALK_SLAB : 0xbcb5a6, stepCX, (skirtY + topY) / 2, zMid, stepW, topY - skirtY, treadD);
    gal.box(BUTTER_HIGH, stepCX, topY - 0.012, zMid + treadD / 2 - 0.02, stepW, 0.026, 0.045);
  }

  // Right half (gx = 3.22..4.44): smooth sloped accessibility ramp from deck to walk.
  const rL = rampMid + 0.04;
  const rR = rampR;
  gal.face(WALK_SLAB, [rL, 0, 0], [rL, footY, rampEndZ], [rR, footY, rampEndZ], [rR, 0, 0]);
  gal.face(PLINTH, [rR, 0, 0], [rR, footY, rampEndZ], [rR, skirtY, rampEndZ], [rR, skirtY, 0]);
  gal.face(PLINTH, [rL, footY, rampEndZ], [rL, 0, 0], [rL, skirtY, 0], [rL, skirtY, rampEndZ]);
  gal.face(PLINTH_DARK, [rL, footY, rampEndZ], [rL, skirtY, rampEndZ], [rR, skirtY, rampEndZ], [rR, footY, rampEndZ]);

  // Low dividing curb & flanking concrete cheek curbs on the stepped ramp.
  for (const cx of [rampL - 0.04, rampMid, rampR + 0.04]) {
    gal.face(WALK_CURB, [cx - 0.045, 0.07, 0], [cx - 0.045, footY + 0.07, rampEndZ], [cx + 0.045, footY + 0.07, rampEndZ], [cx + 0.045, 0.07, 0]);
    gal.face(PLINTH, [cx + 0.045, 0.07, 0], [cx + 0.045, footY + 0.07, rampEndZ], [cx + 0.045, skirtY, rampEndZ], [cx + 0.045, skirtY, 0]);
    gal.face(PLINTH, [cx - 0.045, footY + 0.07, rampEndZ], [cx - 0.045, 0.07, 0], [cx - 0.045, skirtY, 0], [cx - 0.045, skirtY, rampEndZ]);
  }
  // Slender dark-iron handrails along the ramp edges.
  for (const rx of [rampMid, rampR + 0.04]) {
    for (const h of [0.50, 0.90]) {
      gal.beam(IRON, [rx, h, 0.14], [rx, footY + h, rampEndZ - 0.06], 0.036);
    }
    for (const f of [0.06, 0.52, 0.96]) {
      const rz = f * rampEndZ;
      const ry = f * footY;
      gal.box(IRON_MID, rx, ry + 0.46, rz, 0.034, 0.92, 0.034);
    }
  }

  // --- Two Ornamental Spreading Shrubs Flanking Either Side of Stepped Ramp ---
  for (const [sx, sz, rad, h, seed] of [
    [1.10, 1.72, 0.88, 0.94, 17],
    [5.38, 1.74, 0.92, 0.98, 43],
  ]) {
    const sy = gradeAt(sx, sz);
    const shrubKit = modelKit(block, (x, y, z) => {
      const [wx, , wz] = atGal(sx + x, 0, sz + z);
      return [wx, sy + y, wz];
    });
    drawSpreadingShrub(shrubKit, 0, 0, rad, h, seed);
  }

  // --- Twin-Post DCST Sign Beside the Stepped Ramp & Walkway ---
  const signX = 6.32;
  const signZ = 3.55;
  const signY = gradeAt(signX, signZ);
  const signKit = modelKit(block, (x, y, z) => {
    const [wx, , wz] = atGal(signX + x, 0, signZ + z);
    return [wx, signY + y, wz];
  });
  drawPostSign(signKit);

  // --- Right Courtyard Concrete Walkway Following Mapped sm-842-0 -> sm-851-10 ---
  // Starts at the foot of the stepped ramp (3.20, 2.68), tracks through (4.02, 7.82),
  // and joins cleanly at road r-896491528's near curb at (3.55, 13.78).
  drawWalkwaySegment(block, atGal, ground, 3.20, 2.68, 4.02, 7.82, 1.82);
  drawWalkwaySegment(block, atGal, ground, 4.02, 7.82, 3.55, 13.78, 1.82);

  // --- Low Clipped Dark Green Hedges Bordering the Right Walkway & Lawn ---
  // Left border of right walkway (clear of walkway width & edge 6).
  drawClippedHedge(block, atGal, ground, 1.82, 4.15, 2.58, 7.82, 0.62, 0.50, 11);
  drawClippedHedge(block, atGal, ground, 2.58, 7.82, 2.18, 12.82, 0.62, 0.50, 19);
  // Right border of right walkway (clear of post sign and road r-896491528).
  drawClippedHedge(block, atGal, ground, 5.18, 5.20, 5.44, 7.82, 0.62, 0.50, 27);
  drawClippedHedge(block, atGal, ground, 5.44, 7.82, 4.98, 12.68, 0.62, 0.50, 35);
  // Low clipped garden border along the front-right courtyard edge (parallel to road, >1.3m clear).
  drawClippedHedge(block, atGal, ground, 5.26, 12.64, 14.90, 11.95, 0.64, 0.48, 51);
  // Low clipped foundation hedges along the right wing lawn & left wing edge 6 lawn.
  drawClippedHedge(block, atGal, ground, 6.90, 1.18, 15.20, 1.18, 0.62, 0.46, 63);
  drawClippedHedge(block, atGal, ground, 0.86, 3.65, 0.86, 10.65, 0.58, 0.46, 77);
}

export function computerScience(spec) {
  if (!spec || spec.building?.id !== TARGET_ID) return false;
  const { block, ring, floor, bottom, ground } = spec;

  // Anchor ground-floor gallery deck just above the highest perimeter grade so
  // the stepped ramp rises cleanly (~0.40m) from the courtyard walkway with no
  // buried thresholds or floating plinth corners.
  const cornerGrade = ground(ring[6].x, ring[6].y);
  const base = Math.max(floor + 0.22, cornerGrade + 0.38);

  drawFlatRoof(block, ring, base);
  drawStairTower(block, ring, base, bottom);
  const { atGal, gal } = drawIntersectingGalleries(block, ring, base, bottom);
  drawOuterElevations(block, ring, base, bottom, ground);
  drawCourtyardForecourt(block, atGal, gal, base, ground);

  return true;
}
