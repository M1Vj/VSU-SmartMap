import * as THREE from 'three';

const ink = 0x2e2030, hide = 0x754a42, hair = 0x452d32, tan = 0xe8aa7f;
const milk = 0xfff0d0, gold = 0xffbd38, navy = 0x19344c, teal = 0x08777b;
const mint = 0x62debd, coral = 0xff694b, sides = [-1, 1];
const { sin, cos, PI } = Math;
const CARABAO = 0, CAT = 1, PUP = 2, BUNNY = 3, FROG = 4, FOX = 5, PANDA = 6, OTTER = 7, PYTHON = 8;
const VARSITY = 0, SUNDRESS = 1, OVERALLS = 2, HOODIE = 3, SAILOR = 4, SPORT = 5, SKIRT = 6, VEST = 7;
// Coat, marking, muzzle, inner ear. The same palette carries through to paws and tail.
const coats = [
  [hide, hair, tan, 0xd68471], [0xf0a353, 0xb65027, milk, 0xff9886],
  [0xedb96f, 0x713e30, 0xffe0ad, 0xca785b], [0xffeee3, 0xd4938f, 0xfffafa, 0xff9ba9],
  [0x65c76a, 0x27815a, 0xd7f68e, 0x98e666], [0xf36b32, 0x492733, milk, 0xffb588],
  [0xfff6e0, 0x322b3b, 0xfffdf5, 0xaa7779], [0xa66949, 0x613835, 0xffcf90, 0xde936c],
  [0x239563, 0x09583f, 0xffe59d, gold],
];

// Bake all rigid details of one joint into one indexed, vertex-colored mesh.
function part(parent, material, name, x, y, z) {
  const joint = new THREE.Group();
  joint.name = name;
  joint.position.set(x, y, z);
  parent.add(joint);
  const positions = [], normals = [], colors = [], indices = [];
  function add(geometry, tint, x, y, z, roll = 0) {
    geometry.rotateZ(roll).translate(x, y, z);
    const { position, normal, color } = geometry.attributes;
    const offset = positions.length / 3;
    const base = new THREE.Color(tint);
    positions.push(...position.array);
    normals.push(...normal.array);
    if (color) colors.push(...color.array);
    else for (let i = 0; i < position.count; i++) colors.push(base.r, base.g, base.b);
    for (const i of geometry.index.array) indices.push(offset + i);
    geometry.dispose();
  }
  function oval(tint, x, y, z, rx, ry, rz, roll = 0, n = 12) {
    add(new THREE.SphereGeometry(1, n, Math.ceil(n * .67)).scale(rx, ry, rz),
      tint, x, y, z, roll);
  }
  function box(tint, x, y, z, w, h, d, radius, roll = 0) {
    // Reserve the center span of each face for the flat panel, even on long, thin parts.
    const shape = new THREE.BoxGeometry(5, 5, 5, 5, 5, 5);
    const { position, normal } = shape.attributes;
    const inner = new THREE.Vector3(w / 2 - radius, h / 2 - radius, d / 2 - radius);
    const point = new THREE.Vector3(), center = new THREE.Vector3();
    for (let i = 0; i < position.count; i++) {
      point.fromBufferAttribute(position, i);
      center.copy(point).clampScalar(-.5, .5);
      point.sub(center).normalize();
      center.multiplyScalar(2).multiply(inner);
      normal.setXYZ(i, point.x, point.y, point.z);
      point.multiplyScalar(radius).add(center);
      position.setXYZ(i, point.x, point.y, point.z);
    }
    add(shape, tint, x, y, z, roll);
  }
  function cord(tint, radius, points, segments = 10) {
    const path = new THREE.CatmullRomCurve3(points.map(p => new THREE.Vector3(...p)));
    add(new THREE.TubeGeometry(path, segments, radius, 8), tint, 0, 0, 0);
  }
  function finish() {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geometry.setIndex(indices);
    const mesh = new THREE.Mesh(geometry, material);
    mesh.castShadow = mesh.receiveShadow = true;
    joint.add(mesh);
    return joint;
  }
  return { add, oval, box, cord, finish };
}

// Sweep a broad, ridged horn out past the ear and back to a fine ivory tip.
function horn(side) {
  const path = new THREE.CatmullRomCurve3([
    [.41, .21, .01], [.64, .245, -.01], [.805, .34, -.055],
    [.86, .49, -.105], [.82, .61, -.13],
  ].map(([x, y, z]) => new THREE.Vector3(side * x, y, z)));
  const ivory = new THREE.Color(milk);
  return taperedTube(path, 24, 14, (i, t, tone) => {
    const ridge = i === 5 || i === 8 ? .009 : 0;
    tone.set(i < 5 ? 0x9d6550 : 0xd59b62).lerp(ivory, Math.min(1, t * 1.5));
    return .144 * (1 - t) ** .76 + ridge + .002;
  });
}

function taperedTube(path, rings, spokes, profile) {
  const shape = new THREE.TubeGeometry(path, rings, 1, spokes);
  const { position, normal } = shape.attributes;
  const colors = [], tone = new THREE.Color();
  for (let i = 0; i <= rings; i++) {
    const t = i / rings, center = path.getPointAt(t);
    const r = profile(i, t, tone);
    for (let j = 0; j <= spokes; j++) {
      const k = i * (spokes + 1) + j;
      position.setXYZ(k, center.x + r * normal.getX(k),
        center.y + r * normal.getY(k), center.z + r * normal.getZ(k));
      colors.push(tone.r, tone.g, tone.b);
    }
  }
  shape.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  shape.computeVertexNormals();
  return shape;
}

function headwear(head, hat, color, frog) {
  const { oval, cord, box, add } = head;
  if (hat === 1) {
    add(new THREE.CylinderGeometry(.31, .395, .21, 32), color, 0, .51, -.035);
    add(new THREE.CylinderGeometry(.395, .5, .08, 32), color, 0, .385, -.035);
    add(new THREE.CylinderGeometry(.37, .395, .055, 32), milk, 0, .44, -.035);
    oval(gold, 0, .5, .327, .056, .056, .02);
    oval(teal, 0, .5, .343, .027, .027, .012);
  } else if (hat === 2) {
    cord(0x399451, .022, [[0, frog ? .42 : .47, 0], [-.018, .59, 0], [.015, .7, 0]]);
    oval(0x56bf5a, -.102, .675, 0, .155, .068, .08, -.47, 20);
    oval(0xa3dd42, .123, .715, 0, .155, .068, .08, .53, 20);
  } else if (hat === 3) {
    add(new THREE.CylinderGeometry(.335, .32, .156, 32), navy, 0, .488, -.02);
    box(navy, 0, .577, -.02, .79, .065, .72, .027);
    oval(gold, 0, .615, -.02, .045, .021, .045);
    const side = frog ? -1 : 1;
    cord(gold, .013, [[0, .62, -.02], [.26, .62, side*.13], [.41, .59, side*.24], [.42, .39, side*.25]]);
    oval(gold, .42, .35, side*.25, .041, .09, .04);
  }
}

function pipFace(face) {
  const { oval, cord, add } = face;
  oval(hide, 0, 0, 0, .624, .513, .526, 0, 36);
  for (const s of sides) {
    oval(hide, s * .604, .005, -.026, .216, .114, .09, s * .31, 20);
    oval(0xd68471, s * .661, .022, .037, .13, .065, .04, s * .31, 16);
    add(horn(s), milk, 0, 0, 0);
    oval(hair, s * .235, .174, .448, .085, .03, .031, -s * .23);
    oval(0xf18e7a, s * .362, -.102, .397, .079, .037, .026, s * .08);
  }
  // Off-center forelock, little brass ear stud and a soft muzzle.
  oval(gold, -.742, -.009, .06, .032, .035, .025);
  oval(hair, -.094, .371, .31, .12, .179, .085, -.54, 20);
  oval(hair, .055, .38, .307, .097, .146, .084, .54, 20);
  oval(tan, 0, -.164, .453, .326, .181, .171, 0, 28);
  for (const s of sides) {
    oval(ink, s * .12, -.14, .61, .039, .025, .018, s * .49);
  }
  cord(hair, .011, [[-.083, -.22, .609], [0, -.246, .607], [.083, -.22, .609]]);
}

// A soft point with a wide foot gives the upright ears a folded, triangular profile.
function pointedEar(width, height, depth) {
  const ear = new THREE.SphereGeometry(1, 16, 12);
  const p = ear.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i), taper = 1 - .66 * y;
    p.setXYZ(i, width * p.getX(i) * taper, height * y, depth * p.getZ(i) * taper);
  }
  ear.computeVertexNormals();
  return ear;
}

function pythonFace({ oval, cord }) {
  const [green, pine, butter] = coats[PYTHON];
  oval(green, 0, 0, 0, .639, .493, .525, 0, 32);
  // Saddle markings run around the temples and over the nape, visible in chase view.
  for (let i = -3; i <= 3; i++) {
    const a = i * .54;
    const x = .611 * sin(a), z = -.493 * cos(a);
    oval(pine, x, .055, z, .106, .149, .076, 0, 16);
    oval(gold, x*1.068, .054, z*1.082, .075, .089, .05);
  }
  oval(butter, 0, -.213, .39, .431, .173, .245, 0, 24);
  oval(ink, 0, -.188, .487, .367, .081, .177, 0, 24);
  oval(green, 0, -.118, .459, .393, .117, .22, 0, 24);
  for (const s of sides) {
    oval(pine, s*.103, -.085, .662, .029, .018, .012, s*.45);
    oval(pine, s*.286, .188, .418, .083, .027, .029, s*.26);
    oval(gold, s*.422, -.088, .374, .046, .031, .021, s*.26);
    cord(0xff5779, .014, [[0,-.226,.636],[0,-.253,.696],[s*.048,-.283,.724]], 7);
  }
}

function animalFace(face, species, bucket) {
  const { oval, cord, add } = face;
  const [fur, dark, cream, pink] = coats[species];
  const frog = species === FROG, fox = species === FOX, bunny = species === BUNNY;
  oval(fur, 0, 0, 0, .624, frog ? .442 : .513, .526, 0, 32);
  for (const s of sides) {
    // Roots sit outboard of the bucket brim and mortarboard.
    if (species === CAT || fox) {
      const rise = fox ? .314 : .245, x = bucket ? .734 : fox ? .554 : .526;
      const y = bucket ? .333 : .407;
      const tilt = -s * (bucket ? .64 : .35);
      add(pointedEar(.169, rise, .129), fox ? dark : fur, s*x, y, -.067, tilt);
      add(pointedEar(.119, rise*.82, .061), pink, s*x, y-.013, .015, tilt);
      if (fox) {
        oval(cream, s*.379, -.175, .287, .251, .123, .135, s*.42, 20);
        oval(fur, s*.492, -.082, .179, .193, .098, .128, s*.35, 16);
      } else {
        for (const y of [-.071, .032]) {
          oval(dark, s*.548, y, .219, .067, .027, .072, s*.25);
        }
      }
    } else if (species === PUP) {
      oval(dark, s*.612, bucket ? -.056 : -.008, -.059, .179, .373, .177, s*.29, 24);
      oval(0x8f5036, s*.665, -.158, .047, .115, .172, .073, s*.26, 16);
      if (s === -1) oval(dark, -.263, .062, .398, .176, .213, .099, -.32, 24);
      oval(cream, s*.219, .185, .45, .058, .027, .026, -s*.18);
    } else if (bunny) {
      const x = bucket ? .761 : .56, tilt = -s * (bucket ? .51 : .28);
      oval(fur, s*x, .564, -.094, .148, .45, .139, tilt, 24);
      oval(pink, s*(x+.018), .617, -.004, .087, .321, .062, tilt, 20);
    } else if (frog) {
      const y = bucket ? .144 : .213;
      oval(fur, s*.382, y, .268, .208, bucket ? .192 : .207, .194, 0, 24);
      oval(cream, s*.382, y, .392, .154, .161, .086, 0, 20);
      oval(dark, s*.071, .015, .52, .016, .023, .009, s*.23);
      for (const y of [-.045, .06]) {
        oval(dark, s*.552, y, -.213, .049, .049, .049);
      }
    } else if (species === PANDA) {
      oval(dark, s*(bucket ? .668 : .544), bucket ? .203 : .307, -.104, .201, .204, .159, 0, 24);
      oval(dark, s*.259, -.023, .405, .163, .203, .108, -s*.53, 24);
    } else {
      oval(fur, s*.586, .064, -.058, .13, .133, .096, 0, 20);
      oval(dark, s*.618, .071, .013, .073, .071, .035);
      oval(cream, s*.282, -.182, .36, .193, .13, .108, s*.22, 20);
    }
    oval(0xff9086, s*(frog ? .404 : .369), -.102, frog ? .372 : .403, .074, .035, .026);
  }
  if (frog) {
    oval(cream, 0, -.181, .345, .443, .21, .183, 0, 28);
    cord(ink, .013, [[-.279,-.065,.46],[-.154,-.107,.513],[0,-.126,.53],
      [.154,-.107,.513],[.279,-.065,.46]], 16);
    return;
  }
  if (species === CAT) {
    for (const s of [-1, 0, 1]) oval(dark, s*.091, bucket ? .278 : .319,
      bucket ? .424 : .393, .029, bucket ? .06 : .092, .032, s*.17);
  }
  const otter = species === OTTER, pup = species === PUP;
  const width = otter ? .171 : bunny ? .094 : .127;
  const depth = fox ? .642 : .608;
  if (pup) oval(0xfc6c7f, 0, -.228, .552, .062, .088, .031, 0, 16);
  for (const s of sides) {
    oval(cream, s*width*.59, -.144, depth-.106, width, .101, .108, 0, 20);
    cord(ink, .009, [[0,-.128,depth-.012],[s*.043,-.171,depth],
      [s*.094,-.151,depth+.001]], 6);
    if (species === CAT || otter) {
      for (const tilt of [-1, 1]) {
        cord(dark, .009, [[s*.19,-.158+tilt*.021,.459],[s*.394,-.158+tilt*.049,.462],
          [s*.545,-.158+tilt*.079,.424]], 5);
        if (otter) oval(dark, s*(.154+tilt*.034), -.114, .596, .012, .012, .011);
      }
    }
  }
  oval(bunny || species === CAT ? 0xe76874 : ink, 0, -.094, depth-.008,
    bunny ? .041 : pup || otter ? .081 : .057, bunny ? .032 : .046, .042, 0, 16);
  oval(milk, -.017, -.076, depth+.03, .014, .008, .005);
}

function makeHead(body, material, hat, color, species) {
  const face = part(body, material, 'head', 0, .76, 0);
  if (species === CARABAO) pipFace(face);
  else if (species === PYTHON) pythonFace(face);
  else animalFace(face, species, hat === 1);
  headwear(face, hat, color, species === FROG);
  const head = face.finish();
  const frog = species === FROG;
  const eyes = part(head, material, 'eyes', 0, frog ? (hat === 1 ? .144 : .213) : .014, frog ? .457 : .472);
  for (const s of sides) {
    const x = s * (frog ? .382 : .234);
    eyes.oval(ink, x, 0, 0, .099, .126, .049, 0, 24);
    const snake = species === PYTHON;
    eyes.oval(snake ? gold : 0xaa5a29, x, -.029, .032, .075, .084, .022, 0, 20);
    eyes.oval(0x281b29, x, .003, .04, snake ? .043 : .068, .085, .021, 0, 20);
    eyes.oval(0xffffff, x - .026, .045, .059, .027, .029, .012);
    eyes.oval(milk, x + .033, -.044, .057, .012, .012, .007);
  }
  return { head, eyes: eyes.finish() };
}

function flower(oval, x, y, z, size) {
  for (let i = 0; i < 5; i++) {
    const a = i * PI * .4;
    oval(milk, x - sin(a)*size*.61, y + cos(a)*size*.61, z, size*.33, size*.52, .015, a, 10);
  }
  oval(gold, x, y, z + Math.sign(z)*.013, size*.394, size*.394, .019);
}

function packBadge({ oval, box, cord, add }, outfit, trim) {
  const z = -.23;
  if (outfit === VARSITY) {
    oval(gold, .056, .153, -.223, .063, .063, .014, 0, 20);
    cord(milk, .015, [[-.155, .071, -.229], [-.06, .165, -.229], [.032, .074, -.229]], 8);
    cord(mint, .015, [[.003, .099, -.232], [.072, .13, -.232], [.15, .071, -.232]], 8);
  } else if (outfit === SUNDRESS) {
    flower(oval, 0, .123, z, .102);
  } else if (outfit === OVERALLS) {
    oval(milk, 0, .092, z, .071, .047, .021);
    for (const s of sides) {
      oval(milk, s*.032, .173, z, .026, .034, .019, -s*.18);
      oval(milk, s*.093, .143, z, .023, .031, .019, -s*.5);
    }
  } else if (outfit === HOODIE) {
    oval(gold, 0, .121, z, .102, .102, .021, 0, 20);
    for (const s of sides) oval(ink, s*.04, .144, -.251, .011, .02, .007);
    cord(ink, .01, [[-.052,.107,-.251],[0,.079,-.251],[.052,.107,-.251]], 8);
  } else if (outfit === SAILOR) {
    add(new THREE.TorusGeometry(.074,.024,8,24), milk, 0, .122, z);
    for (const s of sides) {
      box(coral, s*.074, .122, z, .054, .042, .053, .012);
      box(coral, 0, .122+s*.074, z, .042, .054, .053, .012);
    }
  } else if (outfit === SPORT) {
    for (const s of [-1, 0, 1]) box(milk, s*.084, .124, z, .051, .155, .022, .01, -.46);
  } else if (outfit === SKIRT) {
    for (const s of sides) oval(trim, s*.075, .12, z, .08, .064, .039, s*.29);
    oval(gold, 0, .12, -.256, .045, .045, .026);
  } else {
    for (const s of sides) oval(trim, s*.05, .124, z, .047, .099, .022, -s*.79);
    cord(milk,.011,[[0,.046,z-.021],[0,.092,z-.021],[.072,.15,z-.021]]);
  }
}

function backpack(body, material, outfit, color) {
  const pack = part(body, material, 'backpack', 0, .01, -.348);
  const { oval, box, cord } = pack;
  const [fabric, trim, pocket] = [
    [teal, mint, 0x16a29a], [color, milk, 0xcc5572], [0x2c568a, gold, color],
    [0x493d75, color, color], [navy, milk, coral], [color, gold, navy],
    [0x784261, color, color], [0x664539, mint, 0x708245],
  ][outfit];
  cord(navy, .028, [[-.1, .235, 0], [-.07, .339, 0], [.07, .339, 0], [.1, .235, 0]]);
  box(navy, 0, 0, 0, .647, .603, .292, .132);
  box(fabric, 0, .012, -.049, .615, .57, .263, .12);
  box(trim, 0, .112, -.136, .552, .275, .141, .069);
  box(fabric, 0, .125, -.154, .544, .251, .13, .064);
  packBadge(pack, outfit, trim);
  box(navy, 0, -.127, -.155, .503, .232, .134, .064);
  box(pocket, 0, -.132, -.17, .476, .198, .138, .064);
  box(navy, 0, -.092, -.237, .36, .018, .014, .006);
  box(gold, -.133, -.117, -.253, .032, .069, .021, .01, -.26);
  box(milk, .1, -.164, -.239, .105, .047, .014, .006);
  box(coral, .1, -.164, -.248, .066, .013, .008, .004);
  for (const s of sides) {
    box(0xa8653d, s * .207, .014, -.217, .061, .14, .034, .016);
    box(gold, s * .207, .007, -.236, .074, .051, .016, .008);
    box(navy, s * .306, -.101, -.007, .113, .236, .187, .05);
  }
  oval(trim, .307, .037, -.01, .057, .115, .072);
  box(gold, .307, .137, -.01, .081, .047, .09, .018);
  const bag = pack.finish();
  if (outfit !== VARSITY) bag.scale.set(.91, .79, .92);
  return bag;
}

function varsity(jacket, color) {
  jacket.oval(navy, 0, -.211, 0, .337, .081, .257, 0, 20);
  jacket.oval(milk, 0, -.199, 0, .339, .045, .261, 0, 20);
  jacket.oval(color, 0, -.16, 0, .344, .079, .267, 0, 20);
  jacket.cord(milk, .012, [[0, -.18, .258], [0, 0, .278], [0, .25, .2]]);
  for (const y of [-.123, -.012, .099]) {
    jacket.oval(gold, 0, y, .289 - y * y, .021, .021, .014);
  }
  for (const s of sides) {
    jacket.cord(navy, .04, [[s * .24, -.104, .19], [s * .25, .117, .185],
      [s * .254, .253, .055], [s * .23, .22, -.24]]);
    jacket.box(gold, s * .247, .036, .219, .078, .045, .029, .014);
    jacket.box(milk, .131 + s * .025, .062, .265, .032, .119, .025, .012, -s * .44);
  }
}

// Profile rings run bottom to top. Hem, piping and pleats share one contour.
function flaredHem(jacket, color, dress) {
  const bottom = dress ? -.431 : -.389;
  const profile = [[.401,bottom+.026],[.438,bottom],[.449,bottom+.022],
    [.44,bottom+.048],[.425,bottom+.083],[.36,-.168],[.352,-.098],[.318,-.058]];
  const cloth = new THREE.LatheGeometry(profile.map(([x,y]) => new THREE.Vector2(x,y)), 64);
  const p = cloth.attributes.position;
  const colors = [], fabric = new THREE.Color(color), edge = new THREE.Color(dress ? milk : navy);
  for (let i = 0; i < p.count; i++) {
    const ring = i % profile.length, angle = Math.atan2(p.getX(i), p.getZ(i));
    const fold = 1 + (dress ? .026 : .056) * cos(angle * (dress ? 8 : 16)) * (1-ring/7);
    p.setXYZ(i, p.getX(i)*fold, p.getY(i), p.getZ(i)*fold*(.93-.02*ring));
    const tint = ring === 2 || ring === 3 ? edge : fabric;
    colors.push(tint.r, tint.g, tint.b);
  }
  cloth.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  cloth.computeVertexNormals();
  jacket.add(cloth, color, 0, 0, 0);
}

function clothing(jacket, outfit, color) {
  const { oval, box, cord } = jacket;
  const denim = 0x3566a3;
  oval(outfit === OVERALLS ? denim : navy, 0, -.237, 0, .32, .163, .241, 0, 20);
  oval(outfit === SKIRT || outfit === SAILOR ? milk : color, 0, 0, 0, .362, .366, .279, 0, 24);
  if (outfit === VARSITY) return varsity(jacket, color);
  if (outfit === SUNDRESS || outfit === SKIRT) {
    const dress = outfit === SUNDRESS;
    flaredHem(jacket, color, dress);
    oval(dress ? milk : navy, 0, -.081, 0, .368, .056, .295, 0, 24);
    if (dress) {
      for (const s of sides) {
        cord(milk, .022, [[s*.198,.222,.124],[s*.135,.11,.251],[0,.055,.269]]);
      }
      flower(oval, 0, -.052, .298, .079);
    } else {
      for (const s of sides) {
        oval(color, s*.079, .127, .262, .094, .057, .042, s*.34);
        box(navy, s*.048, .043, .286, .049, .126, .02, .009, s*.32);
      }
      oval(gold, 0, .113, .295, .042, .042, .025);
    }
  } else if (outfit === OVERALLS) {
    oval(denim, 0, -.155, 0, .354, .173, .273, 0, 24);
    box(denim, 0, -.028, .23, .411, .295, .132, .059);
    for (const s of sides) {
      cord(denim, .048, [[s*.15,.07,.25],[s*.204,.203,.165],[s*.224,.241,-.105]]);
      oval(gold, s*.148, .078, .296, .032, .032, .016);
    }
    box(navy, 0, -.063, .29, .236, .144, .045, .022);
    box(milk, 0, -.012, .308, .212, .014, .013, .006);
  } else if (outfit === HOODIE) {
    oval(color, 0, .156, -.133, .407, .155, .271, 0, 24);
    oval(0x493d75, 0, -.234, 0, .34, .072, .257, 0, 20);
    box(color, 0, -.131, .216, .405, .171, .156, .074);
    for (const s of sides) {
      cord(milk, .014, [[s*.106,.235,.183],[s*.077,.128,.26],[s*.093,.021,.287]]);
      oval(gold, s*.093, .018, .29, .02, .034, .021);
      box(0x493d75, s*.151, -.122, .28, .021, .107, .023, .01, s*.52);
    }
  } else if (outfit === SAILOR) {
    oval(navy, 0, -.211, 0, .347, .101, .259, 0, 20);
    for (const s of sides) {
      cord(navy,.064,[[s*.255,.193,.08],[s*.164,.122,.212],[0,.029,.251]]);
      cord(milk,.01,[[s*.253,.199,.145],[s*.158,.129,.278],[0,.035,.316]]);
      box(color, s*.045, -.058, .293, .061, .164, .035, .016, s*.31);
    }
    oval(coral, 0, .044, .312, .062, .055, .032);
  } else if (outfit === SPORT) {
    oval(navy, 0, -.191, 0, .337, .096, .258, 0, 20);
    for (const s of sides) {
      cord(gold,.027,[[s*.239,.2,.1],[s*.25,.062,.197],[s*.225,-.164,.152]]);
    }
    box(milk, 0, .116, .265, .178, .051, .031, .015);
    box(milk, .018, .012, .282, .055, .232, .025, .012, -.441);
  } else {
    for (const s of sides) {
      oval(0x708245, s*.163, -.029, .124, .188, .297, .157, -s*.07, 20);
      box(0x664539, s*.161, -.109, .264, .206, .154, .071, .035);
      box(0xc19759, s*.161, -.068, .297, .21, .078, .032, .016);
      oval(gold, s*.161, -.083, .316, .017, .017, .009);
      box(mint, s*.16, .074, .271, .13, .029, .022, .011, s*.15);
    }
    cord(0x664539, .018, [[0,.233,.21],[0,0,.28],[0,-.246,.214]]);
  }
}

function pythonTail() {
  const path = new THREE.CatmullRomCurve3([
    [0,0,.054],[.116,-.101,-.148],[.357,-.117,-.331],[.568,-.025,-.355],
    [.608,.147,-.366],[.51,.215,-.402],[.449,.148,-.433],[.489,.112,-.459],
  ].map(p => new THREE.Vector3(...p)));
  return taperedTube(path, 36, 10, (i, t, tint) => {
    tint.set(i%8 < 2 ? gold : i%8 === 2 ? coats[PYTHON][1] : coats[PYTHON][0]);
    return .104 * (1 - t) ** .67 + .002;
  });
}

function makeTail(body, material, species, outfit) {
  const skirt = outfit === SKIRT || outfit === SUNDRESS;
  const tuft = part(body, material, 'tail', 0, skirt ? -.35 : -.263, skirt ? -.337 : -.207);
  const { oval, cord } = tuft;
  const [fur, dark, cream] = coats[species];
  if (species === CARABAO) {
    cord(hide, .027, [[0, 0, 0], [.075, -.101, -.154],
      [.28, -.139, -.204], [.393, -.063, -.228]]);
    oval(hair, .41, -.039, -.233, .054, .099, .054, -.54);
  } else if (species === CAT) {
    cord(fur, .064, [[0,0,0],[.204,-.108,-.238],[.468,-.057,-.379],
      [.56,.171,-.411],[.519,.324,-.438]], 20);
    cord(dark, .066, [[.519,.324,-.438],[.454,.369,-.446],[.38,.356,-.451]]);
    oval(dark, .38,.356,-.451,.066,.066,.066);
  } else if (species === PUP) {
    cord(fur, .077, [[0,0,0],[.223,-.111,-.211],[.421,-.056,-.29],[.492,.084,-.32]]);
    oval(cream,.493,.109,-.32,.078,.114,.078,-.16,16);
  } else if (species === BUNNY || species === PANDA) {
    const radius = species === BUNNY ? .141 : .103;
    oval(species === BUNNY ? cream : dark,0,-.076,-.093,radius,radius,radius,0,20);
  } else if (species === FROG) {
    // Adult frogs have no tail. Keep the joint for the common animation rig.
    return body.getObjectByName('tail');
  } else if (species === FOX) {
    oval(fur,.094,-.065,-.101,.147,.108,.18,0,16);
    oval(fur,.296,-.09,-.245,.331,.143,.148,.24,24);
    oval(cream,.58,.041,-.245,.174,.114,.114,.709,20);
  } else if (species === PYTHON) {
    tuft.add(pythonTail(), fur, 0, 0, 0);
  } else {
    oval(fur,.063,-.055,-.071,.11,.099,.147,0,16);
    oval(fur,.212,-.102,-.173,.258,.103,.136,.02,20);
    oval(fur,.441,-.087,-.197,.177,.069,.089,.18,16);
  }
  return tuft.finish();
}

export function createAvatar({ color = '#ff744d', hat = 0, species = 0, outfit = 0 } = {}) {
  if (!Number.isInteger(species) || species < 0 || species > PYTHON) species = CARABAO;
  if (!Number.isInteger(outfit) || outfit < 0 || outfit > VEST) outfit = VARSITY;
  const root = new THREE.Group();
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .61 });
  const jacket = part(root, material, 'body', 0, .775, 0);
  clothing(jacket, outfit, color);
  const body = jacket.finish();
  const { head, eyes } = makeHead(body, material, hat, color, species);
  const pack = backpack(body, material, outfit, color);
  const tail = makeTail(body, material, species, outfit);
  const [fur, dark, cream] = coats[species];
  const paw = species === PANDA || species === FOX ? dark : fur;
  const limbs = sides.map(s => {
    const sleeve = part(body, material, 'arm', s * .321, .153, 0);
    if (outfit === VARSITY || outfit === HOODIE) {
      sleeve.oval(outfit === VARSITY ? milk : color, 0, -.134, 0, .124, .227, .13, 0, 16);
      sleeve.oval(color, 0, -.288, 0, .114, .076, .112);
      sleeve.oval(outfit === VARSITY ? navy : 0x493d75, 0, -.299, 0, .115, .031, .113);
    } else {
      sleeve.oval(paw, 0, -.209, 0, .098, .176, .1, 0, 16);
      const puff = outfit === SKIRT || outfit === SUNDRESS;
      const fabric = outfit === SAILOR || outfit === SKIRT ? milk : color;
      const trim = outfit === SAILOR ? navy : outfit === SPORT ? gold : milk;
      sleeve.oval(fabric, 0, -.072, 0, puff ? .147 : .124, .159, puff ? .15 : .126, 0, 16);
      sleeve.oval(trim, 0, -.177, 0, .118, .036, .119);
    }
    sleeve.oval(paw, 0, -.376, .014, .109, .12, .11, 0, 16);
    sleeve.oval(cream, -s * .073, -.366, .074, .046, .066, .05);
    const leg = part(root, material, 'leg', s * .162, .508, 0);
    leg.oval(outfit === OVERALLS ? 0x3566a3 : navy, 0, -.104, 0, .14, .191, .146, 0, 16);
    leg.oval(milk, 0, -.25, 0, .106, .109, .108);
    leg.oval(color, 0, -.262, 0, .112, .03, .113);
    leg.box(navy, 0, -.461, .049, .277, .094, .419, .045);
    leg.box(milk, 0, -.434, .049, .285, .086, .422, .042);
    leg.box(color, 0, -.371, .041, .27, .156, .389, .077);
    leg.oval(milk, 0, -.374, .166, .135, .071, .098, 0, 16);
    leg.box(gold, 0, -.335, -.149, .077, .101, .034, .016);
    for (const z of [.048, .102]) leg.box(milk, 0, -.291, z, .146, .023, .025, .011);
    return { s, arm: sleeve.finish(), leg: leg.finish() };
  });

  let phase = 0, stride = 0, jumping = 0, waving = 0;
  function animate({ time = 0, dt = 0, speed = 0, air = false, wave = false } = {}) {
    const step = THREE.MathUtils.clamp(dt, 0, .1);
    const blend = 1 - Math.exp(-13 * step);
    const pace = THREE.MathUtils.clamp(speed / 5, 0, 1);
    stride += (Math.sqrt(pace) - stride) * blend;
    jumping += (Number(air) - jumping) * blend;
    waving += (Number(wave) - waving) * blend;
    phase = (phase + step * (6 + 8 * pace) * (1 - jumping)) % (2 * PI);
    const gait = stride * (1 - jumping);
    const swing = sin(phase) * gait;
    const bounce = Math.abs(swing);
    const breath = sin(time * 2.8) * (1 - stride);
    body.position.y = .775 + .012 * breath + .057 * bounce;
    body.rotation.set(.115 * gait - .085 * jumping, -.122 * swing, .037 * swing);
    head.rotation.set(-.072 * gait + .024 * breath, .081 * swing + .053 * sin(time * 1.4),
      -.059 * swing + .077 * waving);
    const blink = (time + .7) % 3.85;
    eyes.scale.y = 1 - .94 * Math.max(0, 1 - Math.abs(blink - .1) / .093);
    pack.position.y = .01 + .024 * cos(phase * 2 - .65) * gait;
    tail.rotation.set(.15 * sin(time * 4), .29 * sin(time * 3.1) + .22 * swing,
      .17 * sin(time * 3.7) + .35 * jumping);
    for (const { s, arm, leg } of limbs) {
      const salute = s === 1 ? waving : 0;
      arm.rotation.set((s * swing * .82 - jumping * .43) * (1 - salute) + .55 * salute,
        0, s * (.21 + .044 * breath + .76 * jumping) * (1 - salute)
          + salute * (2.17 + .31 * sin(time * 12)));
      leg.rotation.x = -s * swing * .75 + (s * .56 + .22) * jumping;
      // Support height of the rounded outsole at this pitch keeps the stance foot planted.
      const pitch = leg.rotation.x;
      const sole = .463 * cos(pitch) + .049 * sin(pitch) + .1645 * Math.abs(sin(pitch)) + .045;
      leg.position.y = sole + Math.max(0, s * cos(phase)) * gait * .09 + .105 * jumping;
    }
  }
  animate();
  function dispose() {
    root.traverse(node => {
      if (node.material === material) node.geometry.dispose();
    });
    material.dispose();
  }
  return { root, animate, dispose };
}
