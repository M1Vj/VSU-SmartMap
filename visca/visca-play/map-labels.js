// Screen-space labels for <visca-map>. All distances below are CSS pixels.
const MAX_LABELS = 9;
const GUTTER = 12;
const LEADER = 10; // From the 44px target's edge to the projected point.
const PILL_HEIGHT = 44;
const LEADER_PILL = LEADER + PILL_HEIGHT;
const CHROME = 36; // Dot, gap, borders, padding and a little font rounding room.
const TARGET = 24;
const HALF_TARGET = TARGET * 0.5;
const COINCIDENT_R2 = HALF_TARGET * HALF_TARGET;
const SIZE_CACHE_LIMIT = 512;
const INITIAL_CAPACITY = 64;
// Skip sub-device-pixel transform churn on already-placed markers (exact on mount and moves >= 0.05px).
const MARKER_MOVE_EPS = 0.05;
// Compact-view incremental reuse stays well inside the 36px retention hysteresis.
const COMPACT_REUSE_PX = 12;

// Horizontal pill limits. Short landscape phones pass measured CSS offsets:
// leftInset clears the cutout and the full-height rail, rightInset the cutout,
// and walkClear is the raised Walk pad's top edge measured from the bottom.
const leftEdgeX = o => (o.leftInset > GUTTER ? o.leftInset : GUTTER);
const railEdgeX = (o, isMobile) => Math.max(isMobile ? 72 : 68, o.leftInset || 0);
const rightEdgeX = o => o.width - (o.rightInset > GUTTER ? o.rightInset : GUTTER);
const walkEdgeX = o => o.width - Math.max(132, (o.rightInset || 0) + 120);
const walkTopY = (o, isMobile, bottom) =>
  (o.walkClear > 0 ? o.height - o.walkClear : isMobile ? bottom - 110 : o.height - 158);

const RE_SPACES = /\s+/g;
const RE_ORG_PREFIX = /^(?:(?:Department|College|Institute) of |Center for )/i;
const RE_AND = / and /gi;
const RE_CODE = /(?:\(([A-Z]{2,})\)|[-–]([A-Z]{2,}))$/;
const RE_ENG = /\bEngineering\b/g;
const RE_TECH = /\bTechnology\b/g;
const RE_BLDG_SUFFIX = / \((?:Bldg\.?|Building) [^)]+\)$/i;
const RE_TRAILING_STOPWORD = /^(?:&|of|the|for|and|-)$/i;
const RE_TRAILING_PUNCT = /[,;:]$/;
const SAFE_HEX_COLOR_RE = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;

export function sanitizePinColor(value) {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!SAFE_HEX_COLOR_RE.test(trimmed)) return null;
  return trimmed.toLowerCase();
}

function applyPinColor(btn, color) {
  const style = btn.style;
  if (color !== null) {
    if (typeof style.setProperty === 'function') style.setProperty('--pin-color', color);
    else style['--pin-color'] = color;
  } else {
    if (typeof style.removeProperty === 'function') style.removeProperty('--pin-color');
    else delete style['--pin-color'];
  }
}

const defaultMeasure = (text, selected) => text.length * (selected ? 8 : 7);

// Shorten only the display copy. Never derive an ID, code or category from a name.
export function compactLabel(name, fits) {
  const title = name.replace(RE_SPACES, ' ').trim();
  const subject = title.replace(RE_ORG_PREFIX, '') || title;
  if (fits(subject)) return subject;
  const short = subject.replace(RE_AND, ' & ');
  if (fits(short)) return short;
  // Keep a supplied acronym or a numbered building suffix, never invent one.
  const code = short.match(RE_CODE);
  if (code && fits(code[1] || code[2])) return code[1] || code[2];
  const abbreviated = short.replace(RE_ENG, 'Eng.').replace(RE_TECH, 'Tech.');
  if (fits(abbreviated)) return abbreviated;
  const suffix = short.match(RE_BLDG_SUFFIX)?.[0] || '';
  const words = short.slice(0, short.length - suffix.length).split(' ');
  while (words.length > 1) {
    words.pop();
    if (RE_TRAILING_STOPWORD.test(words[words.length - 1])) continue;
    const text = words.join(' ').replace(RE_TRAILING_PUNCT, '') + '…' + suffix;
    if (fits(text)) return text;
  }
  return short; // CSS handles an unusually long unbroken word.
}

function labelSize(name, selected, cap, measure) {
  const limit = cap - CHROME;
  const text = selected ? name : compactLabel(name, s => measure(s, false) <= limit);
  const natural = Math.ceil(measure(text, selected));
  let lines = 1;
  if (selected && natural > limit) {
    let row = '';
    const words = text.split(RE_SPACES);
    for (let i = 0; i < words.length; i++) {
      const word = words[i];
      const next = row ? row + ' ' + word : word;
      if (row && measure(next, true) > limit) {
        lines++;
        row = word;
      } else {
        row = next;
      }
      // An unbroken word can wrap internally. Reserve its extra rows too.
      const wordWidth = measure(word, true);
      if (wordWidth > limit) lines += Math.ceil(wordWidth / limit) - 1;
    }
  }
  return { text, width: Math.min(cap, Math.max(52, natural + CHROME)), height: 44 + 17 * (lines - 1) };
}

function createWorkspace(initialCap = INITIAL_CAPACITY) {
  const cap = Math.max(INITIAL_CAPACITY, initialCap);
  return {
    cap,
    ids: new Array(cap),
    names: new Array(cap),
    colors: new Array(cap),
    slotRef: new Array(cap),
    hintSlots: new Array(cap),
    hintLen: 0,
    srcIdx: new Int32Array(cap),
    fx: new Float64Array(cap),
    fz: new Float64Array(cap),
    cx: new Float64Array(cap),
    cy: new Float64Array(cap),
    score: new Float64Array(cap),
    selected: new Uint8Array(cap),
    labelled: new Uint8Array(cap),
    eligible: new Int32Array(cap),
    eligibleCount: 0,
    selectedIdx: -1,
    seenGen: new Map(),
    frameGen: 0,
    prevLabelIds: new Array(MAX_LABELS),
    prevLabelCount: 0,
    nextLabelIds: new Array(MAX_LABELS),
    nextLabelCount: 0,
    reuseIdx: new Int32Array(MAX_LABELS),
    reuseFound: 0,
    reuseBlocked: false,
    seenActiveCount: 0,
    // Placed label parallel arrays (at most MAX_LABELS = 9 per frame).
    lblIdx: new Int32Array(MAX_LABELS),
    lblText: new Array(MAX_LABELS),
    lblWidth: new Float64Array(MAX_LABELS),
    lblHeight: new Float64Array(MAX_LABELS),
    lblBelow: new Uint8Array(MAX_LABELS),
    lblOffset: new Float64Array(MAX_LABELS),
    boxLeft: new Float64Array(MAX_LABELS),
    boxRight: new Float64Array(MAX_LABELS),
    boxTop: new Float64Array(MAX_LABELS),
    boxBottom: new Float64Array(MAX_LABELS),
  };
}

function ensureCapacity(ws, needed) {
  if (needed <= ws.cap) return;
  let cap = ws.cap;
  while (cap < needed) cap *= 2;
  const srcIdx = new Int32Array(cap);
  const fx = new Float64Array(cap);
  const fz = new Float64Array(cap);
  const cx = new Float64Array(cap);
  const cy = new Float64Array(cap);
  const score = new Float64Array(cap);
  const selected = new Uint8Array(cap);
  const labelled = new Uint8Array(cap);
  const eligible = new Int32Array(cap);
  srcIdx.set(ws.srcIdx);
  fx.set(ws.fx);
  fz.set(ws.fz);
  cx.set(ws.cx);
  cy.set(ws.cy);
  score.set(ws.score);
  selected.set(ws.selected);
  labelled.set(ws.labelled);
  ws.ids.length = cap;
  ws.names.length = cap;
  ws.colors.length = cap;
  ws.slotRef.length = cap;
  ws.hintSlots.length = cap;
  ws.srcIdx = srcIdx;
  ws.fx = fx;
  ws.fz = fz;
  ws.cx = cx;
  ws.cy = cy;
  ws.score = score;
  ws.selected = selected;
  ws.labelled = labelled;
  ws.eligible = eligible;
  ws.cap = cap;
}

function compareScoreIdx(a, b, score, ids) {
  const diff = score[a] - score[b];
  if (diff !== 0) return diff;
  const ia = ids[a];
  const ib = ids[b];
  return ia < ib ? -1 : ia > ib ? 1 : 0;
}

// Zero-allocation Floyd min-heap over unselected eligible candidate indices.
function siftDown(eligible, start, size, score, ids) {
  const idx = eligible[start];
  let i = start;
  const half = size >>> 1;
  while (i < half) {
    let child = (i << 1) + 1;
    const right = child + 1;
    if (right < size && compareScoreIdx(eligible[right], eligible[child], score, ids) < 0) {
      child = right;
    }
    if (compareScoreIdx(idx, eligible[child], score, ids) <= 0) break;
    eligible[i] = eligible[child];
    i = child;
  }
  eligible[i] = idx;
}

function heapifyEligible(eligible, count, score, ids) {
  for (let i = (count >>> 1) - 1; i >= 0; i--) {
    siftDown(eligible, i, count, score, ids);
  }
}

function hasPrevId(prevIds, prevCount, id) {
  for (let i = 0; i < prevCount; i++) {
    if (prevIds[i] === id) return true;
  }
  return false;
}

// Project once per frame at ground level (lift = 0) into reusable typed arrays.
// When skipScore is false, pre-culls unselected candidates outside margins/obstacles
// and scores only eligible candidates in the same pass.
function projectInto(facilities, options, prevSet, prevArr, prevCount, ws, active, slots, skipScore) {
  const { project, width, height, selectedId, mpp = 0.6, focusX = 0, focusZ = 0, walkActive = false } = options;
  const seenGen = ws.seenGen;
  if (ws.frameGen >= 0x3ffffffe || (seenGen.size > 1024 && (!facilities || seenGen.size > facilities.length * 4))) {
    seenGen.clear();
    ws.frameGen = 0;
    if (slots) {
      for (let i = 0, n = slots.length; i < n; i++) slots[i].seenGen = 0;
    }
  }
  const gen = ++ws.frameGen;
  ws.eligibleCount = 0;
  ws.selectedIdx = -1;
  ws.reuseFound = 0;
  ws.reuseBlocked = false;
  ws.seenActiveCount = 0;
  if (!facilities || !(width > 0 && height > 0) || typeof project !== 'function') {
    return 0;
  }
  const list = Array.isArray(facilities) ? facilities : Array.from(facilities);
  const n = list.length;
  if (n > ws.cap) ensureCapacity(ws, n);

  const selectedKey = selectedId == null ? null : (typeof selectedId === 'string' ? selectedId : String(selectedId));
  const isMobile = width < 768;
  const topMargin = options.topMargin ?? (isMobile ? 132 : 124);
  const bottomMargin = options.bottomMargin ?? (isMobile ? 152 : 86);
  const bottom = height - bottomMargin;
  const canPlace = !skipScore && width >= 120 && bottom > topMargin;
  const minCX = leftEdgeX(options) + 12;
  const maxCX = rightEdgeX(options) - 12;
  const minCY = topMargin + 4;
  const maxCY = bottom - 4;
  const belowCutoffY = topMargin + LEADER_PILL;
  const walkThresholdY = walkTopY(options, isMobile, bottom);
  const railThresholdY = isMobile ? bottom - 164 : height - 286;
  const railMinX = railEdgeX(options, isMobile);
  const leftMinX = leftEdgeX(options);
  const defaultMaxX = rightEdgeX(options);
  const walkMaxX = walkEdgeX(options);
  const invMpp = 1 / mpp;
  const halfW = width * 0.5;
  const halfH = height * 0.5;

  const ids = ws.ids;
  const names = ws.names;
  const colors = ws.colors;
  const slotRef = ws.slotRef;
  const hintSlots = ws.hintSlots;
  const hintLen = active ? ws.hintLen : 0;
  const srcIdx = ws.srcIdx;
  const fxArr = ws.fx;
  const fzArr = ws.fz;
  const cx = ws.cx;
  const cy = ws.cy;
  const score = ws.score;
  const selected = ws.selected;
  const labelled = ws.labelled;
  const eligible = ws.eligible;
  const reuseIdx = ws.reuseIdx;
  const usePrevSet = prevSet != null && prevSet.size > 0;
  const usePrevArr = !usePrevSet && prevCount > 0;
  let count = 0;
  let eligibleCount = 0;
  let reuseFound = 0;
  let seenActiveCount = 0;
  let reuseBlocked = false;

  for (let i = 0; i < n; i++) {
    const f = list[i];
    if (!f || f.id == null || !f.name || !Number.isFinite(f.x) || !Number.isFinite(f.z)) continue;
    const point = project(f.x, f.z, 0);
    if (!point) continue;
    const x = point[0];
    const y = point[1];
    if (!Number.isFinite(x) || !Number.isFinite(y) || x < 0 || x > width || y < 0 || y > height) continue;
    const id = typeof f.id === 'string' ? f.id : String(f.id);

    let slot = null;
    if (active) {
      let s = i < hintLen ? hintSlots[i] : undefined;
      if (s === undefined || s.id !== id) s = active.get(id);
      if (s !== undefined) {
        if (s.seenGen === gen) continue;
        s.seenGen = gen;
        seenActiveCount++;
        slot = s;
        hintSlots[i] = s;
        if (skipScore && s.labelOrder >= 0) {
          reuseIdx[s.labelOrder] = count;
          reuseFound++;
        }
      } else {
        if (seenGen.get(id) === gen) continue;
        seenGen.set(id, gen);
        if (skipScore && x >= minCX && x <= maxCX && y >= minCY && y <= maxCY) {
          reuseBlocked = true;
        }
      }
      slotRef[count] = slot;
      srcIdx[count] = i;
    } else {
      if (seenGen.get(id) === gen) continue;
      seenGen.set(id, gen);
    }

    const isSel = id === selectedKey;
    const rawColor = f.color;
    ids[count] = id;
    names[count] = f.name;
    colors[count] =
      rawColor == null
        ? null
        : slot !== null && rawColor === slot.color
          ? slot.color
          : sanitizePinColor(rawColor);
    fxArr[count] = f.x;
    fzArr[count] = f.z;
    cx[count] = x;
    cy[count] = y;
    selected[count] = isSel ? 1 : 0;
    labelled[count] = 0;

    if (canPlace) {
      if (isSel) {
        if (x >= minCX && x <= maxCX && y >= minCY && y <= maxCY) {
          ws.selectedIdx = count;
          const dx = f.x - focusX;
          const dz = f.z - focusZ;
          const sx = x - halfW;
          const sy = y - halfH;
          const retained = usePrevSet ? prevSet.has(id) : (usePrevArr && hasPrevId(prevArr, prevCount, id));
          score[count] = Math.sqrt(dx * dx + dz * dz) * invMpp +
            0.35 * Math.sqrt(sx * sx + sy * sy) - (retained ? 36 : 0);
        }
      } else if (y >= minCY) {
        const below = y < belowCutoffY;
        const lowerEdge = below ? y + LEADER_PILL : y + 4;
        if (lowerEdge <= bottom) {
          const minX = lowerEdge > railThresholdY ? railMinX : leftMinX;
          const maxX = walkActive && lowerEdge > walkThresholdY ? walkMaxX : defaultMaxX;
          if (x >= minX + 12 && x <= maxX - 12 && maxX - minX >= 96) {
            const dx = f.x - focusX;
            const dz = f.z - focusZ;
            const sx = x - halfW;
            const sy = y - halfH;
            const retained = usePrevSet ? prevSet.has(id) : (usePrevArr && hasPrevId(prevArr, prevCount, id));
            score[count] = Math.sqrt(dx * dx + dz * dz) * invMpp +
              0.35 * Math.sqrt(sx * sx + sy * sy) - (retained ? 36 : 0);
            eligible[eligibleCount++] = count;
          }
        }
      }
    }
    count++;
  }
  if (active && n > ws.hintLen) ws.hintLen = n;
  ws.eligibleCount = eligibleCount;
  ws.reuseFound = reuseFound;
  ws.reuseBlocked = reuseBlocked;
  ws.seenActiveCount = seenActiveCount;
  return count;
}

// Populate eligible[] and score[] from already-projected workspace arrays (used only on
// compact-reuse fallback so project() is never called twice in a frame).
function scoreEligibleFromProjected(ws, candidateCount, options, prevSet, prevArr, prevCount) {
  const { width, height, mpp = 0.6, focusX = 0, focusZ = 0, walkActive = false } = options;
  const isMobile = width < 768;
  const topMargin = options.topMargin ?? (isMobile ? 132 : 124);
  const bottomMargin = options.bottomMargin ?? (isMobile ? 152 : 86);
  const bottom = height - bottomMargin;
  ws.eligibleCount = 0;
  ws.selectedIdx = -1;
  if (candidateCount === 0 || width < 120 || bottom <= topMargin) return;

  const minCX = leftEdgeX(options) + 12;
  const maxCX = rightEdgeX(options) - 12;
  const minCY = topMargin + 4;
  const maxCY = bottom - 4;
  const belowCutoffY = topMargin + LEADER_PILL;
  const walkThresholdY = walkTopY(options, isMobile, bottom);
  const railThresholdY = isMobile ? bottom - 164 : height - 286;
  const railMinX = railEdgeX(options, isMobile);
  const leftMinX = leftEdgeX(options);
  const defaultMaxX = rightEdgeX(options);
  const walkMaxX = walkEdgeX(options);
  const invMpp = 1 / mpp;
  const halfW = width * 0.5;
  const halfH = height * 0.5;

  const ids = ws.ids;
  const fxArr = ws.fx;
  const fzArr = ws.fz;
  const cx = ws.cx;
  const cy = ws.cy;
  const score = ws.score;
  const selected = ws.selected;
  const eligible = ws.eligible;
  const usePrevSet = prevSet != null && prevSet.size > 0;
  const usePrevArr = !usePrevSet && prevCount > 0;
  let eligibleCount = 0;

  for (let i = 0; i < candidateCount; i++) {
    const x = cx[i];
    const y = cy[i];
    if (selected[i] === 1) {
      if (x >= minCX && x <= maxCX && y >= minCY && y <= maxCY) {
        ws.selectedIdx = i;
        const dx = fxArr[i] - focusX;
        const dz = fzArr[i] - focusZ;
        const sx = x - halfW;
        const sy = y - halfH;
        const id = ids[i];
        const retained = usePrevSet ? prevSet.has(id) : (usePrevArr && hasPrevId(prevArr, prevCount, id));
        score[i] = Math.sqrt(dx * dx + dz * dz) * invMpp +
          0.35 * Math.sqrt(sx * sx + sy * sy) - (retained ? 36 : 0);
      }
      continue;
    }
    if (y < minCY) continue;
    const below = y < belowCutoffY;
    const lowerEdge = below ? y + LEADER_PILL : y + 4;
    if (lowerEdge > bottom) continue;
    const minX = lowerEdge > railThresholdY ? railMinX : leftMinX;
    const maxX = walkActive && lowerEdge > walkThresholdY ? walkMaxX : defaultMaxX;
    if (x < minX + 12 || x > maxX - 12 || maxX - minX < 96) continue;
    const dx = fxArr[i] - focusX;
    const dz = fzArr[i] - focusZ;
    const sx = x - halfW;
    const sy = y - halfH;
    const id = ids[i];
    const retained = usePrevSet ? prevSet.has(id) : (usePrevArr && hasPrevId(prevArr, prevCount, id));
    score[i] = Math.sqrt(dx * dx + dz * dz) * invMpp +
      0.35 * Math.sqrt(sx * sx + sy * sy) - (retained ? 36 : 0);
    eligible[eligibleCount++] = i;
  }
  ws.eligibleCount = eligibleCount;
}

// Try placing a single candidate index into ws. Returns updated labelCount (or unchanged on reject).
function tryPlaceCandidate(
  ws, idx, labelCount, isSel,
  width, topMargin, bottom, gap, walkActive,
  walkThresholdY, railThresholdY, railMinX, defaultMaxX, walkMaxX, leftMinX,
  defaultCap, selectedCap, getSize, recordNextIds,
) {
  const x = ws.cx[idx];
  const y = ws.cy[idx];
  const boxLeft = ws.boxLeft;
  const boxRight = ws.boxRight;
  const boxTop = ws.boxTop;
  const boxBottom = ws.boxBottom;
  let size;
  let below;
  let lowerEdge;
  let minX;
  let effMaxX;

  if (isSel) {
    const cy4 = y + 4;
    const minX0 = cy4 > railThresholdY ? railMinX : leftMinX;
    const maxX0 = walkActive && cy4 > walkThresholdY ? walkMaxX : defaultMaxX;
    const cap0 = Math.min(maxX0 - minX0, selectedCap);
    if (cap0 < 96) return labelCount;
    size = getSize(ws.slotRef[idx], ws.names[idx], true, cap0);
    below = y - LEADER - size.height < topMargin;
    lowerEdge = below ? y + LEADER + size.height : cy4;
    // Allow the pill to slide away from the rail and joystick while the foot
    // remains fixed. Keep the leader clear of the pill's rounded corners.
    minX = lowerEdge > railThresholdY ? railMinX : leftMinX;
    const maxX = walkActive && lowerEdge > walkThresholdY ? walkMaxX : defaultMaxX;
    if (minX !== minX0 || maxX !== maxX0) {
      const cap1 = Math.min(maxX - minX, selectedCap);
      if (cap1 < 96) return labelCount;
      if (cap1 < cap0) {
        size = getSize(ws.slotRef[idx], ws.names[idx], true, cap1);
        if (below) lowerEdge = y + LEADER + size.height;
      }
    }
    effMaxX = walkActive && lowerEdge > walkThresholdY ? walkMaxX : maxX;
    if (lowerEdge > bottom || x < minX + 12 || x > effMaxX - 12 || size.width > effMaxX - minX) {
      return labelCount;
    }
  } else {
    // Unselected pills are always single-line (height = 44), so obstacle bounds and
    // minimum-width collision rejection are exact before calling getSize/measureText.
    below = y - LEADER_PILL < topMargin;
    lowerEdge = below ? y + LEADER_PILL : y + 4;
    if (lowerEdge > bottom) return labelCount;
    minX = lowerEdge > railThresholdY ? railMinX : leftMinX;
    effMaxX = walkActive && lowerEdge > walkThresholdY ? walkMaxX : defaultMaxX;
    const span = effMaxX - minX;
    if (span < 96 || x < minX + 12 || x > effMaxX - 12) return labelCount;
    if (labelCount > 0) {
      const top0 = below ? y - 4 : y - LEADER_PILL;
      const minLeft = x - 26 < minX ? minX : (x + 26 > effMaxX ? effMaxX - 52 : x - 26);
      const minRight = minLeft + 52;
      for (let j = 0; j < labelCount; j++) {
        if (minLeft < boxRight[j] + gap && minRight + gap > boxLeft[j] &&
            top0 < boxBottom[j] + gap && lowerEdge + gap > boxTop[j]) {
          return labelCount;
        }
      }
    }
    const cap = span < defaultCap ? span : defaultCap;
    size = getSize(ws.slotRef[idx], ws.names[idx], false, cap);
    if (size.width > span) return labelCount;
  }

  const halfWidth = size.width * 0.5;
  const unclampedLeft = x - halfWidth;
  let left;
  let offset;
  if (unclampedLeft < minX) {
    left = minX;
    offset = x - left;
  } else if (unclampedLeft > effMaxX - size.width) {
    left = effMaxX - size.width;
    offset = x - left;
  } else {
    left = unclampedLeft;
    offset = halfWidth;
  }
  const right = left + size.width;
  const top = below ? y - 4 : y - LEADER - size.height;

  for (let j = 0; j < labelCount; j++) {
    if (left < boxRight[j] + gap && right + gap > boxLeft[j] &&
        top < boxBottom[j] + gap && lowerEdge + gap > boxTop[j]) {
      return labelCount;
    }
  }

  ws.labelled[idx] = 1;
  ws.lblIdx[labelCount] = idx;
  ws.lblText[labelCount] = size.text;
  ws.lblWidth[labelCount] = size.width;
  ws.lblHeight[labelCount] = size.height;
  ws.lblBelow[labelCount] = below ? 1 : 0;
  ws.lblOffset[labelCount] = offset;
  boxLeft[labelCount] = left;
  boxRight[labelCount] = right;
  boxTop[labelCount] = top;
  boxBottom[labelCount] = lowerEdge;
  if (recordNextIds) ws.nextLabelIds[labelCount] = ws.ids[idx];
  return labelCount + 1;
}

// The box includes the whole tap target, leader and pin, including for the selection.
function placeLabelsInto(ws, candidateCount, options, getSize, recordNextIds) {
  const { width, height, mpp = 0.6, walkActive = false } = options;
  const isCompact = width < 520;
  const isMobile = width < 768;
  const topMargin = options.topMargin ?? (isMobile ? 132 : 124);
  const bottomMargin = options.bottomMargin ?? (isMobile ? 152 : 86);
  const bottom = height - bottomMargin;
  const eligibleCount = ws.eligibleCount;
  const selectedIdx = ws.selectedIdx;
  if (candidateCount === 0 || width < 120 || bottom <= topMargin || (eligibleCount === 0 && selectedIdx < 0)) {
    ws.nextLabelCount = 0;
    return 0;
  }

  const budget = Math.min(
    isCompact ? (height < 760 ? 3 : 4) : width < 960 ? 6 : MAX_LABELS,
    mpp > 2.8 ? 2 : mpp > 1.5 ? 4 : mpp > 0.8 ? 6 : MAX_LABELS,
  );
  const gap = mpp > 0.8 ? 26 : (isCompact ? 18 : 15);
  const walkThresholdY = walkTopY(options, isMobile, bottom);
  const railThresholdY = isMobile ? bottom - 164 : height - 286;
  const railMinX = railEdgeX(options, isMobile);
  const leftMinX = leftEdgeX(options);
  const defaultMaxX = rightEdgeX(options);
  const walkMaxX = walkEdgeX(options);
  const defaultCap = isCompact ? 148 : 204;
  const selectedCap = isCompact ? 228 : 268;
  let labelCount = 0;

  if (selectedIdx >= 0) {
    labelCount = tryPlaceCandidate(
      ws, selectedIdx, labelCount, true,
      width, topMargin, bottom, gap, walkActive,
      walkThresholdY, railThresholdY, railMinX, defaultMaxX, walkMaxX, leftMinX,
      defaultCap, selectedCap, getSize, recordNextIds,
    );
    if (labelCount === budget) {
      ws.nextLabelCount = labelCount;
      return labelCount;
    }
  }

  const eligible = ws.eligible;
  const score = ws.score;
  const ids = ws.ids;

  if (eligibleCount === 1) {
    labelCount = tryPlaceCandidate(
      ws, eligible[0], labelCount, false,
      width, topMargin, bottom, gap, walkActive,
      walkThresholdY, railThresholdY, railMinX, defaultMaxX, walkMaxX, leftMinX,
      defaultCap, selectedCap, getSize, recordNextIds,
    );
  } else if (eligibleCount > 1) {
    if (labelCount === 0 && budget === 1) {
      let best = eligible[0];
      for (let i = 1; i < eligibleCount; i++) {
        const cand = eligible[i];
        if (compareScoreIdx(cand, best, score, ids) < 0) best = cand;
      }
      labelCount = tryPlaceCandidate(
        ws, best, 0, false,
        width, topMargin, bottom, gap, walkActive,
        walkThresholdY, railThresholdY, railMinX, defaultMaxX, walkMaxX, leftMinX,
        defaultCap, selectedCap, getSize, recordNextIds,
      );
    } else {
      heapifyEligible(eligible, eligibleCount, score, ids);
      let heapSize = eligibleCount;
      while (heapSize > 0) {
        const idx = eligible[0];
        heapSize--;
        if (heapSize > 0) {
          eligible[0] = eligible[heapSize];
          siftDown(eligible, 0, heapSize, score, ids);
        }
        labelCount = tryPlaceCandidate(
          ws, idx, labelCount, false,
          width, topMargin, bottom, gap, walkActive,
          walkThresholdY, railThresholdY, railMinX, defaultMaxX, walkMaxX, leftMinX,
          defaultCap, selectedCap, getSize, recordNextIds,
        );
        if (labelCount === budget) break;
      }
    }
  }
  ws.nextLabelCount = labelCount;
  return labelCount;
}

export function layoutMapLabels(facilities, options = {}) {
  const ws = createWorkspace(facilities ? facilities.length : 0);
  const candidateCount = projectInto(facilities, options, options.previousIds, null, 0, ws, null, null, false);
  const measure = options.measure || defaultMeasure;
  const labelCount = placeLabelsInto(
    ws,
    candidateCount,
    options,
    (_slot, name, selected, cap) => labelSize(name, selected, cap, measure),
    false,
  );
  const out = new Array(labelCount);
  for (let i = 0; i < labelCount; i++) {
    const idx = ws.lblIdx[i];
    const color = ws.colors[idx];
    const item = {
      id: ws.ids[idx],
      name: ws.names[idx],
      x: ws.cx[idx],
      y: ws.cy[idx],
      selected: ws.selected[idx] === 1,
      score: ws.score[idx],
      text: ws.lblText[i],
      width: ws.lblWidth[i],
      height: ws.lblHeight[i],
      below: ws.lblBelow[i] === 1,
      box: {
        left: ws.boxLeft[i],
        right: ws.boxRight[i],
        top: ws.boxTop[i],
        bottom: ws.boxBottom[i],
      },
    };
    if (color !== null) item.color = color;
    out[i] = item;
  }
  return out;
}

function bindSelection(slot, selectSlot) {
  const { btn } = slot;
  let pressId = null;
  let pressPointer = 0;
  let pressX = 0;
  let pressY = 0;
  btn.addEventListener('pointerdown', e => {
    e.stopPropagation();
    if (e.isPrimary === false) {
      pressId = null;
    } else {
      pressId = slot.id;
      pressPointer = e.pointerId;
      pressX = e.clientX;
      pressY = e.clientY;
    }
  });
  function checkMovement(e) {
    if (pressId === null) return;
    const dx = e.clientX - pressX;
    const dy = e.clientY - pressY;
    if (e.pointerId !== pressPointer || dx * dx + dy * dy >= 16) pressId = null;
  }
  btn.addEventListener('pointermove', checkMovement);
  btn.addEventListener('pointerup', checkMovement);
  btn.addEventListener('pointercancel', () => { pressId = null; });
  btn.addEventListener('pointerleave', e => { if (e.buttons) pressId = null; });
  btn.addEventListener('click', e => {
    e.stopPropagation();
    // The callback owns activation even if a legacy listener rebinds on restart.
    e.stopImmediatePropagation?.();
    // Native keyboard and assistive clicks have no pointer click count.
    const isPointer = Boolean(e.detail);
    const activate = !isPointer || pressId === slot.id;
    pressId = null;
    if (activate && slot.id !== null && !btn.hidden) selectSlot(slot, isPointer);
  });
}

// A slot follows its facility across rank changes and marker/label transitions.
export function createMapLabels(layer, onSelect) {
  const doc = layer.ownerDocument;
  const context = doc.createElement('canvas').getContext?.('2d');
  const widths = [new Map(), new Map()];
  const sizeCache = [new Map(), new Map()];
  let lastFontSelected = null;

  function measureCanvas(text, selected) {
    const cache = widths[selected ? 1 : 0];
    let w = cache.get(text);
    if (w === undefined) {
      if (lastFontSelected !== selected) {
        context.font = selected ? '700 13px system-ui' : '600 12px system-ui';
        lastFontSelected = selected;
      }
      w = context.measureText(text).width;
      cache.set(text, w);
    }
    return w;
  }

  const measureFn = context ? measureCanvas : defaultMeasure;

  function getCachedSize(name, selected, cap) {
    const cache = sizeCache[selected ? 1 : 0];
    let entry = cache.get(name);
    if (entry !== undefined) {
      if (entry.cap === cap) return entry.size;
      if (entry.extra !== null) {
        const hit = entry.extra.get(cap);
        if (hit !== undefined) return hit;
      }
      const computed = labelSize(name, selected, cap, measureFn);
      if (entry.extra === null) entry.extra = new Map();
      if (entry.extra.size < 8) entry.extra.set(cap, computed);
      return computed;
    }
    if (cache.size >= SIZE_CACHE_LIMIT) cache.clear();
    const computed = labelSize(name, selected, cap, measureFn);
    cache.set(name, { cap, size: computed, extra: null });
    return computed;
  }

  function getSlotSize(slot, name, selected, cap) {
    if (slot !== null && slot.sizeName === name && slot.sizeSel === selected && slot.sizeCap === cap) {
      return slot.sizeObj;
    }
    const size = getCachedSize(name, selected, cap);
    if (slot !== null) {
      slot.sizeName = name;
      slot.sizeSel = selected;
      slot.sizeCap = cap;
      slot.sizeObj = size;
    }
    return size;
  }

  layer.setAttribute('role', 'group');
  const slots = [];
  const active = new Map();
  const free = [];
  const pending = [];
  const ws = createWorkspace();
  let lastSelectedKey = null;
  let lastCycleId = null;

  // Snapshot of the last full layout for compact-view incremental reuse.
  let layoutValid = false;
  let layoutFacilities = null;
  let layoutFacilitiesLen = 0;
  let layoutSelectedKey = null;
  let layoutSelectedPlaced = false;
  let layoutWidth = 0;
  let layoutHeight = 0;
  let layoutTopMargin = 0;
  let layoutBottomMargin = 0;
  let layoutWalkActive = false;
  let layoutLeftInset = 0;
  let layoutRightInset = 0;
  let layoutWalkClear = 0;
  let layoutMpp = 0;
  let layoutFocusX = 0;
  let layoutFocusZ = 0;
  let layoutLabelCount = 0;
  const layoutLabelSlots = new Array(MAX_LABELS);
  const layoutLabelNames = new Array(MAX_LABELS);
  const layoutLabelX = new Float64Array(MAX_LABELS);
  const layoutLabelY = new Float64Array(MAX_LABELS);

  function selectSlot(slot, isPointer) {
    if (!isPointer || !slot.marker) {
      lastCycleId = null;
      onSelect(slot.id);
      return;
    }
    const group = [];
    const sx = slot.x;
    const sy = slot.y;
    for (let i = 0, n = slots.length; i < n; i++) {
      const other = slots[i];
      if (other.id === null) continue;
      const dx = other.x - sx;
      const dy = other.y - sy;
      if (dx * dx + dy * dy <= COINCIDENT_R2) group.push(other);
    }
    if (group.length <= 1) {
      lastCycleId = null;
      onSelect(slot.id);
      return;
    }
    group.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    let anchor = -1;
    if (lastCycleId !== null) {
      for (let i = 0; i < group.length; i++) {
        if (group[i].id === lastCycleId) { anchor = i; break; }
      }
    }
    if (anchor === -1) {
      for (let i = 0; i < group.length; i++) {
        if (group[i].selected) { anchor = i; break; }
      }
    }
    const targetId = anchor !== -1
      ? group[(anchor + 1) % group.length].id
      : slot.id;
    lastCycleId = targetId;
    onSelect(targetId);
  }

  function ensurePillDom(slot) {
    if (slot.textSpan !== null) return;
    const textSpan = doc.createElement('span');
    textSpan.className = 'vm-label-text';
    const pin = doc.createElement('span');
    pin.className = 'vm-label-pin';
    pin.setAttribute('aria-hidden', 'true');
    slot.btn.append(textSpan, pin);
    slot.textSpan = textSpan;
    slot.pin = pin;
  }

  function createSlot(initialMarker) {
    const btn = doc.createElement('button');
    btn.type = 'button';
    btn.className = 'vm-label';
    let textSpan = null;
    let pin = null;
    let width = 0;
    if (initialMarker) {
      btn.classList.toggle('is-marker', true);
      btn.style.width = TARGET + 'px';
      width = TARGET;
    } else {
      textSpan = doc.createElement('span');
      textSpan.className = 'vm-label-text';
      pin = doc.createElement('span');
      pin.className = 'vm-label-pin';
      pin.setAttribute('aria-hidden', 'true');
      btn.append(textSpan, pin);
    }
    pending.push(btn);
    const slot = {
      btn,
      textSpan,
      pin,
      id: null,
      domId: null,
      name: '',
      color: null,
      text: '',
      selected: false,
      marker: initialMarker,
      below: false,
      hidden: false,
      width,
      offset: -1,
      tx: NaN,
      ty: NaN,
      lifted: false,
      x: 0,
      y: 0,
      seenGen: 0,
      labelOrder: -1,
      sizeName: '',
      sizeSel: false,
      sizeCap: 0,
      sizeObj: null,
    };
    if (onSelect) bindSelection(slot, selectSlot);
    slots.push(slot);
    return slot;
  }

  function syncSlot(slot, id, name, color, selected, marker, text, below, width, offset, x, y, cx, cy) {
    const btn = slot.btn;
    slot.x = cx;
    slot.y = cy;
    if (slot.id !== id) {
      active.set(id, slot);
      slot.id = id;
      if (slot.domId !== id) {
        slot.domId = id;
        btn.dataset.id = id;
      }
    }
    if (slot.name !== name) {
      slot.name = name;
      btn.title = name;
      btn.setAttribute('aria-label', name);
    }
    if (slot.color !== color) {
      slot.color = color;
      applyPinColor(btn, color);
    }
    if (slot.marker !== marker) {
      slot.marker = marker;
      btn.classList.toggle('is-marker', marker);
    }
    if (slot.selected !== selected) {
      slot.selected = selected;
      btn.classList.toggle('is-selected', selected);
      if (selected) btn.setAttribute('aria-current', 'true');
      else btn.removeAttribute('aria-current');
    }
    if (!marker) {
      if (slot.textSpan === null) ensurePillDom(slot);
      if (slot.text !== text) {
        slot.text = text;
        slot.textSpan.textContent = text;
      }
      if (slot.below !== below) {
        slot.below = below;
        btn.classList.toggle('is-below', below);
      }
      if (slot.offset !== offset) {
        slot.offset = offset;
        slot.pin.style.left = offset + 'px';
      }
    } else {
      if (slot.text !== '') {
        slot.text = '';
        if (slot.textSpan !== null) slot.textSpan.textContent = '';
      }
      if (slot.below) {
        slot.below = false;
        btn.classList.toggle('is-below', false);
      }
    }
    if (slot.width !== width) {
      slot.width = width;
      btn.style.width = width + 'px';
    }
    const lifted = !marker && !below;
    if (slot.tx !== x || slot.ty !== y || slot.lifted !== lifted) {
      slot.tx = x;
      slot.ty = y;
      slot.lifted = lifted;
      btn.style.transform = lifted
        ? 'translate3d(' + x + 'px,' + y + 'px,0) translateY(-100%)'
        : 'translate3d(' + x + 'px,' + y + 'px,0)';
    }
    if (slot.hidden) {
      slot.hidden = false;
      btn.hidden = false;
    }
  }

  function update(facilities, options = {}) {
    const selectedId = options.selectedId;
    const selectedKey = selectedId == null ? null : (typeof selectedId === 'string' ? selectedId : String(selectedId));
    if (selectedKey !== lastSelectedKey) {
      lastSelectedKey = selectedKey;
      lastCycleId = null;
    }

    const { width, height, mpp = 0.6, focusX = 0, focusZ = 0, walkActive = false } = options;
    const isCompact = width < 520;
    const isMobile = width < 768;
    const topMargin = options.topMargin ?? (isMobile ? 132 : 124);
    const bottomMargin = options.bottomMargin ?? (isMobile ? 152 : 86);
    const bottom = height - bottomMargin;
    const budget = Math.min(
      isCompact ? (height < 760 ? 3 : 4) : width < 960 ? 6 : MAX_LABELS,
      mpp > 2.8 ? 2 : mpp > 1.5 ? 4 : mpp > 0.8 ? 6 : MAX_LABELS,
    );
    const walkFlag = Boolean(walkActive);
    // Short landscape phones reuse too; their rail and Walk pad stay fixed.
    const canReuseView = isCompact || (width < 960 && height <= 500);
    const leftInset = options.leftInset || 0;
    const rightInset = options.rightInset || 0;
    const walkClear = options.walkClear || 0;
    const focusDx = focusX - layoutFocusX;
    const focusDz = focusZ - layoutFocusZ;
    const maxFocusDist = COMPACT_REUSE_PX * mpp;
    const isArrayFacilities = Array.isArray(facilities);

    const canTryReuse =
      canReuseView &&
      layoutValid &&
      !options.previousIds &&
      layoutLabelCount === budget &&
      budget > 0 &&
      (selectedKey === null || layoutSelectedPlaced) &&
      isArrayFacilities &&
      facilities === layoutFacilities &&
      facilities.length === layoutFacilitiesLen &&
      selectedKey === layoutSelectedKey &&
      width === layoutWidth &&
      height === layoutHeight &&
      topMargin === layoutTopMargin &&
      bottomMargin === layoutBottomMargin &&
      walkFlag === layoutWalkActive &&
      leftInset === layoutLeftInset &&
      rightInset === layoutRightInset &&
      walkClear === layoutWalkClear &&
      mpp === layoutMpp &&
      width >= 120 &&
      bottom > topMargin &&
      focusDx * focusDx + focusDz * focusDz <= maxFocusDist * maxFocusDist;

    const candidateCount = projectInto(
      facilities,
      options,
      options.previousIds || null,
      ws.prevLabelIds,
      ws.prevLabelCount,
      ws,
      active,
      slots,
      canTryReuse,
    );

    let labelCount = 0;
    let reused = false;

    if (canTryReuse && !ws.reuseBlocked && ws.reuseFound === layoutLabelCount) {
      const gap = mpp > 0.8 ? 26 : (isCompact ? 18 : 15);
      const walkThresholdY = walkTopY(options, isMobile, bottom);
      const railThresholdY = isMobile ? bottom - 164 : height - 286;
      const railMinX = railEdgeX(options, isMobile);
      const leftMinX = leftEdgeX(options);
      const defaultMaxX = rightEdgeX(options);
      const walkMaxX = walkEdgeX(options);
      const minCX = leftMinX + 12;
      const maxCX = defaultMaxX - 12;
      const minCY = topMargin + 4;
      const maxCY = bottom - 4;
      const reuseIdx = ws.reuseIdx;
      const cxArr = ws.cx;
      const cyArr = ws.cy;
      const namesArr = ws.names;
      const selArr = ws.selected;
      let ok = true;
      for (let k = 0; k < layoutLabelCount; k++) {
        const idx = reuseIdx[k];
        const x = cxArr[idx];
        const y = cyArr[idx];
        if (
          namesArr[idx] !== layoutLabelNames[k] ||
          Math.abs(x - layoutLabelX[k]) > COMPACT_REUSE_PX ||
          Math.abs(y - layoutLabelY[k]) > COMPACT_REUSE_PX ||
          x < minCX || x > maxCX || y < minCY || y > maxCY
        ) {
          ok = false;
          break;
        }
        const nextCount = tryPlaceCandidate(
          ws, idx, labelCount, selArr[idx] === 1,
          width, topMargin, bottom, gap, walkFlag,
          walkThresholdY, railThresholdY, railMinX, defaultMaxX, walkMaxX, leftMinX,
          isCompact ? 148 : 204, isCompact ? 228 : 268, getSlotSize, false,
        );
        if (nextCount === labelCount) {
          ok = false;
          break;
        }
        labelCount = nextCount;
      }
      if (ok) {
        reused = true;
      } else {
        for (let j = 0; j < labelCount; j++) ws.labelled[ws.lblIdx[j]] = 0;
        labelCount = 0;
      }
    }

    if (!reused) {
      if (canTryReuse) {
        scoreEligibleFromProjected(ws, candidateCount, options, null, ws.prevLabelIds, ws.prevLabelCount);
      }
      labelCount = placeLabelsInto(ws, candidateCount, options, getSlotSize, true);
      const tmpIds = ws.prevLabelIds;
      ws.prevLabelIds = ws.nextLabelIds;
      ws.nextLabelIds = tmpIds;
      ws.prevLabelCount = ws.nextLabelCount;
      for (let k = 0; k < layoutLabelCount; k++) {
        layoutLabelSlots[k].labelOrder = -1;
        layoutLabelSlots[k] = null;
      }
      layoutLabelCount = 0;
    }

    const gen = ws.frameGen;
    let toHide = active.size - ws.seenActiveCount;
    if (toHide > 0) {
      const docActive = doc.activeElement;
      let activeRoot = null;
      let rootActive = null;
      for (let i = 0, n = slots.length; i < n; i++) {
        const slot = slots[i];
        const id = slot.id;
        if (id === null || slot.seenGen === gen) continue;
        if (!slot.hidden) {
          slot.hidden = true;
          slot.btn.hidden = true;
        }
        if (docActive === slot.btn) {
          slot.btn.blur?.();
        } else {
          if (activeRoot === null) {
            activeRoot = layer.getRootNode?.() || false;
            rootActive = activeRoot && activeRoot !== doc ? activeRoot.activeElement : null;
          }
          if (rootActive === slot.btn) slot.btn.blur?.();
        }
        slot.id = null;
        slot.labelOrder = -1;
        active.delete(id);
        free.push(slot);
        if (--toHide === 0) break;
      }
    }

    const ids = ws.ids;
    const names = ws.names;
    const colors = ws.colors;
    const cx = ws.cx;
    const cy = ws.cy;
    const selected = ws.selected;
    const labelled = ws.labelled;
    const slotRef = ws.slotRef;
    const hintSlots = ws.hintSlots;
    const srcIdx = ws.srcIdx;
    const lblIdx = ws.lblIdx;
    const lblText = ws.lblText;
    const lblWidth = ws.lblWidth;
    const lblBelow = ws.lblBelow;
    const lblOffset = ws.lblOffset;
    const boxLeft = ws.boxLeft;

    let selectedPlaced = false;
    for (let i = 0; i < labelCount; i++) {
      const idx = lblIdx[i];
      const id = ids[idx];
      let slot = slotRef[idx];
      if (slot === null) {
        slot = free.pop() || createSlot(false);
        slot.seenGen = gen;
        slotRef[idx] = slot;
        hintSlots[srcIdx[idx]] = slot;
      }
      const isSel = selected[idx] === 1;
      if (isSel) selectedPlaced = true;
      const below = lblBelow[i] === 1;
      const px = cx[idx];
      const py = cy[idx];
      syncSlot(
        slot,
        id,
        names[idx],
        colors[idx],
        isSel,
        false,
        lblText[i],
        below,
        lblWidth[i],
        lblOffset[i],
        boxLeft[i],
        py + (below ? LEADER : -LEADER),
        px,
        py,
      );
      if (!reused) {
        slot.labelOrder = i;
        layoutLabelSlots[i] = slot;
        layoutLabelNames[i] = names[idx];
        layoutLabelX[i] = px;
        layoutLabelY[i] = py;
      }
    }

    if (!reused) {
      layoutLabelCount = labelCount;
      layoutValid = canReuseView && candidateCount > 0 && labelCount > 0 && isArrayFacilities;
      layoutFacilities = isArrayFacilities ? facilities : null;
      layoutFacilitiesLen = isArrayFacilities ? facilities.length : 0;
      layoutSelectedKey = selectedKey;
      layoutSelectedPlaced = selectedPlaced;
      layoutWidth = width;
      layoutHeight = height;
      layoutTopMargin = topMargin;
      layoutBottomMargin = bottomMargin;
      layoutWalkActive = walkFlag;
      layoutLeftInset = leftInset;
      layoutRightInset = rightInset;
      layoutWalkClear = walkClear;
      layoutMpp = mpp;
      layoutFocusX = focusX;
      layoutFocusZ = focusZ;
    }

    for (let i = 0; i < candidateCount; i++) {
      if (labelled[i] === 1) continue;
      const px = cx[i];
      const py = cy[i];
      const isSel = selected[i] === 1;
      const color = colors[i];
      let slot = slotRef[i];
      if (
        slot !== null &&
        slot.marker &&
        !slot.hidden &&
        slot.selected === isSel &&
        slot.name === names[i] &&
        slot.color === color
      ) {
        slot.x = px;
        slot.y = py;
        const tx = px - HALF_TARGET;
        const ty = py - HALF_TARGET;
        if (!(Math.abs(tx - slot.tx) < MARKER_MOVE_EPS && Math.abs(ty - slot.ty) < MARKER_MOVE_EPS) || slot.lifted) {
          slot.tx = tx;
          slot.ty = ty;
          slot.lifted = false;
          slot.btn.style.transform = 'translate3d(' + tx + 'px,' + ty + 'px,0)';
        }
        continue;
      }
      const id = ids[i];
      if (slot === null) {
        slot = free.pop() || createSlot(true);
        slot.seenGen = gen;
        slotRef[i] = slot;
        hintSlots[srcIdx[i]] = slot;
      }
      syncSlot(
        slot,
        id,
        names[i],
        color,
        isSel,
        true,
        '',
        false,
        TARGET,
        0,
        px - HALF_TARGET,
        py - HALF_TARGET,
        px,
        py,
      );
    }
    if (pending.length > 0) {
      layer.append(...pending);
      pending.length = 0;
    }
  }
  return { slots, update };
}
