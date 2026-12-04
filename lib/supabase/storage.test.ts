import assert from "node:assert/strict";
import test, { mock } from "node:test";

let removedCalls: Array<{ bucket: string; paths: string[] }> = [];
let uploadCalls: Array<{
  bucket: string;
  path: string;
  options: Record<string, unknown> | undefined;
}> = [];
let removeError: { message: string } | null = null;

function createMockStorageClient() {
  return {
    storage: {
      from(bucket: string) {
        return {
          async upload(path: string, _file: unknown, options?: Record<string, unknown>) {
            uploadCalls.push({ bucket, path, options });
            return { error: null };
          },
          getPublicUrl(path: string) {
            return {
              data: {
                publicUrl: `https://abc123.supabase.co/storage/v1/object/public/${bucket}/${path}`,
              },
            };
          },
          async remove(paths: string[]) {
            removedCalls.push({ bucket, paths });
            return { error: removeError };
          },
        };
      },
    },
  };
}

mock.module("./server-client", {
  namedExports: {
    async getSupabaseServerClient() {
      return createMockStorageClient();
    },
    getSupabaseServiceRoleClient() {
      return createMockStorageClient();
    },
  },
});

const storageModule = import("./storage.ts");

const originalSupabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;

test.beforeEach(() => {
  removedCalls = [];
  uploadCalls = [];
  removeError = null;
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://abc123.supabase.co";
});

test.after(() => {
  if (originalSupabaseUrl === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL;
  else process.env.NEXT_PUBLIC_SUPABASE_URL = originalSupabaseUrl;
});

test("deleteImage extracts relative path from full Supabase public URL with query string and hash", async () => {
  const { deleteImage } = await storageModule;
  const result = await deleteImage(
    "https://abc123.supabase.co/storage/v1/object/public/smartmap-bucket/fac-1/hero/123-my%20photo.webp?t=1700000#section",
    true,
  );

  assert.equal(result.error, null);
  assert.deepEqual(result.data, { success: true });
  assert.deepEqual(removedCalls, [
    { bucket: "smartmap-bucket", paths: ["fac-1/hero/123-my photo.webp"] },
  ]);
});

test("deleteImage extracts relative path from root-relative public storage URL, bucket-prefixed path, and plain relative path", async () => {
  const { deleteImage } = await storageModule;

  for (const [input, expected] of [
    ["/storage/v1/object/public/smartmap-bucket/fac-1/hero/img.webp?t=99", "fac-1/hero/img.webp"],
    ["smartmap-bucket/fac-2/rooms/r-1/room.webp?v=2", "fac-2/rooms/r-1/room.webp"],
    ["fac-3/hero/plain.webp", "fac-3/hero/plain.webp"],
  ] as const) {
    removedCalls = [];
    const result = await deleteImage(input, true);
    assert.equal(result.error, null, `Expected ${input} to succeed`);
    assert.deepEqual(removedCalls, [{ bucket: "smartmap-bucket", paths: [expected] }]);
  }
});

test("deleteImage rejects traversal, malformed URI encoding, wrong bucket, and external URLs without calling storage", async () => {
  const { deleteImage, extractRelativeStoragePath } = await storageModule;

  for (const invalid of [
    "",
    "   ",
    "https://evil.example.com/storage/v1/object/public/smartmap-bucket/fac-1/hero.webp",
    "https://otherproject.supabase.co/storage/v1/object/public/smartmap-bucket/fac-1/hero.webp",
    "https://abc123.supabase.co/storage/v1/object/public/other-bucket/fac-1/hero.webp",
    "https://abc123.supabase.co/storage/v1/object/public/smartmap-bucket/fac-1/../secret.webp",
    "https://abc123.supabase.co/storage/v1/object/public/smartmap-bucket/fac-1/%2e%2e/secret.webp",
    "https://abc123.supabase.co/storage/v1/object/public/smartmap-bucket/%E0%A4%A.webp",
    "//evil.com/storage/v1/object/public/smartmap-bucket/a.webp",
    "/other/path/image.webp",
    "../secret.webp",
    "fac-1/../../secret.webp",
    "javascript:alert(1)",
    "data:image/webp;base64,AAAA",
  ]) {
    assert.equal(
      extractRelativeStoragePath(invalid),
      null,
      `Expected extractRelativeStoragePath(${JSON.stringify(invalid)}) to return null`,
    );
    const result = await deleteImage(invalid, true);
    assert.equal(result.data, null);
    assert.ok(result.error);
  }

  assert.equal(removedCalls.length, 0);
});

test("sanitizeStorageFilename strips traversal, separators, .. runs, and control chars", async () => {
  const { sanitizeStorageFilename } = await storageModule;

  assert.equal(sanitizeStorageFilename("hero photo.webp"), "hero-photo.webp");
  assert.equal(sanitizeStorageFilename("../../etc/passwd.webp"), "passwd.webp");
  assert.equal(sanitizeStorageFilename("C:\\Users\\admin\\..\\evil.webp"), "evil.webp");
  assert.equal(sanitizeStorageFilename("nested/dir/room..pic.webp"), "room.pic.webp");
  assert.equal(sanitizeStorageFilename("bad\x00\r\nname?.webp"), "bad-name-.webp");
  assert.equal(sanitizeStorageFilename(".."), "image.webp");
  assert.equal(sanitizeStorageFilename("../../../"), "image.webp");
  assert.equal(sanitizeStorageFilename("   "), "image.webp");

  for (const sample of [
    "../../etc/passwd.webp",
    "C:\\Users\\admin\\..\\evil.webp",
    "a..b..c.webp",
    "\x00\x1f../x",
    "normal_file-1.webp",
  ]) {
    const out = sanitizeStorageFilename(sample);
    assert.match(out, /^[a-zA-Z0-9._-]+$/);
    assert.equal(out.includes(".."), false);
    assert.equal(out.includes("/"), false);
    assert.equal(out.includes("\\"), false);
  }
});

test("uploadFacilityHero and uploadRoomImage sanitize filenames and pass explicit image/webp contentType", async () => {
  const { uploadFacilityHero, uploadRoomImage } = await storageModule;
  const webpBlob = new Blob([new Uint8Array([0x52, 0x49, 0x46, 0x46])], {
    type: "image/webp",
  });

  const hero = await uploadFacilityHero(
    "fac-1",
    webpBlob,
    "../../evil/dir\\my..hero\x00.webp",
    true,
  );
  assert.equal(hero.error, null);
  assert.ok(hero.data?.path);
  assert.match(hero.data.path, /^fac-1\/hero\/\d+-my\.hero-\.webp$/);
  assert.equal(hero.data.path.includes(".."), false);

  const room = await uploadRoomImage(
    "fac-1",
    "room-2",
    webpBlob,
    "../secret/room photo.webp",
    true,
  );
  assert.equal(room.error, null);
  assert.ok(room.data?.path);
  assert.match(room.data.path, /^fac-1\/rooms\/room-2\/\d+-room-photo\.webp$/);
  assert.equal(room.data.path.includes(".."), false);

  assert.equal(uploadCalls.length, 2);
  assert.deepEqual(uploadCalls[0]?.options, {
    contentType: "image/webp",
    upsert: true,
  });
  assert.deepEqual(uploadCalls[1]?.options, {
    contentType: "image/webp",
    upsert: true,
  });
});
