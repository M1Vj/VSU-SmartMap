import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import test, { mock } from "node:test";
import sharp from "sharp";

const origin = "https://example.test";
const url = origin + "/api/campus-photos";
const adminUrl = origin + "/api/admin/campus-photos";
const pin = randomUUID(), author = randomUUID(), reviewer = randomUUID();

function photo(status: string, contributor: string | null = author, facility = pin) {
  return {
    id: randomUUID() as string, facility_id: facility as string | null, contributor, status,
    angle: "front", source: "map", created_at: "2026-01-01T00:00:00Z",
    cleanup_pending: false, reason: status === "rejected" ? "Duplicate" : null, reviewed_by: null as string | null,
    facilities: { name: "Test pin" } as { name: string } | null,
  };
}

type Row = ReturnType<typeof photo>;
type Submission = Pick<Row, "id" | "facility_id" | "contributor" | "source" | "angle"> &
  { fingerprint: string; consent_version: string };

function fixture() {
  return {
    user: { id: author, is_anonymous: false } as { id: string; is_anonymous: boolean } | null,
    admin: false, verified: true, allowed: true, pinExists: true,
    photos: [] as Row[], inserts: [] as Submission[], tokens: [] as string[],
    uploads: [] as { path: string; bytes: Buffer; options: unknown }[],
    downloads: [] as string[], removals: [] as string[][],
    insertError: null as { code?: string } | null,
    fail: "" as "" | "upload" | "download" | "remove" | "count" | "update",
  };
}

let state: ReturnType<typeof fixture>;
test.beforeEach(() => { state = fixture(); });

// Apply the route's actual filters and projections, including the conditional UPDATE.
function from(table: string) {
  if (table === "facilities") {
    return {
      select: () => ({
        eq: (key: string, value: string) => ({
          maybeSingle: () => ({
            data: state.pinExists && key === "id" && value === pin ? { id: pin } : null,
          }),
        }),
      }),
    };
  }
  assert.equal(table, "campus_photos");
  let rows = state.photos;
  let fields: string[] = [];
  let count = false;
  let update: Partial<Row> | undefined;
  return {
    select(columns: string, options?: { head: boolean; count: string }) {
      fields = columns.split(",");
      count = !!options?.head && options.count === "exact";
      return this;
    },
    eq(key: keyof Row, value: string | boolean) {
      rows = rows.filter(row => row[key] === value);
      return this;
    },
    or(filter: string) {
      assert.equal(filter, "contributor.is.null,contributor.neq." + reviewer);
      rows = rows.filter(row => row.contributor !== reviewer);
      return this;
    },
    order() { return this; },
    range(first: number, last: number) {
      rows = rows.slice(first, last + 1);
      return this.limit(last - first + 1);
    },
    limit(n: number) {
      return { data: rows.slice(0, n).map(row => Object.fromEntries(fields.map(field => {
        const key = field.split(/[!(]/)[0] as keyof Row;
        return [key, row[key]];
      }))) };
    },
    get count() { return count ? rows.length : null; },
    get error() { return count && state.fail === "count"; },
    insert(row: Submission) {
      state.inserts.push(row);
      if (state.insertError) return { error: state.insertError };
      if (state.photos.some(p => "fingerprint" in p && p.fingerprint === row.fingerprint)) {
        return { error: { code: "23505" } };
      }
      state.photos.push({ ...photo("pending"), ...row });
      return { error: null };
    },
    update(values: Partial<Row>) {
      update = values;
      return this;
    },
    maybeSingle() {
      if (update && state.fail === "update") return { error: true };
      assert.ok(rows.length <= 1);
      if (rows[0] && update) Object.assign(rows[0], update);
      return { data: rows[0] ?? null };
    },
  };
}

function image(blank = false, width = 720) {
  const canvas = sharp({ create: { width, height: 480, channels: 3, background: "white" } });
  if (!blank) canvas.composite([{
    input: { create: { width: 240, height: 480, channels: 3, background: "black" } },
  }]);
  return canvas;
}

const png = image().png().toBuffer();
const webp = image().webp().toBuffer();
const db = {
  from,
  storage: {
    from(bucket: string) {
      assert.equal(bucket, "campus-photos");
      return {
        upload(path: string, bytes: Buffer, options: unknown) {
          state.uploads.push({ path, bytes, options });
          return { error: state.fail === "upload" };
        },
        async download(path: string) {
          state.downloads.push(path);
          return { data: new Blob([Uint8Array.from(await webp)]), error: state.fail === "download" };
        },
        remove(paths: string[]) {
          state.removals.push(paths);
          return { error: state.fail === "remove" };
        },
      };
    },
  },
};

mock.module("@/lib/supabase/server-client", {
  namedExports: {
    getSupabaseServerClient: () => ({ auth: { getUser: () => ({ data: { user: state.user } }) } }),
    getSupabaseServiceRoleClient: () => db,
  },
});
mock.module("@/lib/auth/server", {
  namedExports: {
    assertAdminAction: () => state.admin
      ? { user: { id: reviewer }, serviceClient: db }
      : { error: "Unauthorized" },
  },
});
mock.module("@/lib/security/rate-limit", {
  namedExports: {
    getTrustedClientIp: () => "192.0.2.1",
    consumeRateLimit: () => ({ allowed: state.allowed }),
  },
});
mock.module("@/lib/turnstile", {
  namedExports: {
    verifyTurnstileToken(token: string) {
      state.tokens.push(token);
      return { success: state.verified };
    },
  },
});

const gallery = import("./route.ts");
const media = import("./[id]/route.ts");
const admin = import("../admin/campus-photos/route.ts");

async function list() {
  return (await gallery).GET(new Request(url + "?facilityId=" + pin));
}

async function read(id: string) {
  return (await media).GET(new Request(url + "/" + id), { params: Promise.resolve({ id }) });
}

async function submit(fields: Record<string, string> = {}, bytes = png, site = origin) {
  const body = new FormData();
  for (const [key, value] of Object.entries({
    facilityId: pin, source: "game", angle: "side", consent: "yes", turnstileToken: "test", ...fields,
  })) body.set(key, value);
  body.set("file", new File([Uint8Array.from(await bytes)], "pin.png", { type: "image/png" }));
  return (await gallery).POST(new Request(url, { method: "POST", headers: { origin: site }, body }));
}

async function review(id: string, action: string, reason?: string, site = origin, confirmed = action === "approve") {
  return (await admin).POST(new Request(adminUrl, {
    method: "POST", headers: { origin: site, "content-type": "application/json" },
    body: JSON.stringify({ id, action, reason, confirmed }),
  }));
}

test("public gallery exposes only approved views at this pin and serves private, uncached WebP", async () => {
  state.user = null;
  const visible = photo("approved");
  const pending = photo("pending"), rejected = photo("rejected");
  state.photos.push(visible, pending, rejected, photo("approved", author, randomUUID()));
  const response = await list();
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "private, no-store");
  assert.deepEqual(await response.json(), {
    photos: [{ id: visible.id, angle: "front" }], signedIn: false, points: 0, mine: [],
  });
  const file = await read(visible.id);
  assert.equal(file.status, 200);
  assert.equal(file.headers.get("content-type"), "image/webp");
  assert.equal(file.headers.get("cache-control"), "private, no-store");
  assert.equal(file.headers.get("x-content-type-options"), "nosniff");
  assert.equal(file.headers.get("cross-origin-resource-policy"), "same-origin");
  assert.deepEqual(Buffer.from(await file.arrayBuffer()), await webp);
  for (const id of [pending.id, rejected.id, randomUUID(), "bad-id"]) {
    const denied = await read(id);
    assert.equal(denied.status, 404);
    assert.deepEqual(await denied.json(), { error: "Photo unavailable." });
  }
  assert.deepEqual(state.downloads, [visible.id + ".webp"]);
});

test("only admins can read pending files and queue entries, rejected files stay hidden", async () => {
  const pending = photo("pending"), rejected = photo("rejected");
  state.photos.push(pending, rejected, photo("approved"));
  const queue = async (status: string) => (await admin).GET(new Request(adminUrl + "?status=" + status));
  assert.equal((await queue("pending")).status, 403);
  assert.equal((await read(pending.id)).status, 404);
  assert.deepEqual(state.downloads, []);
  state.admin = true;
  assert.equal((await queue("rejected")).status, 400);
  assert.deepEqual(await (await queue("pending")).json(), { photos: [{
    id: pending.id, facilityId: pin, angle: "front", source: "map",
    createdAt: pending.created_at, facilityName: "Test pin",
  }] });
  assert.equal((await read(pending.id)).status, 200);
  assert.equal((await read(rejected.id)).status, 404);
  assert.deepEqual(state.downloads, [pending.id + ".webp"]);
  state.fail = "download";
  assert.equal((await read(pending.id)).status, 404);
});

test("moderators can reach older approvals for removal", async () => {
  state.admin = true;
  state.photos.push(...Array.from({ length: 31 }, () => photo("approved")));
  const queue = async (page: number) => (await admin).GET(new Request(adminUrl + "?status=approved&page=" + page));
  assert.equal((await queue(-1)).status, 400);
  const result = await (await queue(1)).json();
  assert.deepEqual(result.photos.map((p: Row) => p.id), [state.photos[30].id]);
});

test("account points count only its approved rows across pins, while history stays local", async () => {
  const visible = photo("approved", reviewer);
  state.photos.push(visible, photo("pending"), photo("rejected"),
    photo("approved", author, randomUUID()), photo("approved", author, randomUUID()));
  assert.deepEqual(await (await list()).json(), {
    signedIn: true, points: 20, photos: [{ id: visible.id, angle: "front" }],
    mine: [{ angle: "front", status: "pending", reason: null },
      { angle: "front", status: "rejected", reason: "Duplicate" }],
  });
  state.fail = "count";
  assert.equal((await list()).status, 503);
});

test("cross-site, signed-out, anonymous and rate-limited submissions stop before verification", async () => {
  assert.equal((await submit({}, png, "https://other.test")).status, 403);
  state.user = null;
  assert.equal((await submit()).status, 401);
  state.user = { id: author, is_anonymous: true };
  assert.equal((await submit()).status, 401);
  state.user.is_anonymous = false;
  state.allowed = false;
  assert.equal((await submit()).status, 429);
  assert.deepEqual(state.tokens, []);
  assert.deepEqual(state.uploads, []);
  assert.deepEqual(state.inserts, []);
});

test("consent, pin, view, source and verification are required before storage", async () => {
  for (const [key, value] of Object.entries({
    consent: "no", facilityId: "bad", angle: "roof", source: "other", turnstileToken: "",
  })) {
    assert.equal((await submit({ [key]: value })).status, 400, key);
  }
  assert.deepEqual(state.tokens, []);
  state.verified = false;
  assert.equal((await submit()).status, 403);
  assert.deepEqual(state.tokens, ["test"]);
  state.verified = true;
  state.pinExists = false;
  assert.equal((await submit()).status, 404);
  assert.deepEqual(state.uploads, []);
  assert.deepEqual(state.inserts, []);
});

test("blank, undersized and corrupt PNGs fail real image inspection before storage", async () => {
  const blank = await submit({}, image(true).png().toBuffer());
  assert.equal(blank.status, 400);
  assert.match((await blank.json()).error, /blank/i);
  assert.equal((await submit({}, image(false, 719).png().toBuffer())).status, 400);
  assert.equal((await submit({}, png.then(bytes => bytes.subarray(0, 8)))).status, 400);
  assert.deepEqual(state.uploads, []);
  assert.deepEqual(state.inserts, []);
});

test("upload stores normalized bytes as pending and a duplicate removes only its new object", async () => {
  const response = await submit({ contributor: reviewer, status: "approved", points: "500" });
  assert.equal(response.status, 201);
  assert.deepEqual(await response.json(), { status: "pending" });
  const [{ path, bytes, options }] = state.uploads;
  const [{ id }] = state.inserts;
  assert.equal(path, id + ".webp");
  assert.equal((await sharp(bytes).metadata()).format, "webp");
  assert.deepEqual(options, { contentType: "image/webp", upsert: false, cacheControl: "0" });
  assert.deepEqual(state.inserts, [{
    id, facility_id: pin, angle: "side", source: "game", contributor: author,
    fingerprint: createHash("sha256").update(bytes).digest("hex"), consent_version: "campus-v1",
  }]);
  assert.equal((await (await list()).json()).points, 0);
  assert.equal((await submit({ angle: "back" })).status, 409);
  assert.equal(state.photos.length, 1);
  assert.notEqual(state.uploads[1].path, path);
  assert.deepEqual(state.removals, [[state.uploads[1].path]]);
});

test("failed storage writes never insert, known insert failures clean up, uncertain writes retain bytes", async () => {
  state.fail = "upload";
  assert.equal((await submit()).status, 503);
  assert.deepEqual(state.inserts, []);
  assert.deepEqual(state.removals, []);
  state.fail = "";
  state.insertError = { code: "P0001" };
  assert.equal((await submit()).status, 429);
  state.insertError = { code: "23503" };
  assert.equal((await submit()).status, 503);
  state.insertError = {};
  assert.equal((await submit()).status, 503);
  assert.deepEqual(state.removals, [[state.uploads[1].path], [state.uploads[2].path]]);
});

test("review requires admin, same origin, a permitted reason and a different contributor", async () => {
  const pending = photo("pending"), own = photo("pending", reviewer);
  state.photos.push(pending, own);
  assert.equal((await review(pending.id, "approve")).status, 403);
  state.admin = true;
  assert.equal((await review(pending.id, "approve", undefined, "https://other.test")).status, 403);
  assert.equal((await review(pending.id, "approve", undefined, origin, false)).status, 400);
  assert.equal((await review(pending.id, "reject", "Other")).status, 400);
  assert.equal((await review(pending.id, "remove", "Duplicate")).status, 409);
  assert.equal((await review(own.id, "approve")).status, 409);
  assert.equal((await review(own.id, "reject", "Duplicate")).status, 409);
  assert.deepEqual(state.photos.map(p => p.status), ["pending", "pending"]);
  assert.deepEqual(state.removals, []);
});

test("approval awards once, removal revokes points and blocks subsequent media reads", async () => {
  const pending = photo("pending");
  state.photos.push(pending, photo("pending", reviewer));
  state.admin = true;
  assert.equal((await review(pending.id, "approve")).status, 200);
  assert.equal(pending.status, "approved");
  assert.equal(pending.reviewed_by, reviewer);
  assert.equal(pending.reason, null);
  assert.equal((await review(pending.id, "approve")).status, 409);
  assert.equal((await review(pending.id, "reject", "Duplicate")).status, 409);
  assert.equal((await (await list()).json()).points, 10);
  assert.deepEqual(state.removals, []);
  assert.equal((await review(pending.id, "remove", "Privacy concern")).status, 200);
  assert.equal(pending.reason, "Privacy concern");
  assert.equal((await review(pending.id, "remove", "Privacy concern")).status, 409);
  assert.equal((await (await list()).json()).points, 0);
  assert.equal((await read(pending.id)).status, 404);
  assert.deepEqual(state.removals, [[pending.id + ".webp"]]);
});

test("rejection deletes only the selected file and cannot be replayed", async () => {
  const pending = photo("pending"), other = photo("pending", null);
  state.photos.push(pending, other);
  state.admin = true;
  assert.equal((await review(pending.id, "reject", "Duplicate")).status, 200);
  assert.equal(pending.status, "rejected");
  assert.equal(pending.reason, "Duplicate");
  assert.equal(other.status, "pending");
  assert.equal((await review(pending.id, "reject", "Duplicate")).status, 409);
  assert.equal((await review(pending.id, "approve")).status, 409);
  assert.deepEqual(state.removals, [[pending.id + ".webp"]]);
});

test("a retired pin stays in the cleanup queue without publishing its image", async () => {
  state.admin = true;
  const row = { ...photo("rejected"), facility_id: null, facilities: null, cleanup_pending: true, reason: "Pin retired" };
  state.photos.push(row);
  const queue = await (await admin).GET(new Request(adminUrl + "?status=cleanup"));
  const [item] = (await queue.json()).photos;
  assert.equal(item.facilityId, null);
  assert.equal(item.facilityName, "Retired pin");
  assert.equal((await read(row.id)).status, 404);
  assert.equal((await review(row.id, "cleanup")).status, 200);
  assert.deepEqual(state.removals, [[row.id + ".webp"]]);
});

test("cleanup cannot target pending or approved images", async () => {
  state.admin = true;
  state.photos.push(photo("pending"), photo("approved"));
  for (const row of state.photos) assert.equal((await review(row.id, "cleanup")).status, 409);
  assert.deepEqual(state.removals, []);
});

test("failed reviews preserve the file, failed cleanup leaves the rejected row inaccessible", async () => {
  const pending = photo("pending", null);
  state.photos.push(pending);
  state.admin = true;
  state.fail = "update";
  assert.equal((await review(pending.id, "reject", "Wrong pin")).status, 503);
  assert.equal(pending.status, "pending");
  assert.deepEqual(state.removals, []);
  state.fail = "remove";
  const response = await review(pending.id, "reject", "Wrong pin");
  assert.equal(response.status, 502);
  const warning = await response.json();
  assert.equal(warning.cleanupPending, true);
  assert.match(warning.error, /cleanup/i);
  assert.equal(pending.status, "rejected");
  assert.equal(pending.reason, "Wrong pin");
  assert.equal((await read(pending.id)).status, 404);
  assert.equal((await review(pending.id, "reject", "Wrong pin")).status, 409);
  assert.deepEqual(state.removals, [[pending.id + ".webp"]]);
  assert.deepEqual(state.downloads, []);
  const queue = async () => (await admin).GET(new Request(adminUrl + "?status=cleanup"));
  assert.equal(pending.cleanup_pending, true);
  assert.equal((await (await queue()).json()).photos[0].id, pending.id);
  state.fail = "";
  state.admin = false;
  assert.equal((await review(pending.id, "cleanup")).status, 403);
  state.admin = true;
  assert.equal((await review(pending.id, "cleanup")).status, 200);
  assert.equal(pending.cleanup_pending, false);
  assert.deepEqual((await (await queue()).json()).photos, []);
  assert.equal((await review(pending.id, "cleanup")).status, 409);
  assert.equal((await read(pending.id)).status, 404);
  assert.deepEqual(state.removals, [[pending.id + ".webp"], [pending.id + ".webp"]]);
});
