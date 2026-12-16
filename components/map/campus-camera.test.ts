import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { MAP_DEFAULT_CENTER, MAP_MAX_ZOOM, MAP_MIN_ZOOM } from "@/lib/constants/map";
import {
  VSU_3D_CAMPUS_BOUNDS,
  zoomToMetersPerPixel,
} from "./campus-3d-utils";
import {
  CAMPUS_CAMERA_MAX_MPP,
  CAMPUS_CAMERA_MAX_TILT,
  CAMPUS_CAMERA_MIN_MPP,
  CAMPUS_CAMERA_MIN_TILT,
  CAMPUS_CAMERA_STORAGE_KEY,
  CAMPUS_CAMERA_VERSION,
  clearCampusCamera,
  normalizeCampusBearing,
  readCampusCamera,
  sanitizeCampusCamera,
  saveCampusCamera,
  type CampusCamera,
  type CampusCameraStorage,
} from "./campus-camera";

function createMemoryStorage(initial: Record<string, string> = {}): {
  storage: CampusCameraStorage;
  entries: Map<string, string>;
} {
  const entries = new Map<string, string>(Object.entries(initial));
  const storage: CampusCameraStorage = {
    getItem(key: string) {
      return entries.get(key) ?? null;
    },
    setItem(key: string, value: string) {
      entries.set(key, value);
    },
    removeItem(key: string) {
      entries.delete(key);
    },
  };
  return { storage, entries };
}

const VALID_CAMERA: CampusCamera = {
  lat: MAP_DEFAULT_CENTER.lat,
  lng: MAP_DEFAULT_CENTER.lng,
  mpp: 0.6,
  bearing: 0.45,
  tilt: 0.78,
};

test("saveCampusCamera and readCampusCamera round-trip valid versioned campus cameras", () => {
  const { storage, entries } = createMemoryStorage();

  assert.equal(saveCampusCamera(VALID_CAMERA, storage), true);
  assert.deepEqual(readCampusCamera(storage), VALID_CAMERA);

  const raw = entries.get(CAMPUS_CAMERA_STORAGE_KEY);
  assert.ok(raw, "expected serialized payload in storage");
  const parsed = JSON.parse(raw) as Record<string, unknown>;
  assert.deepEqual(Object.keys(parsed).sort(), [
    "bearing",
    "lat",
    "lng",
    "mpp",
    "tilt",
    "version",
  ]);
  assert.equal(parsed.version, CAMPUS_CAMERA_VERSION);

  // Plan view (2D / top-down) and max oblique tilt both round-trip losslessly.
  const planCamera: CampusCamera = {
    lat: 10.74377,
    lng: 124.79468,
    mpp: zoomToMetersPerPixel(10.74377, MAP_MIN_ZOOM),
    bearing: 0,
    tilt: CAMPUS_CAMERA_MIN_TILT,
  };
  assert.equal(saveCampusCamera(planCamera, storage), true);
  assert.deepEqual(readCampusCamera(storage), planCamera);

  const maxObliqueCamera: CampusCamera = {
    lat: 10.74377,
    lng: 124.79468,
    mpp: zoomToMetersPerPixel(10.74377, MAP_MAX_ZOOM),
    bearing: -Math.PI / 2,
    tilt: CAMPUS_CAMERA_MAX_TILT,
  };
  assert.equal(saveCampusCamera(maxObliqueCamera, storage), true);
  assert.deepEqual(readCampusCamera(storage), maxObliqueCamera);

  assert.equal(clearCampusCamera(storage), true);
  assert.equal(readCampusCamera(storage), null);
});

test("normalizeCampusBearing wraps finite radians into [-Math.PI, Math.PI) without -0", () => {
  assert.equal(Object.is(normalizeCampusBearing(0), 0), true);
  assert.equal(Object.is(normalizeCampusBearing(-0), 0), true);
  assert.equal(normalizeCampusBearing(Math.PI), -Math.PI);
  assert.equal(normalizeCampusBearing(-Math.PI), -Math.PI);
  assert.ok(Math.abs(normalizeCampusBearing(2 * Math.PI)) < 1e-12);
  assert.ok(Math.abs(normalizeCampusBearing(-2 * Math.PI)) < 1e-12);
  assert.ok(
    Math.abs(normalizeCampusBearing((5 * Math.PI) / 2) - Math.PI / 2) < 1e-12,
  );
  assert.ok(
    Math.abs(normalizeCampusBearing((-5 * Math.PI) / 2) + Math.PI / 2) < 1e-12,
  );

  // Precision edge near -Math.PI must never wrap to +Math.PI.
  const nearNegPi = normalizeCampusBearing(-Math.PI - 1e-17);
  assert.ok(nearNegPi >= -Math.PI && nearNegPi < Math.PI);

  assert.equal(normalizeCampusBearing(Number.NaN), 0);
  assert.equal(normalizeCampusBearing(Number.POSITIVE_INFINITY), 0);
});

test("saveCampusCamera and readCampusCamera clamp tilt to [0, 1.08], clamp mpp, and normalize bearing", () => {
  const { storage } = createMemoryStorage();

  assert.equal(
    saveCampusCamera(
      {
        lat: MAP_DEFAULT_CENTER.lat,
        lng: MAP_DEFAULT_CENTER.lng,
        mpp: 0.01,
        bearing: (5 * Math.PI) / 2,
        tilt: 1.5,
      },
      storage,
    ),
    true,
  );

  const clampedHigh = readCampusCamera(storage);
  assert.ok(clampedHigh);
  assert.equal(clampedHigh.mpp, CAMPUS_CAMERA_MIN_MPP);
  assert.equal(clampedHigh.tilt, CAMPUS_CAMERA_MAX_TILT);
  assert.ok(Math.abs(clampedHigh.bearing - Math.PI / 2) < 1e-12);

  assert.equal(
    saveCampusCamera(
      {
        lat: MAP_DEFAULT_CENTER.lat,
        lng: MAP_DEFAULT_CENTER.lng,
        mpp: 50,
        bearing: Math.PI,
        tilt: -0.4,
      },
      storage,
    ),
    true,
  );

  const clampedLow = readCampusCamera(storage);
  assert.ok(clampedLow);
  assert.equal(clampedLow.mpp, CAMPUS_CAMERA_MAX_MPP);
  assert.equal(clampedLow.tilt, CAMPUS_CAMERA_MIN_TILT);
  assert.equal(Object.is(clampedLow.tilt, 0), true);
  assert.equal(clampedLow.bearing, -Math.PI);
});

test("campus bounds validation rejects off-campus coordinates without overwriting valid saved state", () => {
  const { storage } = createMemoryStorage();
  assert.equal(saveCampusCamera(VALID_CAMERA, storage), true);

  const offCampusCases: CampusCamera[] = [
    // Baybay plaza: inside wider VSU polygon, outside 3D campus envelope.
    { ...VALID_CAMERA, lat: 10.678, lng: 124.801 },
    // Just outside 3D campus envelope edges.
    { ...VALID_CAMERA, lat: VSU_3D_CAMPUS_BOUNDS.minLat - 0.001 },
    { ...VALID_CAMERA, lat: VSU_3D_CAMPUS_BOUNDS.maxLat + 0.001 },
    { ...VALID_CAMERA, lng: VSU_3D_CAMPUS_BOUNDS.minLng - 0.001 },
    { ...VALID_CAMERA, lng: VSU_3D_CAMPUS_BOUNDS.maxLng + 0.001 },
    // Non-positive or non-finite values.
    { ...VALID_CAMERA, mpp: 0 },
    { ...VALID_CAMERA, mpp: -0.5 },
    { ...VALID_CAMERA, lat: Number.NaN },
    { ...VALID_CAMERA, bearing: Number.POSITIVE_INFINITY },
    { ...VALID_CAMERA, tilt: Number.NaN },
  ];

  for (const invalid of offCampusCases) {
    assert.equal(saveCampusCamera(invalid, storage), false);
  }

  // Last good campus camera must remain intact.
  assert.deepEqual(readCampusCamera(storage), VALID_CAMERA);

  // Off-campus stored entry is also rejected on read.
  const { storage: badStorage } = createMemoryStorage({
    [CAMPUS_CAMERA_STORAGE_KEY]: JSON.stringify({
      version: CAMPUS_CAMERA_VERSION,
      ...VALID_CAMERA,
      lat: 10.678,
      lng: 124.801,
    }),
  });
  assert.equal(readCampusCamera(badStorage), null);
});

test("plain data whitelist strips GPS, selected IDs, and rejects prototype-inherited fields", () => {
  const { storage, entries } = createMemoryStorage();

  const dirtyInput = {
    ...VALID_CAMERA,
    selectedId: "facility-lib",
    selectedFacilityId: "facility-lib",
    gps: { lat: 10.744, lng: 124.792, accuracy: 8, heading: 90 },
    accuracy: 8,
    heading: 90,
    follow: true,
    facilities: [{ id: "lib" }],
  } as CampusCamera;

  assert.equal(saveCampusCamera(dirtyInput, storage), true);
  const storedText = entries.get(CAMPUS_CAMERA_STORAGE_KEY) ?? "";
  assert.doesNotMatch(storedText, /selectedId|selectedFacilityId|gps|accuracy|heading|follow|facilities/);
  const storedJson = JSON.parse(storedText) as Record<string, unknown>;
  assert.deepEqual(Object.keys(storedJson).sort(), [
    "bearing",
    "lat",
    "lng",
    "mpp",
    "tilt",
    "version",
  ]);

  // Extra fields injected into localStorage are ignored on read.
  entries.set(
    CAMPUS_CAMERA_STORAGE_KEY,
    JSON.stringify({
      version: CAMPUS_CAMERA_VERSION,
      ...VALID_CAMERA,
      gps: { lat: 10.744, lng: 124.792, accuracy: 5 },
      selectedId: "facility-1",
    }),
  );
  const restored = readCampusCamera(storage);
  assert.deepEqual(restored, VALID_CAMERA);
  assert.deepEqual(Object.keys(restored ?? {}).sort(), [
    "bearing",
    "lat",
    "lng",
    "mpp",
    "tilt",
  ]);

  // Prototype-inherited camera values must not pass validation.
  const inherited = Object.create(VALID_CAMERA) as unknown;
  assert.equal(sanitizeCampusCamera(inherited), null);
});

test("readCampusCamera rejects version mismatch and malformed storage payloads", () => {
  const invalidPayloads = [
    "",
    "{not-json",
    "null",
    "[]",
    "42",
    JSON.stringify(VALID_CAMERA), // missing version
    JSON.stringify({ version: 0, ...VALID_CAMERA }),
    JSON.stringify({ version: CAMPUS_CAMERA_VERSION + 1, ...VALID_CAMERA }),
    JSON.stringify({ version: String(CAMPUS_CAMERA_VERSION), ...VALID_CAMERA }),
    JSON.stringify({
      version: CAMPUS_CAMERA_VERSION,
      lat: VALID_CAMERA.lat,
      lng: VALID_CAMERA.lng,
      mpp: VALID_CAMERA.mpp,
      bearing: VALID_CAMERA.bearing,
      // missing tilt
    }),
    JSON.stringify({
      version: CAMPUS_CAMERA_VERSION,
      ...VALID_CAMERA,
      tilt: "0.5",
    }),
  ];

  for (const raw of invalidPayloads) {
    const { storage } = createMemoryStorage({
      [CAMPUS_CAMERA_STORAGE_KEY]: raw,
    });
    assert.equal(readCampusCamera(storage), null);
  }
});

test("SSR and privacy/quota storage failures fail safely without throwing", () => {
  // Node test environment has no `window` -> exercises SSR path directly.
  assert.equal(typeof globalThis.window, "undefined");
  assert.equal(readCampusCamera(), null);
  assert.equal(saveCampusCamera(VALID_CAMERA), false);
  assert.equal(clearCampusCamera(), false);

  // Blocked window.localStorage getter (Safari private / sandboxed iframe).
  const blockedWindow = {};
  Object.defineProperty(blockedWindow, "localStorage", {
    get() {
      throw new Error("SecurityError: localStorage access denied");
    },
    configurable: true,
  });
  Object.defineProperty(globalThis, "window", {
    value: blockedWindow,
    configurable: true,
    writable: true,
  });

  try {
    assert.equal(readCampusCamera(), null);
    assert.equal(saveCampusCamera(VALID_CAMERA), false);
    assert.equal(clearCampusCamera(), false);
  } finally {
    Reflect.deleteProperty(globalThis, "window");
  }

  // Storage methods throwing QuotaExceededError / SecurityError.
  const throwingStorage: CampusCameraStorage = {
    getItem() {
      throw new Error("SecurityError");
    },
    setItem() {
      throw new Error("QuotaExceededError");
    },
    removeItem() {
      throw new Error("SecurityError");
    },
  };
  assert.equal(readCampusCamera(throwingStorage), null);
  assert.equal(saveCampusCamera(VALID_CAMERA, throwingStorage), false);
  assert.equal(clearCampusCamera(throwingStorage), false);
});

test("campus-camera accesses localStorage only through safe-local-storage helpers", async () => {
  const source = await readFile(new URL("./campus-camera.ts", import.meta.url), "utf8");
  assert.doesNotMatch(source, /\blocalStorage\.(?:getItem|setItem|removeItem)\b/);
});
