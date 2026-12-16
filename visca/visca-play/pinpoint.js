export function score(distanceMetres, usedHint) {
  if (!Number.isFinite(distanceMetres) || distanceMetres < 0) return 0;
  const cap = usedHint ? 850 : 1e3;
  return Math.floor(cap / (1 + Math.pow(distanceMetres / 25, 1.65)));
}
export function daily(ids, day) {
  if (typeof day !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new RangeError("Expected a Manila date: YY\
YY-MM-DD");
  const [year, month, date] = day.split("-").map(Number);
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  if (!year || month < 1 || month > 12 || date < 1 || date > days[month - 1]) throw new RangeError("Invalid Manila \
calendar date");
  const pool = [...new Set(ids)].sort();
  const key = "visca-pinpoint-v1:" + day;
  let state = 2166136261;
  for (let i = 0; i < key.length; i++) state = Math.imul(state ^ key.charCodeAt(i), 16777619) >>> 0;
  const next = () => {
    state = state + 1831565813 >>> 0;
    let x = Math.imul(state ^ state >>> 15, state | 1);
    x ^= x + Math.imul(x ^ x >>> 7, x | 61);
    return (x ^ x >>> 14) >>> 0;
  };
  const n = Math.min(5, pool.length), size = 2 ** 32;
  for (let i = 0; i < n; i++) {
    const range = pool.length - i, limit = size - size % range;
    let draw = next();
    while (draw >= limit) draw = next();
    const j = i + draw % range;
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool.slice(0, n);
}
export function drawPin(ctx, x, y, color) {
  if (!Number.isFinite(x) || !Number.isFinite(y)) return;
  ctx.save();
  ctx.translate(x, y);
  ctx.shadowColor = "transparent";
  ctx.fillStyle = "#111923";
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.bezierCurveTo(-3, -4, -12, -13, -12, -20);
  ctx.bezierCurveTo(-12, -27, -7, -32, 0, -32);
  ctx.bezierCurveTo(7, -32, 12, -27, 12, -20);
  ctx.bezierCurveTo(12, -13, 3, -4, 0, 0);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = "#fff8df";
  ctx.beginPath();
  ctx.moveTo(0, -3.5);
  ctx.bezierCurveTo(-3, -7, -10, -14, -10, -20);
  ctx.bezierCurveTo(-10, -26, -6, -30, 0, -30);
  ctx.bezierCurveTo(6, -30, 10, -26, 10, -20);
  ctx.bezierCurveTo(10, -14, 3, -7, 0, -3.5);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = "#16765e";
  if (typeof color === "string" && color) ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(0, -6);
  ctx.bezierCurveTo(-3, -10, -9, -15, -9, -20);
  ctx.bezierCurveTo(-9, -25.5, -5, -29, 0, -29);
  ctx.bezierCurveTo(5, -29, 9, -25.5, 9, -20);
  ctx.bezierCurveTo(9, -15, 3, -10, 0, -6);
  ctx.closePath();
  ctx.fill();
  for (const [radius, ink] of [[6, "#111923"], [4, "#fff8df"], [1.65, "#111923"]]) {
    ctx.fillStyle = ink;
    ctx.beginPath();
    ctx.arc(0, -21, radius, 0, 2 * Math.PI);
    ctx.fill();
  }
  ctx.restore();
}
export function drawTrail(ctx, x1, y1, x2, y2) {
  if (![x1, y1, x2, y2].every(Number.isFinite)) return;
  const dx = x2 - x1, dy = y2 - y1, d = Math.hypot(dx, dy);
  if (!Number.isFinite(d)) return;
  ctx.save();
  try {
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.globalAlpha = 1;
    const dot = (x, y, r, c) => {
      ctx.beginPath();
      ctx.arc(x, y, r, 0, 2 * Math.PI);
      ctx.fillStyle = c;
      ctx.fill();
    };
    const ink = "#102d26", mint = "#a7f2cd", gold = "#ffd16e";
    if (d <= 6) {
      dot(x2, y2, 7, ink);
      dot(x2, y2, 5, mint);
      dot(x2, y2, 2.6, gold);
      return;
    }
    const s = Math.abs(dx) >= Math.abs(dy) ? dx >= 0 ? 1 : -1 : dy >= 0 ? 1 : -1;
    const bend = Math.min(48, d * 0.22);
    const cx = x1 + dx / 2 + s * dy / d * bend, cy = y1 + dy / 2 - s * dx / d * bend;
    const P = (t2) => {
      const f = 1 - t2;
      return [f * f * x1 + 2 * f * t2 * cx + t2 * t2 * x2, f * f * y1 + 2 * f * t2 * cy + t2 * t2 * y2];
    };
    const broken = d >= 34, t = broken ? 0.77 : 1, [px, py] = P(t);
    ctx.setLineDash(broken ? [6, 5] : []);
    ctx.lineDashOffset = 0;
    const stroke = (color, width) => {
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.quadraticCurveTo(x1 + (cx - x1) * t, y1 + (cy - y1) * t, px, py);
      ctx.lineWidth = width;
      ctx.strokeStyle = color;
      ctx.stroke();
    };
    stroke(ink, 4.6);
    stroke(mint, 2.2);
    ctx.setLineDash([]);
    if (broken) for (const [u, r] of [[0.82, 2], [0.89, 1.65], [0.95, 1.3]]) {
      const [x, y] = P(u);
      dot(x, y, r + 1, ink);
      dot(x, y, r, gold);
    }
    dot(x1, y1, 4, ink);
    dot(x1, y1, 2.3, mint);
    dot(x2, y2, 5, ink);
    dot(x2, y2, 3.2, gold);
  } finally {
    ctx.restore();
  }
}

// The first clue describes the render. The optional second clue narrows the map.
export const clues={
  'upper-main':['Two carved towers flank a patterned screen with a round seal.','Look by the highway on the mountain side.','The highway separates the two campus entrances.'],
  'b-1058619381':['Yellow end bays and long glass ribbons frame three floors.','Look northwest of the root crops center.','The two research centers face each other across the road.'],
  'b-1052839759':['Slanted piers support an entrance beneath a green ribbed panel.','Try the study halls northwest of the Gymnatorium.','The higher roof rises over the entrance wing.'],
  'b-191787018':['A recessed lobby links two wings with folded, ribbed ends.','Find the cassava and sweet potato researchers in the northern cluster.','This is the root crops research and training center.'],
  'b-191787027':['Curving white galleries look over a terraced lawn and bronze figures.','Look uphill, northwest of Veterinary Medicine.','The Search for Truth monument sits on the approach.'],
  'b-191787031':['A broad red hip roof shelters bleachers and arched balconies.','Look immediately west of the upper running track.','The long side faces the Upper Oval.'],
  'b-191787006':['White letters stand on the lawn by a dormitory with a braced porch.','Look just north of the library and east of the main gate.','This residence is on Upper Campus.'],
  'b-1056876765':['A circular basin sits near a broad gabled drop-off.','Try the southern cluster on Lower Campus.','The covered entrance has a seal in its gable.'],
  'b-191786982':['Tall concrete fins and diagonal braces frame three banks of windows.','Look northeast of the dorms and north of the Gymnatorium.','This is the home of Veterinary Medicine.'],
  'frog-fountain':['A green figure sits above a circular basin surrounded by jets of water.','Look north of the Convention Center on Lower Campus.','The fountain is on the sea side of the highway.']
};
export const manilaDay=(date=new Date())=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Manila'}).format(date);

// Square pixels in both directions preserve distances on the north-up chart.
export function chart(center={x:100,z:-65},zoom=1){
  const k=.375*zoom;
  return {
    center,k,
    pos:({x,z})=>[240+(x-center.x)*k,172+(z-center.z)*k],
    world:(x,y)=>({x:(x-240)/k+center.x,z:(y-172)/k+center.z})
  };
}
