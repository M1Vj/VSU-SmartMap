import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import sharp from "sharp";

import {
  maxPhotoInputBytes,
  maxPhotoMultipartBytes,
  maxPhotoOutputBytes,
  preparePhoto,
  sameSite,
  trustedOrigin,
  trustedOrigins,
} from "./campus-photos.ts";
import { DEFAULT_SITE_URL } from "./seo.ts";
import {
  MAX_MULTIPART_BYTES,
  SHARP_IMAGE_INPUT_OPTIONS,
  UploadPolicyError,
  inspectSuggestionImage,
  readBoundedRequestBody,
} from "./uploads/policy.ts";

function detailedCampusRgb(width: number, height: number, seed = 0x12345678, detailAmp = 95) {
  const buf = Buffer.allocUnsafe(width * height * 3);
  let state = seed >>> 0;
  for (let y = 0; y < height; y++) {
    const sky = y < height * 0.42;
    const base = sky ? 215 : 55;
    for (let x = 0; x < width; x++) {
      const win = !sky && ((x >> 6) % 2 === 0) && ((y >> 6) % 2 === 0) ? 70 : 0;
      const i = (y * width + x) * 3;
      state ^= state << 13;
      state ^= state >>> 17;
      state ^= state << 5;
      buf[i] = Math.max(0, Math.min(255, Math.round(base + win + ((((state & 0xff) / 255) - 0.5) * 2 * detailAmp))));
      state ^= state << 13;
      state ^= state >>> 17;
      state ^= state << 5;
      buf[i + 1] = Math.max(0, Math.min(255, Math.round(base + win + ((((state & 0xff) / 255) - 0.5) * 2 * detailAmp))));
      state ^= state << 13;
      state ^= state >>> 17;
      state ^= state << 5;
      buf[i + 2] = Math.max(0, Math.min(255, Math.round((sky ? 235 : 50) + win + ((((state & 0xff) / 255) - 0.5) * 2 * detailAmp))));
    }
  }
  return buf;
}

const detailedJpegPromise = sharp(detailedCampusRgb(3200, 2400, 0x12345678, 95), {
  raw: { width: 3200, height: 2400, channels: 3 },
})
  .blur(1.2)
  .jpeg({ quality: 92 })
  .toBuffer();

test("valid detailed up-to-3MiB JPEG fails unresized suggestion cap yet succeeds with single resize + WebP q80", async () => {
  const input = await detailedJpegPromise;
  assert.ok(input.byteLength > 1024 * 1024 && input.byteLength <= maxPhotoInputBytes);

  // Suggestion upload rules stay intact: unresized WebP q82 > 1 MiB still rejects with 413.
  await assert.rejects(
    inspectSuggestionImage(new File([Uint8Array.from(input)], "campus.jpg", { type: "image/jpeg" })),
    (error: unknown) => error instanceof UploadPolicyError && error.status === 413,
  );

  const prepared = await preparePhoto(
    new File([Uint8Array.from(input)], "campus.jpg", { type: "image/jpeg" }),
  );
  const directSinglePass = await sharp(input, SHARP_IMAGE_INPUT_OPTIONS)
    .rotate()
    .resize(1600, 1600, { fit: "inside", withoutEnlargement: true })
    .webp({ quality: 80 })
    .toBuffer();

  assert.ok(prepared.bytes.byteLength <= maxPhotoOutputBytes);
  assert.deepEqual(prepared.bytes, directSinglePass);
  assert.equal(
    prepared.fingerprint,
    createHash("sha256").update(prepared.bytes).digest("hex"),
  );

  const meta = await sharp(prepared.bytes).metadata();
  assert.equal(meta.format, "webp");
  assert.deepEqual([meta.width, meta.height], [1600, 1200]);

  // Deterministic fingerprint for dedup on repeat input.
  const repeat = await preparePhoto(
    new File([Uint8Array.from(input)], "campus-copy.jpg", { type: "image/jpeg" }),
  );
  assert.equal(repeat.fingerprint, prepared.fingerprint);
});

test("preparePhoto applies EXIF rotation, strips metadata, and never enlarges smaller photos", async () => {
  const small = await sharp({ create: { width: 720, height: 480, channels: 3, background: "white" } })
    .composite([{ input: { create: { width: 240, height: 480, channels: 3, background: "black" } } }])
    .png()
    .toBuffer();
  const smallOut = await preparePhoto(new File([Uint8Array.from(small)], "small.png", { type: "image/png" }));
  const smallMeta = await sharp(smallOut.bytes).metadata();
  assert.deepEqual([smallMeta.width, smallMeta.height], [720, 480]);

  const oriented = await sharp({ create: { width: 2000, height: 1200, channels: 3, background: "white" } })
    .composite([{ input: { create: { width: 800, height: 1200, channels: 3, background: "black" } } }])
    .withMetadata({ orientation: 6, exif: { IFD0: { Make: "TestCamera", Artist: "HiddenAuthor" } } })
    .jpeg()
    .toBuffer();
  const orientedOut = await preparePhoto(
    new File([Uint8Array.from(oriented)], "rotated.jpg", { type: "image/jpeg" }),
  );
  const orientedMeta = await sharp(orientedOut.bytes).metadata();
  assert.equal(orientedMeta.format, "webp");
  assert.deepEqual([orientedMeta.width, orientedMeta.height], [960, 1600]);
  assert.equal(orientedMeta.orientation, undefined);
  assert.equal(orientedMeta.exif, undefined);
});

test("preparePhoto enforces 3 MiB input cap and 768 KiB post-resize output cap", async () => {
  await assert.rejects(
    preparePhoto(new File([new Uint8Array(maxPhotoInputBytes + 1)], "big.jpg", { type: "image/jpeg" })),
    (error: unknown) => error instanceof UploadPolicyError && error.status === 413 && /3 MB/i.test(error.message),
  );

  const noisy = await sharp(detailedCampusRgb(1600, 1600, 0x9e3779b9, 127), {
    raw: { width: 1600, height: 1600, channels: 3 },
  })
    .jpeg({ quality: 96 })
    .toBuffer();
  assert.ok(noisy.byteLength <= maxPhotoInputBytes);

  await assert.rejects(
    preparePhoto(new File([Uint8Array.from(noisy)], "noisy.jpg", { type: "image/jpeg" })),
    (error: unknown) => error instanceof UploadPolicyError && error.status === 413 && /smaller photo/i.test(error.message),
  );
});

test("preparePhoto preserves content, type, alpha, pixel, malformed, and contrast safeguards", async () => {
  // Spoofed MIME non-image bytes
  await assert.rejects(
    preparePhoto(new File([Buffer.from("plain text")], "fake.png", { type: "image/png" })),
    (error: unknown) => error instanceof UploadPolicyError && error.status === 400,
  );

  // Real JPEG disguised as PNG is decoded by content and normalized to WebP
  const realJpeg = await sharp({ create: { width: 720, height: 480, channels: 3, background: "white" } })
    .composite([{ input: { create: { width: 240, height: 480, channels: 3, background: "black" } } }])
    .jpeg()
    .toBuffer();
  const disguised = await preparePhoto(
    new File([Uint8Array.from(realJpeg)], "disguised.png", { type: "image/png" }),
  );
  assert.equal((await sharp(disguised.bytes).metadata()).format, "webp");

  // Unsupported SVG
  const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="800" height="600"><rect width="800" height="600" fill="red"/></svg>');
  await assert.rejects(
    preparePhoto(new File([svg], "vector.svg", { type: "image/svg+xml" })),
    (error: unknown) => error instanceof UploadPolicyError && error.status === 400 && /unsupported/i.test(error.message),
  );

  // Animated WebP
  const frameA = await sharp({ create: { width: 720, height: 480, channels: 3, background: "white" } })
    .composite([{ input: { create: { width: 240, height: 480, channels: 3, background: "black" } } }])
    .png()
    .toBuffer();
  const frameB = await sharp({ create: { width: 720, height: 480, channels: 3, background: "black" } }).png().toBuffer();
  const animatedWebp = await sharp([frameA, frameB], { join: { animated: true } }).webp().toBuffer();
  await assert.rejects(
    preparePhoto(new File([Uint8Array.from(animatedWebp)], "anim.webp", { type: "image/webp" })),
    (error: unknown) => error instanceof UploadPolicyError && error.status === 400 && /animated/i.test(error.message),
  );

  // Oversized dimension / pixel caps
  const tooWide = await sharp({ create: { width: 8193, height: 480, channels: 3, background: "white" } })
    .composite([{ input: { create: { width: 1000, height: 480, channels: 3, background: "black" } } }])
    .png()
    .toBuffer();
  await assert.rejects(
    preparePhoto(new File([Uint8Array.from(tooWide)], "wide.png", { type: "image/png" })),
    (error: unknown) => error instanceof UploadPolicyError && error.status === 400 && /dimensions/i.test(error.message),
  );

  const tooManyPixels = await sharp({ create: { width: 5001, height: 5000, channels: 3, background: "white" } })
    .png()
    .toBuffer();
  await assert.rejects(
    preparePhoto(new File([Uint8Array.from(tooManyPixels)], "pixels.png", { type: "image/png" })),
    (error: unknown) => error instanceof UploadPolicyError && error.status === 400 && /dimensions/i.test(error.message),
  );

  // Truncated JPEG (header valid, body corrupt) must fail with 400 via failOn: "warning"
  const truncatedJpeg = realJpeg.subarray(0, Math.floor(realJpeg.byteLength * 0.6));
  await assert.rejects(
    preparePhoto(new File([Uint8Array.from(truncatedJpeg)], "truncated.jpg", { type: "image/jpeg" })),
    (error: unknown) => error instanceof UploadPolicyError && error.status === 400,
  );

  // Alpha safeguards: fully transparent and nearly-transparent images with hidden RGB contrast are rejected as blank
  for (const alpha of [0, 1]) {
    const raw = Buffer.alloc(720 * 480 * 4);
    for (let y = 0; y < 480; y++) {
      for (let x = 0; x < 720; x++) {
        const i = (y * 720 + x) * 4;
        const v = x < 360 ? 255 : 0;
        raw[i] = v;
        raw[i + 1] = v;
        raw[i + 2] = v;
        raw[i + 3] = alpha;
      }
    }
    const transPng = await sharp(raw, { raw: { width: 720, height: 480, channels: 4 } }).png().toBuffer();
    await assert.rejects(
      preparePhoto(new File([Uint8Array.from(transPng)], `trans-${alpha}.png`, { type: "image/png" })),
      (error: unknown) => error instanceof UploadPolicyError && error.status === 400 && /blank/i.test(error.message),
    );
  }

  // Valid RGBA image with visible contrast and partial alpha succeeds and preserves alpha
  const validRgba = await sharp({
    create: { width: 720, height: 480, channels: 4, background: { r: 20, g: 120, b: 220, alpha: 0.4 } },
  })
    .composite([{ input: { create: { width: 240, height: 480, channels: 4, background: { r: 240, g: 240, b: 240, alpha: 1 } } } }])
    .png()
    .toBuffer();
  const rgbaOut = await preparePhoto(new File([Uint8Array.from(validRgba)], "rgba.png", { type: "image/png" }));
  const rgbaMeta = await sharp(rgbaOut.bytes).metadata();
  assert.equal(rgbaMeta.format, "webp");
  assert.equal(rgbaMeta.hasAlpha, true);
});

test("readBoundedRequestBody enforces custom 3MiB+16KiB limit early on declared and streamed bodies while keeping default suggestion cap", async () => {
  // Declared oversized content-length never pulls from stream
  let pulls = 0;
  const declaredReq = new Request("https://example.test/api/campus-photos", {
    method: "POST",
    headers: { "content-length": String(maxPhotoMultipartBytes + 1) },
    body: new ReadableStream({
      pull(controller) {
        pulls += 1;
        controller.enqueue(new Uint8Array([1]));
        controller.close();
      },
    }, { highWaterMark: 0 }),
    duplex: "half",
  } as RequestInit & { duplex: "half" });
  await assert.rejects(
    readBoundedRequestBody(declaredReq, maxPhotoMultipartBytes, "Choose a smaller file."),
    (error: unknown) => error instanceof UploadPolicyError && error.status === 413 && /smaller file/i.test(error.message),
  );
  assert.equal(pulls, 0);

  // Malformed content-length rejected before body read
  for (const badLength of ["", "   ", "-1", "1.5", "abc"]) {
    const req = new Request("https://example.test/api/campus-photos", {
      method: "POST",
      headers: { "content-length": badLength },
    });
    await assert.rejects(
      readBoundedRequestBody(req, maxPhotoMultipartBytes),
      (error: unknown) => error instanceof UploadPolicyError && error.status === 400,
    );
  }

  // Streamed chunked input without content-length cancels immediately upon exceeding 3MiB+16KiB
  const chunk = new Uint8Array(64 * 1024);
  let streamedPulls = 0;
  let canceled = false;
  const streamedReq = new Request("https://example.test/api/campus-photos", {
    method: "POST",
    body: new ReadableStream({
      pull(controller) {
        streamedPulls += 1;
        if (streamedPulls <= 100) controller.enqueue(chunk);
        else controller.close();
      },
      cancel() {
        canceled = true;
      },
    }, { highWaterMark: 0 }),
    duplex: "half",
  } as RequestInit & { duplex: "half" });
  await assert.rejects(
    readBoundedRequestBody(streamedReq, maxPhotoMultipartBytes, "Choose a smaller file."),
    (error: unknown) => error instanceof UploadPolicyError && error.status === 413,
  );
  assert.equal(canceled, true);
  assert.equal(streamedPulls, Math.floor(maxPhotoMultipartBytes / chunk.byteLength) + 1);

  // Default suggestion bound (MAX_MULTIPART_BYTES) still accepts bodies > 3MiB+16KiB
  const fourMiB = new Uint8Array(4 * 1024 * 1024);
  assert.ok(fourMiB.byteLength > maxPhotoMultipartBytes && fourMiB.byteLength < MAX_MULTIPART_BYTES);
  const suggestionReq = new Request("https://example.test/api/upload-suggestion-image", {
    method: "POST",
    body: fourMiB,
  });
  assert.equal((await readBoundedRequestBody(suggestionReq)).byteLength, fourMiB.byteLength);
});

test("sameSite uses repo canonical origin config behind proxies and blocks forged host/forwarded headers and cross-site requests", () => {
  const prodEnv = { NODE_ENV: "production", NEXT_PUBLIC_SITE_URL: "https://smartmap.m1vj.com" };

  // Reverse proxy internal upstream URL with canonical browser Origin succeeds
  const proxied = new Request("http://127.0.0.1:3000/api/campus-photos", {
    method: "POST",
    headers: { origin: "https://smartmap.m1vj.com", "sec-fetch-site": "same-origin" },
  });
  assert.equal(trustedOrigin(proxied, prodEnv), "https://smartmap.m1vj.com");
  assert.equal(sameSite(proxied, prodEnv), true);

  // Forged Host / X-Forwarded-Host / X-Forwarded-Proto reflected into request.url is blocked
  const forgedHost = new Request("https://evil.test/api/campus-photos", {
    method: "POST",
    headers: {
      origin: "https://evil.test",
      host: "evil.test",
      "x-forwarded-host": "evil.test",
      "x-forwarded-proto": "https",
      forwarded: "host=evil.test;proto=https",
    },
  });
  assert.equal(sameSite(forgedHost, prodEnv), false);

  // Explicit NEXT_PUBLIC_SITE_URL overrides VERCEL_PROJECT_PRODUCTION_URL
  const dualEnv = {
    NODE_ENV: "production",
    NEXT_PUBLIC_SITE_URL: "https://smartmap.m1vj.com",
    VERCEL_PROJECT_PRODUCTION_URL: "vsumap.vercel.app",
  };
  assert.equal(
    sameSite(new Request("http://127.0.0.1:3000/api/campus-photos", {
      method: "POST",
      headers: { origin: "https://vsumap.vercel.app" },
    }), dualEnv),
    false,
  );

  // VERCEL_PROJECT_PRODUCTION_URL works when NEXT_PUBLIC_SITE_URL is absent or retired
  const vercelEnv = {
    NODE_ENV: "production",
    NEXT_PUBLIC_SITE_URL: "https://vsu-map.fc-ssc.online",
    VERCEL_PROJECT_PRODUCTION_URL: "vsumap.vercel.app",
  };
  assert.equal(
    sameSite(new Request("http://127.0.0.1:3000/api/campus-photos", {
      method: "POST",
      headers: { origin: "https://vsumap.vercel.app" },
    }), vercelEnv),
    true,
  );
  assert.equal(
    sameSite(new Request("http://127.0.0.1:3000/api/campus-photos", {
      method: "POST",
      headers: { origin: "https://vsu-map.fc-ssc.online" },
    }), vercelEnv),
    false,
  );

  // Production without explicit env vars fails closed to DEFAULT_SITE_URL (never trusts request.url)
  const bareProd = { NODE_ENV: "production" };
  assert.equal(sameSite(forgedHost, bareProd), false);
  assert.equal(
    sameSite(new Request("http://127.0.0.1:3000/api/campus-photos", {
      method: "POST",
      headers: { origin: DEFAULT_SITE_URL },
    }), bareProd),
    true,
  );

  // Untrusted Sec-Fetch-Site and malformed/downgraded/null/spoofed Origins are blocked
  for (const headers of [
    {},
    { origin: "null" },
    { origin: "https://smartmap.m1vj.com/" },
    { origin: "https://smartmap.m1vj.com/path" },
    { origin: "https://user@smartmap.m1vj.com" },
    { origin: "http://smartmap.m1vj.com" },
    { origin: "https://sub.smartmap.m1vj.com" },
    { origin: "https://smartmap.m1vj.com.evil.test" },
    { origin: "https://smartmap.m1vj.com", "sec-fetch-site": "cross-site" },
    { origin: "https://smartmap.m1vj.com", "sec-fetch-site": "same-site" },
    { origin: "https://smartmap.m1vj.com", "sec-fetch-site": "none" },
  ] as Record<string, string>[]) {
    assert.equal(
      sameSite(new Request("https://smartmap.m1vj.com/api/campus-photos", { method: "POST", headers }), prodEnv),
      false,
      JSON.stringify(headers),
    );
  }

  // Non-production without canonical env vars uses request.url origin and still ignores forwarded headers
  const localEnv = { NODE_ENV: "development" };
  assert.equal(
    sameSite(new Request("http://localhost:3000/api/campus-photos", {
      method: "POST",
      headers: { origin: "http://localhost:3000", "sec-fetch-site": "same-origin" },
    }), localEnv),
    true,
  );
  assert.equal(
    sameSite(new Request("http://localhost:3000/api/campus-photos", {
      method: "POST",
      headers: {
        origin: "https://evil.test",
        "x-forwarded-host": "evil.test",
        "x-forwarded-proto": "https",
      },
    }), localEnv),
    false,
  );
});

test("sameSite allows exact Vercel preview deployment hosts, fails closed without them, and preserves production policy", () => {
  const previewEnv = {
    NODE_ENV: "production",
    VERCEL_ENV: "preview",
    NEXT_PUBLIC_SITE_URL: "https://smartmap.m1vj.com",
    VERCEL_PROJECT_PRODUCTION_URL: "vsumap.vercel.app",
    VERCEL_URL: "vsu-smartmap-abc123-team.vercel.app",
    VERCEL_BRANCH_URL: "https://vsu-smartmap-git-feat-visca-team.vercel.app",
  };
  const upstream = "http://127.0.0.1:3000/api/campus-photos";
  const deployOrigin = "https://vsu-smartmap-abc123-team.vercel.app";
  const branchOrigin = "https://vsu-smartmap-git-feat-visca-team.vercel.app";

  assert.deepEqual(
    trustedOrigins(new Request(upstream, { method: "POST" }), previewEnv),
    [deployOrigin, branchOrigin],
  );

  // Exact HTTPS origins for both VERCEL_URL and VERCEL_BRANCH_URL succeed behind proxy
  for (const allowedOrigin of [deployOrigin, branchOrigin]) {
    assert.equal(
      sameSite(
        new Request(upstream, {
          method: "POST",
          headers: { origin: allowedOrigin, "sec-fetch-site": "same-origin" },
        }),
        previewEnv,
      ),
      true,
      allowedOrigin,
    );
  }

  // Unrelated *.vercel.app, production canonical hosts, HTTP downgrades, spoofs, and cross-site fetches fail
  for (const headers of [
    { origin: "https://smartmap.m1vj.com", "sec-fetch-site": "same-origin" },
    { origin: "https://vsumap.vercel.app", "sec-fetch-site": "same-origin" },
    { origin: "https://unrelated-deploy-999.vercel.app", "sec-fetch-site": "same-origin" },
    { origin: "https://sub.vsu-smartmap-abc123-team.vercel.app", "sec-fetch-site": "same-origin" },
    { origin: "https://vsu-smartmap-abc123-team.vercel.app.evil.test", "sec-fetch-site": "same-origin" },
    { origin: "http://vsu-smartmap-abc123-team.vercel.app", "sec-fetch-site": "same-origin" },
    { origin: "http://vsu-smartmap-git-feat-visca-team.vercel.app", "sec-fetch-site": "same-origin" },
    { origin: `${deployOrigin}/`, "sec-fetch-site": "same-origin" },
    { origin: `${deployOrigin}:8443`, "sec-fetch-site": "same-origin" },
    { origin: deployOrigin, "sec-fetch-site": "cross-site" },
    { origin: branchOrigin, "sec-fetch-site": "cross-site" },
    { origin: deployOrigin, "sec-fetch-site": "same-site" },
    { origin: branchOrigin, "sec-fetch-site": "none" },
  ] as Record<string, string>[]) {
    assert.equal(
      sameSite(new Request(upstream, { method: "POST", headers }), previewEnv),
      false,
      JSON.stringify(headers),
    );
  }

  // Forged Host / X-Forwarded-* / Forwarded headers reflected into request.url never pass in preview
  const forgedPreview = new Request("https://evil.test/api/campus-photos", {
    method: "POST",
    headers: {
      origin: "https://evil.test",
      host: "evil.test",
      "x-forwarded-host": "evil.test",
      "x-forwarded-proto": "https",
      forwarded: "host=evil.test;proto=https",
      "sec-fetch-site": "same-origin",
    },
  });
  assert.equal(sameSite(forgedPreview, previewEnv), false);

  // Deduplication and single-host preview configs
  assert.deepEqual(
    trustedOrigins(new Request(upstream, { method: "POST" }), {
      VERCEL_ENV: "preview",
      VERCEL_URL: "vsu-smartmap-abc123-team.vercel.app",
      VERCEL_BRANCH_URL: "https://VSU-SMARTMAP-ABC123-TEAM.VERCEL.APP",
    }),
    [deployOrigin],
  );
  const branchOnlyEnv = {
    NODE_ENV: "production",
    VERCEL_ENV: "preview",
    VERCEL_URL: "http://not-https.vercel.app",
    VERCEL_BRANCH_URL: "vsu-smartmap-git-feat-visca-team.vercel.app",
  };
  assert.deepEqual(
    trustedOrigins(new Request(upstream, { method: "POST" }), branchOnlyEnv),
    [branchOrigin],
  );
  assert.equal(
    sameSite(
      new Request(upstream, {
        method: "POST",
        headers: { origin: branchOrigin, "sec-fetch-site": "same-origin" },
      }),
      branchOnlyEnv,
    ),
    true,
  );
  assert.equal(
    sameSite(
      new Request(upstream, {
        method: "POST",
        headers: { origin: "http://not-https.vercel.app", "sec-fetch-site": "same-origin" },
      }),
      branchOnlyEnv,
    ),
    false,
  );

  // Preview without trustworthy deployment hosts fails closed (never falls back to canonical or request.url)
  for (const untrustworthyEnv of [
    {
      NODE_ENV: "production",
      VERCEL_ENV: "preview",
      NEXT_PUBLIC_SITE_URL: "https://smartmap.m1vj.com",
      VERCEL_PROJECT_PRODUCTION_URL: "vsumap.vercel.app",
    },
    { NODE_ENV: "development", VERCEL_ENV: "preview" },
    { VERCEL_ENV: "preview", VERCEL_URL: "http://preview.vercel.app" },
    { VERCEL_ENV: "preview", VERCEL_URL: "*.vercel.app", VERCEL_BRANCH_URL: "https://*.vercel.app" },
    { VERCEL_ENV: "preview", VERCEL_URL: "localhost:3000", VERCEL_BRANCH_URL: "127.0.0.1" },
    { VERCEL_ENV: "preview", VERCEL_URL: "preview.vercel.app/path", VERCEL_BRANCH_URL: "user@preview.vercel.app" },
    { VERCEL_ENV: "preview", VERCEL_URL: "vsu-map.fc-ssc.online" },
  ] as Record<string, string | undefined>[]) {
    const req = new Request("https://smartmap.m1vj.com/api/campus-photos", {
      method: "POST",
      headers: { origin: "https://smartmap.m1vj.com", "sec-fetch-site": "same-origin" },
    });
    assert.deepEqual(trustedOrigins(req, untrustworthyEnv), [], JSON.stringify(untrustworthyEnv));
    assert.equal(trustedOrigin(req, untrustworthyEnv), null, JSON.stringify(untrustworthyEnv));
    assert.equal(sameSite(req, untrustworthyEnv), false, JSON.stringify(untrustworthyEnv));
  }

  // Production / non-preview keeps canonical policy and rejects VERCEL_URL / VERCEL_BRANCH_URL
  const vercelProdEnv = {
    NODE_ENV: "production",
    VERCEL_ENV: "production",
    NEXT_PUBLIC_SITE_URL: "https://smartmap.m1vj.com",
    VERCEL_PROJECT_PRODUCTION_URL: "vsumap.vercel.app",
    VERCEL_URL: "vsu-smartmap-abc123-team.vercel.app",
    VERCEL_BRANCH_URL: "vsu-smartmap-git-main-team.vercel.app",
  };
  assert.deepEqual(
    trustedOrigins(new Request(upstream, { method: "POST" }), vercelProdEnv),
    ["https://smartmap.m1vj.com"],
  );
  assert.equal(
    sameSite(
      new Request(upstream, {
        method: "POST",
        headers: { origin: "https://smartmap.m1vj.com", "sec-fetch-site": "same-origin" },
      }),
      vercelProdEnv,
    ),
    true,
  );
  for (const nonCanonical of [
    "https://vsu-smartmap-abc123-team.vercel.app",
    "https://vsu-smartmap-git-main-team.vercel.app",
    "https://vsumap.vercel.app",
  ]) {
    assert.equal(
      sameSite(
        new Request(upstream, {
          method: "POST",
          headers: { origin: nonCanonical, "sec-fetch-site": "same-origin" },
        }),
        vercelProdEnv,
      ),
      false,
      nonCanonical,
    );
  }
});
