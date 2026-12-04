#!/usr/bin/env node

import { createHash, randomUUID } from "node:crypto";
import { mkdir, open, readFile, unlink } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";

import { createClient } from "@supabase/supabase-js";

const MAX_BYTES = 5 * 1024 * 1024;
const INVENTORY_PAGE_SIZE = 200;
const STORAGE_LIST_PAGE_SIZE = 100;
const MAX_STORAGE_LIST_DEPTH = 8;
const LEGACY_BUCKET = "smartmap-bucket";
const PRIVATE_BUCKET = "bug-report-screenshots";
const LEGACY_PREFIX = "bug-reports";
const MIGRATION_CLAIM_LEASE_SECONDS = 900;
const CONTROL_CHAR_PATTERN = /[\u0000-\u001f\u007f]/;
const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}";
const UUID_PATTERN = new RegExp(`^${UUID}$`, "i");
const UUID_WEBP_FILENAME = new RegExp(`^(${UUID})\\.webp$`, "i");
const SAFE_LEGACY_WEBP_FILENAME = /^[a-z0-9][a-z0-9._-]*\.webp$/i;
const DIRECT_PRIVATE_PATH = new RegExp(`^(${UUID})/(${UUID})\\.webp$`, "i");
const SHA256_PATTERN = /^[0-9a-f]{64}$/;
const STORAGE_OBJECT_URL_PREFIX = /^\/storage\/v1\/object\/(?:public|authenticated|sign)\/([^/]+)\/(.+)$/;

function deterministicUuid(seed) {
  const hex = createHash("sha256").update(seed).digest("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

function isAllowedProtocol(value, project) {
  if (value.protocol === "https:" && project.protocol === "https:") return true;
  if (
    value.protocol === "http:" &&
    project.protocol === "http:" &&
    (project.hostname === "127.0.0.1" || project.hostname === "localhost")
  ) {
    return true;
  }
  return false;
}

function hasUnsafePathSegments(objectPath) {
  if (
    !objectPath ||
    CONTROL_CHAR_PATTERN.test(objectPath) ||
    objectPath.includes("\\") ||
    objectPath.includes("..") ||
    objectPath.includes("//")
  ) {
    return true;
  }
  const segments = objectPath.split("/");
  return segments.some((segment) => segment === "" || segment === "." || segment === "..");
}

export function normalizeProjectOrigin(projectUrl) {
  if (typeof projectUrl !== "string" || !projectUrl.trim()) {
    throw new Error("Invalid Supabase project URL.");
  }
  let parsed;
  try {
    parsed = new URL(projectUrl);
  } catch {
    throw new Error("Invalid Supabase project URL.");
  }
  const isHttps = parsed.protocol === "https:";
  const isLocalHttp =
    parsed.protocol === "http:" &&
    (parsed.hostname === "127.0.0.1" || parsed.hostname === "localhost");
  if (!isHttps && !isLocalHttp) {
    throw new Error("Invalid Supabase project URL.");
  }
  return parsed.origin;
}

function isValidProjectOrigin(origin) {
  if (typeof origin !== "string" || !origin) return false;
  try {
    return normalizeProjectOrigin(origin) === origin;
  } catch {
    return false;
  }
}

function sourceKey(bucket, objectPath) {
  return `${bucket}:${objectPath}`;
}

function destinationKey(projectOrigin, reportId, destinationPath) {
  return `${projectOrigin}\0${reportId.toLowerCase()}\0${destinationPath.toLowerCase()}`;
}

function receiptKey({ projectOrigin, reportId, sourceBucket, sourcePath, destinationPath }) {
  return `${projectOrigin}\0${reportId.toLowerCase()}\0${sourceBucket}\0${sourcePath}\0${destinationPath.toLowerCase()}`;
}

function normalizeReceipt(entry) {
  const normalized = {
    projectOrigin: normalizeProjectOrigin(entry.projectOrigin),
    reportId: entry.reportId.toLowerCase(),
    sourceBucket: entry.sourceBucket,
    sourcePath: entry.sourcePath,
    destinationPath: entry.destinationPath.toLowerCase(),
    sha256: entry.sha256.toLowerCase(),
    byteLength: entry.byteLength,
    verifiedAt: entry.verifiedAt,
  };
  if (typeof entry.retiredAt === "string") {
    normalized.retiredAt = entry.retiredAt;
  }
  return normalized;
}

export function isValidReceipt(entry, expectedProjectOrigin) {
  if (!entry || typeof entry !== "object" || Array.isArray(entry)) return false;
  if (!isValidProjectOrigin(entry.projectOrigin)) return false;
  if (
    expectedProjectOrigin !== undefined &&
    entry.projectOrigin !== expectedProjectOrigin
  ) {
    return false;
  }
  if (typeof entry.reportId !== "string" || !UUID_PATTERN.test(entry.reportId)) return false;
  if (entry.sourceBucket !== LEGACY_BUCKET && entry.sourceBucket !== PRIVATE_BUCKET) return false;
  if (typeof entry.sourcePath !== "string" || hasUnsafePathSegments(entry.sourcePath)) return false;
  if (
    typeof entry.destinationPath !== "string" ||
    !DIRECT_PRIVATE_PATH.test(entry.destinationPath) ||
    !entry.destinationPath.toLowerCase().startsWith(`${entry.reportId.toLowerCase()}/`)
  ) {
    return false;
  }
  if (typeof entry.sha256 !== "string" || !SHA256_PATTERN.test(entry.sha256.toLowerCase())) {
    return false;
  }
  if (
    !Number.isInteger(entry.byteLength) ||
    entry.byteLength < 1 ||
    entry.byteLength > MAX_BYTES
  ) {
    return false;
  }
  if (typeof entry.verifiedAt !== "string" || Number.isNaN(Date.parse(entry.verifiedAt))) {
    return false;
  }
  if (
    entry.retiredAt !== undefined &&
    (typeof entry.retiredAt !== "string" || Number.isNaN(Date.parse(entry.retiredAt)))
  ) {
    return false;
  }
  return true;
}

export function createMemoryReceiptStore(initialReceipts = [], options = {}) {
  const byKey = new Map();
  const bySource = new Map();
  const byDestination = new Map();
  const seenOrigins = new Set();

  function indexReceipt(entry) {
    if (!isValidReceipt(entry)) {
      throw new Error("Invalid verified-copy receipt.");
    }
    const normalized = normalizeReceipt(entry);
    seenOrigins.add(normalized.projectOrigin);
    const key = receiptKey(normalized);
    byKey.set(key, normalized);
    const sKey = sourceKey(normalized.sourceBucket, normalized.sourcePath);
    let sourceReceipts = bySource.get(sKey);
    if (!sourceReceipts) {
      sourceReceipts = new Map();
      bySource.set(sKey, sourceReceipts);
    }
    sourceReceipts.set(key, normalized);

    const dKey = destinationKey(
      normalized.projectOrigin,
      normalized.reportId,
      normalized.destinationPath,
    );
    let destinationReceipts = byDestination.get(dKey);
    if (!destinationReceipts) {
      destinationReceipts = new Map();
      byDestination.set(dKey, destinationReceipts);
    }
    destinationReceipts.set(key, normalized);
  }

  for (const entry of initialReceipts) {
    indexReceipt(entry);
  }

  return {
    durable: Boolean(options?.durable),
    async assertProjectOrigin(projectOrigin) {
      const normalizedOrigin = normalizeProjectOrigin(projectOrigin);
      for (const origin of seenOrigins) {
        if (origin !== normalizedOrigin) {
          throw new Error(
            "Receipt store contains entries bound to a different Supabase project origin.",
          );
        }
      }
    },
    async get(query) {
      if (
        !query ||
        typeof query.projectOrigin !== "string" ||
        typeof query.reportId !== "string"
      ) {
        return null;
      }
      const found = byKey.get(receiptKey(query));
      if (!found || found.projectOrigin !== query.projectOrigin) return null;
      return { ...found };
    },
    async set(entry) {
      indexReceipt(entry);
    },
    async findBySource(sourceBucket, sourcePath, projectOrigin) {
      if (typeof projectOrigin !== "string" || !isValidProjectOrigin(projectOrigin)) {
        return [];
      }
      const sourceReceipts = bySource.get(sourceKey(sourceBucket, sourcePath));
      if (!sourceReceipts) return [];
      const matches = [];
      for (const entry of sourceReceipts.values()) {
        if (entry.projectOrigin === projectOrigin) {
          matches.push({ ...entry });
        }
      }
      return matches;
    },
    async findByDestination(reportId, destinationPath, projectOrigin) {
      if (
        typeof reportId !== "string" ||
        typeof destinationPath !== "string" ||
        typeof projectOrigin !== "string" ||
        !isValidProjectOrigin(projectOrigin)
      ) {
        return [];
      }
      const destinationReceipts = byDestination.get(
        destinationKey(projectOrigin, reportId, destinationPath),
      );
      if (!destinationReceipts) return [];
      const matches = [];
      for (const entry of destinationReceipts.values()) {
        if (entry.projectOrigin === projectOrigin) {
          matches.push({ ...entry });
        }
      }
      return matches;
    },
  };
}

export function createFileWriteFence(lockPath) {
  if (typeof lockPath !== "string" || !lockPath.trim()) {
    throw new Error("Write fence lock path is required.");
  }

  return {
    lockPath,
    async acquire(metadata = {}) {
      await mkdir(path.dirname(lockPath), { recursive: true });
      let handle;
      try {
        handle = await open(lockPath, "wx", 0o600);
      } catch (error) {
        if (error && typeof error === "object" && error.code === "EEXIST") {
          throw new Error(
            `Bug screenshot migration write fence is already held (${lockPath}). Another execute run may be active or require inspection before resuming.`,
          );
        }
        throw error;
      }

      try {
        const lockRecord = {
          pid: process.pid,
          acquiredAt: new Date().toISOString(),
          ...metadata,
        };
        await handle.writeFile(`${JSON.stringify(lockRecord)}\n`, "utf8");
        await handle.sync();
      } catch (writeError) {
        try {
          await handle.close();
        } catch {
          // Best-effort cleanup on lock initialization failure.
        }
        try {
          await unlink(lockPath);
        } catch {
          // Best-effort cleanup on lock initialization failure.
        }
        throw writeError;
      }
      await handle.close();

      let released = false;
      return async function release() {
        if (released) return;
        released = true;
        try {
          await unlink(lockPath);
        } catch (error) {
          if (!error || typeof error !== "object" || error.code !== "ENOENT") {
            throw error;
          }
        }
      };
    },
  };
}

export function createFileReceiptStore(filePath) {
  if (typeof filePath !== "string" || !filePath.trim()) {
    throw new Error("Receipt file path is required.");
  }

  let loaded = false;
  const memory = createMemoryReceiptStore();
  const writeFence = createFileWriteFence(`${filePath}.lock`);

  async function ensureLoaded() {
    if (loaded) return;
    try {
      const raw = await readFile(filePath, "utf8");
      const lines = raw.split(/\r?\n/);
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed) continue;
        let parsed;
        try {
          parsed = JSON.parse(trimmed);
        } catch {
          throw new Error(`Corrupt receipt entry in ${filePath}.`);
        }
        if (!isValidReceipt(parsed)) {
          throw new Error(`Invalid receipt schema in ${filePath}.`);
        }
        await memory.set(parsed);
      }
    } catch (error) {
      if (error && typeof error === "object" && error.code === "ENOENT") {
        loaded = true;
        return;
      }
      throw error;
    }
    loaded = true;
  }

  return {
    durable: true,
    writeFence,
    async assertProjectOrigin(projectOrigin) {
      await ensureLoaded();
      return memory.assertProjectOrigin(projectOrigin);
    },
    async get(query) {
      await ensureLoaded();
      return memory.get(query);
    },
    async set(entry) {
      await ensureLoaded();
      if (!isValidReceipt(entry)) {
        throw new Error("Invalid verified-copy receipt.");
      }
      const normalized = normalizeReceipt(entry);
      await mkdir(path.dirname(filePath), { recursive: true });
      const handle = await open(filePath, "a", 0o600);
      try {
        await handle.writeFile(`${JSON.stringify(normalized)}\n`, "utf8");
        await handle.sync();
      } finally {
        await handle.close();
      }
      await memory.set(normalized);
    },
    async findBySource(sourceBucket, sourcePath, projectOrigin) {
      await ensureLoaded();
      return memory.findBySource(sourceBucket, sourcePath, projectOrigin);
    },
    async findByDestination(reportId, destinationPath, projectOrigin) {
      await ensureLoaded();
      return memory.findByDestination(reportId, destinationPath, projectOrigin);
    },
  };
}

export function extractLegacySourceRef(rawUrl, projectUrl) {
  if (typeof rawUrl !== "string" || CONTROL_CHAR_PATTERN.test(rawUrl)) {
    return null;
  }
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;

  let bucket = LEGACY_BUCKET;
  let rawObjectPath = null;

  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed) || trimmed.startsWith("//")) {
    try {
      const value = new URL(trimmed);
      const project = new URL(projectUrl);
      if (!isAllowedProtocol(value, project) || value.origin !== project.origin) {
        return null;
      }
      const match = STORAGE_OBJECT_URL_PREFIX.exec(value.pathname);
      if (!match) return null;
      bucket = match[1];
      rawObjectPath = match[2];
    } catch {
      return null;
    }
  } else {
    if (trimmed.startsWith("/") || trimmed.includes("//")) {
      return null;
    }
    rawObjectPath = trimmed.split(/[?#]/, 1)[0];
  }

  if (bucket !== LEGACY_BUCKET || !rawObjectPath) return null;

  let objectPath = rawObjectPath;
  if (rawObjectPath.includes("%")) {
    try {
      objectPath = decodeURIComponent(rawObjectPath);
    } catch {
      return null;
    }
  }

  if (hasUnsafePathSegments(objectPath)) return null;
  return { bucket: LEGACY_BUCKET, objectPath };
}

export function parseLegacyBugScreenshotUrl(rawUrl, projectUrl, reportId) {
  if (
    typeof rawUrl !== "string" ||
    typeof reportId !== "string" ||
    !UUID_PATTERN.test(reportId) ||
    CONTROL_CHAR_PATTERN.test(rawUrl) ||
    rawUrl.includes("%") ||
    rawUrl.includes("\\") ||
    rawUrl.includes("..")
  ) {
    return null;
  }

  const normalizedReportId = reportId.toLowerCase();
  let bucket = LEGACY_BUCKET;
  let objectPath = null;

  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(rawUrl) || rawUrl.startsWith("//")) {
    try {
      const value = new URL(rawUrl);
      const project = new URL(projectUrl);
      if (
        !isAllowedProtocol(value, project) ||
        value.origin !== project.origin ||
        value.username ||
        value.password ||
        value.search ||
        value.hash
      ) {
        return null;
      }

      const prefix = "/storage/v1/object/public/";
      if (!value.pathname.startsWith(prefix)) return null;
      const storagePath = value.pathname.slice(prefix.length);
      const slash = storagePath.indexOf("/");
      if (slash < 1) return null;
      bucket = storagePath.slice(0, slash);
      objectPath = storagePath.slice(slash + 1);
    } catch {
      return null;
    }
  } else {
    if (
      rawUrl.startsWith("/") ||
      rawUrl.includes("?") ||
      rawUrl.includes("#") ||
      rawUrl.includes("//")
    ) {
      return null;
    }
    objectPath = rawUrl;
  }

  if (hasUnsafePathSegments(objectPath)) return null;
  const segments = objectPath.split("/");

  if (bucket === LEGACY_BUCKET) {
    if (segments.length !== 3) return null;
    const [rootSegment, folderSegment, fileSegment] = segments;
    if (rootSegment !== LEGACY_PREFIX) return null;
    if (folderSegment.toLowerCase() !== normalizedReportId) return null;

    const uuidMatch = UUID_WEBP_FILENAME.exec(fileSegment);
    if (uuidMatch) {
      return {
        bucket,
        objectPath,
        destinationPath: `${normalizedReportId}/${uuidMatch[1].toLowerCase()}.webp`,
      };
    }

    if (SAFE_LEGACY_WEBP_FILENAME.test(fileSegment)) {
      return {
        bucket,
        objectPath,
        destinationPath: `${normalizedReportId}/${deterministicUuid(objectPath)}.webp`,
      };
    }

    return null;
  }

  if (bucket === PRIVATE_BUCKET) {
    const directMatch = DIRECT_PRIVATE_PATH.exec(objectPath);
    if (directMatch && directMatch[1].toLowerCase() === normalizedReportId) {
      return {
        bucket,
        objectPath,
        destinationPath: `${normalizedReportId}/${directMatch[2].toLowerCase()}.webp`,
      };
    }
  }

  return null;
}

function digest(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

function isMissingObjectError(error) {
  return Boolean(
    error && (
      error.status === 404 ||
      error.statusCode === 404 ||
      error.statusCode === "404" ||
      error.code?.toLowerCase() === "not_found" ||
      error.message?.toLowerCase().includes("not found")
    ),
  );
}

function isAlreadyExistsError(error) {
  return Boolean(
    error && (
      error.status === 409 ||
      error.statusCode === 409 ||
      error.statusCode === "409" ||
      error.message?.toLowerCase().includes("already exists") ||
      error.message?.toLowerCase().includes("duplicate")
    ),
  );
}

async function readObjectDetailed(client, bucket, objectPath) {
  const { data, error } = await client.storage.from(bucket).download(objectPath);
  if (error) {
    if (isMissingObjectError(error)) {
      return { status: "missing" };
    }
    return { status: "error", error };
  }
  if (!data) {
    return { status: "error", error: new Error("Missing object payload.") };
  }
  const bytes = Buffer.from(await data.arrayBuffer());
  if (bytes.length < 1 || bytes.length > MAX_BYTES) {
    return { status: "invalid" };
  }
  return {
    status: "ok",
    bytes,
    hash: digest(bytes),
    contentType: data.type || "image/webp",
  };
}

async function verifyDestinationMatchesReceipt(client, receipt, expectedProjectOrigin) {
  if (!isValidReceipt(receipt, expectedProjectOrigin)) return false;
  const destRead = await readObjectDetailed(client, PRIVATE_BUCKET, receipt.destinationPath);
  return (
    destRead.status === "ok" &&
    destRead.bytes.length === receipt.byteLength &&
    destRead.hash === receipt.sha256
  );
}

async function ensureVerifiedCopy({
  client,
  projectOrigin,
  reportId,
  source,
  existingObjectPath,
  receiptStore,
}) {
  const normalizedReportId = reportId.toLowerCase();
  const receiptQuery = {
    projectOrigin,
    reportId: normalizedReportId,
    sourceBucket: source.bucket,
    sourcePath: source.objectPath,
    destinationPath: source.destinationPath,
  };
  const alreadyPrivate =
    source.bucket === PRIVATE_BUCKET && source.objectPath === source.destinationPath;

  const sourceRead = await readObjectDetailed(client, source.bucket, source.objectPath);

  if (sourceRead.status === "ok") {
    if (alreadyPrivate) {
      const receipt = normalizeReceipt({
        ...receiptQuery,
        sha256: sourceRead.hash,
        byteLength: sourceRead.bytes.length,
        verifiedAt: new Date().toISOString(),
      });
      await receiptStore.set(receipt);
      return { ok: true, receipt, sourceAlreadyMissing: false };
    }

    let destinationExisted = false;
    if (existingObjectPath === source.destinationPath) {
      const existingDest = await readObjectDetailed(
        client,
        PRIVATE_BUCKET,
        source.destinationPath,
      );
      if (existingDest.status === "ok") {
        if (
          existingDest.bytes.length !== sourceRead.bytes.length ||
          existingDest.hash !== sourceRead.hash
        ) {
          return { ok: false, reason: "unverified_resume" };
        }
        const receipt = normalizeReceipt({
          ...receiptQuery,
          sha256: sourceRead.hash,
          byteLength: sourceRead.bytes.length,
          verifiedAt: new Date().toISOString(),
        });
        await receiptStore.set(receipt);
        return { ok: true, receipt, sourceAlreadyMissing: false };
      }
      if (existingDest.status === "invalid") {
        return { ok: false, reason: "unverified_resume" };
      }
      if (existingDest.status === "error") {
        return { ok: false, reason: "retry" };
      }
    }

    const { error: uploadError } = await client.storage.from(PRIVATE_BUCKET).upload(
      source.destinationPath,
      sourceRead.bytes,
      {
        upsert: false,
        contentType: sourceRead.contentType,
        cacheControl: "3600",
      },
    );

    if (uploadError) {
      if (isAlreadyExistsError(uploadError)) {
        destinationExisted = true;
      } else {
        return { ok: false, reason: "retry" };
      }
    }

    const copied = await readObjectDetailed(client, PRIVATE_BUCKET, source.destinationPath);
    if (
      copied.status !== "ok" ||
      copied.bytes.length !== sourceRead.bytes.length ||
      copied.hash !== sourceRead.hash
    ) {
      return {
        ok: false,
        reason: destinationExisted ? "unverified_resume" : "retry",
      };
    }

    const receipt = normalizeReceipt({
      ...receiptQuery,
      sha256: sourceRead.hash,
      byteLength: sourceRead.bytes.length,
      verifiedAt: new Date().toISOString(),
    });
    await receiptStore.set(receipt);
    return { ok: true, receipt, sourceAlreadyMissing: false };
  }

  if (sourceRead.status === "missing") {
    const receipt = await receiptStore.get(receiptQuery);
    if (receipt && isValidReceipt(receipt, projectOrigin)) {
      const matches = await verifyDestinationMatchesReceipt(client, receipt, projectOrigin);
      if (matches) {
        return { ok: true, receipt, sourceAlreadyMissing: true };
      }
      return { ok: false, reason: "unverified_resume" };
    }

    if (existingObjectPath === source.destinationPath) {
      return { ok: false, reason: "unverified_resume" };
    }

    const destRead = await readObjectDetailed(client, PRIVATE_BUCKET, source.destinationPath);
    if (destRead.status === "ok" || destRead.status === "invalid") {
      return { ok: false, reason: "unverified_resume" };
    }
    return { ok: false, reason: "retry" };
  }

  return { ok: false, reason: "retry" };
}

async function inventoryBugReports(client) {
  const rows = [];
  for (let from = 0; ; from += INVENTORY_PAGE_SIZE) {
    const { data, error } = await client
      .from("bug_reports")
      .select("id,screenshot_url,screenshot_object_path,screenshot_migration_claim_token")
      .order("id", { ascending: true })
      .range(from, from + INVENTORY_PAGE_SIZE - 1);
    if (error || !Array.isArray(data)) {
      throw new Error("Unable to inventory legacy bug report screenshots.");
    }
    rows.push(...data);
    if (data.length < INVENTORY_PAGE_SIZE) return rows;
  }
}

async function claimBugScreenshotMigration(
  client,
  bugId,
  claimToken,
  leaseSeconds = MIGRATION_CLAIM_LEASE_SECONDS,
) {
  if (typeof client?.rpc !== "function") {
    return { claimed: false, reason: "rpc_unavailable" };
  }
  const { data, error } = await client.rpc("claim_bug_screenshot_migration", {
    p_bug_id: bugId,
    p_claim_token: claimToken,
    p_lease_seconds: leaseSeconds,
  });
  if (error || data !== true) {
    return { claimed: false, reason: error ? "rpc_error" : "held" };
  }
  return { claimed: true };
}

async function releaseBugScreenshotMigration(client, bugId, claimToken) {
  if (typeof client?.rpc !== "function") return false;
  try {
    const { data, error } = await client.rpc("release_bug_screenshot_migration", {
      p_bug_id: bugId,
      p_claim_token: claimToken,
    });
    return !error && data === true;
  } catch {
    return false;
  }
}

function countLiveUnresolvedRows(rows) {
  let count = 0;
  for (const row of rows) {
    if (row && row.screenshot_url !== null && row.screenshot_url !== undefined) {
      count += 1;
    }
  }
  return count;
}

async function inventoryStorageObjects(client, bucket, rootPrefix = "") {
  const objects = new Set();
  const visitedPrefixes = new Set();

  async function walk(prefix, depth) {
    if (depth > MAX_STORAGE_LIST_DEPTH) {
      throw new Error(`Storage inventory exceeded maximum depth for ${bucket}.`);
    }
    if (visitedPrefixes.has(prefix)) return;
    visitedPrefixes.add(prefix);

    for (let offset = 0; ; offset += STORAGE_LIST_PAGE_SIZE) {
      const { data, error } = await client.storage.from(bucket).list(prefix, {
        limit: STORAGE_LIST_PAGE_SIZE,
        offset,
        sortBy: { column: "name", order: "asc" },
      });
      if (error || !Array.isArray(data)) {
        throw new Error(`Unable to inventory storage objects for ${bucket}.`);
      }

      for (const entry of data) {
        if (
          !entry ||
          typeof entry.name !== "string" ||
          !entry.name ||
          entry.name === "." ||
          entry.name === ".."
        ) {
          continue;
        }
        const fullPath = prefix ? `${prefix}/${entry.name}` : entry.name;
        const isFile = entry.id != null || entry.metadata != null;
        if (isFile) {
          objects.add(fullPath);
        } else {
          await walk(fullPath, depth + 1);
        }
      }

      if (data.length < STORAGE_LIST_PAGE_SIZE) break;
    }
  }

  await walk(rootPrefix, 0);
  return objects;
}

async function setBugScreenshotObjectPath(client, id, originalUrl, destinationPath, claimToken) {
  const { error, count } = await client
    .from("bug_reports")
    .update({ screenshot_object_path: destinationPath }, { count: "exact" })
    .eq("id", id)
    .eq("screenshot_url", originalUrl)
    .eq("screenshot_migration_claim_token", claimToken)
    .is("screenshot_object_path", null);
  return !error && count === 1;
}

async function clearBugLegacyUrl(client, id, originalUrl, destinationPath, claimToken) {
  const { error, count } = await client
    .from("bug_reports")
    .update({ screenshot_url: null }, { count: "exact" })
    .eq("id", id)
    .eq("screenshot_url", originalUrl)
    .eq("screenshot_object_path", destinationPath)
    .eq("screenshot_migration_claim_token", claimToken);
  return !error && count === 1;
}

function rowReferencesSource(row, projectUrl, sourceBucket, sourcePath) {
  if (!row || typeof row.screenshot_url !== "string" || !row.screenshot_url) {
    return false;
  }
  const legacyRef = extractLegacySourceRef(row.screenshot_url, projectUrl);
  if (
    legacyRef &&
    legacyRef.bucket === sourceBucket &&
    legacyRef.objectPath === sourcePath
  ) {
    return true;
  }
  if (typeof row.id === "string") {
    const parsed = parseLegacyBugScreenshotUrl(row.screenshot_url, projectUrl, row.id);
    if (parsed && parsed.bucket === sourceBucket && parsed.objectPath === sourcePath) {
      return true;
    }
  }
  return false;
}

async function hasOtherLiveSourceReference({
  client,
  projectUrl,
  excludeReportId,
  sourceBucket,
  sourcePath,
}) {
  const liveRows = await inventoryBugReports(client);
  const normalizedExclude = excludeReportId ? excludeReportId.toLowerCase() : null;
  for (const liveRow of liveRows) {
    if (
      normalizedExclude &&
      typeof liveRow.id === "string" &&
      liveRow.id.toLowerCase() === normalizedExclude
    ) {
      continue;
    }
    if (rowReferencesSource(liveRow, projectUrl, sourceBucket, sourcePath)) {
      return { liveRows, hasOtherReference: true };
    }
  }
  return { liveRows, hasOtherReference: false };
}

/**
 * Shared retirement gate used by BOTH normal candidate retirement and resumed
 * orphan/leftover retirement. Binds every public-object deletion to:
 * 1) Live DB row state matching expectedRowState (and active shared row claimToken when provided)
 * 2) Live paginated cross-row check proving zero other rows reference sourcePath
 * 3) Current public source bytes + current private destination bytes + durable
 *    project-bound receipt triple-match (or verified 404 + live private match)
 * 4) Storage deletion strictly after checks 1-3 succeed.
 *
 * @param {{
 *   client: any;
 *   projectUrl?: string;
 *   projectOrigin: string;
 *   receipt: any;
 *   sourceBucket: string;
 *   sourcePath: string;
 *   destinationPath: string;
 *   reportId: string;
 *   claimToken?: string;
 *   expectedRowState: { screenshotObjectPath: string; screenshotUrl: string | null };
 *   receiptStore: any;
 * }} options
 */
export async function verifyAndRetireLegacySource({
  client,
  projectUrl,
  projectOrigin,
  receipt,
  sourceBucket,
  sourcePath,
  destinationPath,
  reportId,
  claimToken,
  expectedRowState,
  receiptStore,
}) {
  const normalizedProjectOrigin = normalizeProjectOrigin(projectOrigin ?? projectUrl);
  const effectiveProjectUrl = projectUrl ?? normalizedProjectOrigin;
  const normalizedReportId = typeof reportId === "string" ? reportId.toLowerCase() : "";
  const normalizedDestinationPath =
    typeof destinationPath === "string" ? destinationPath.toLowerCase() : "";

  if (
    !UUID_PATTERN.test(normalizedReportId) ||
    (claimToken !== undefined && (typeof claimToken !== "string" || !UUID_PATTERN.test(claimToken))) ||
    !expectedRowState ||
    expectedRowState.screenshotObjectPath !== destinationPath ||
    !receipt ||
    !isValidReceipt(receipt, normalizedProjectOrigin)
  ) {
    return { outcome: "quarantined", reason: "invalid_retirement_inputs" };
  }

  // Step 1 & Step 2: Re-fetch live bug_reports rows and prove both target row
  // stability (including shared DB claim ownership) and zero other rows referencing sourcePath.
  const { liveRows, hasOtherReference } = await hasOtherLiveSourceReference({
    client,
    projectUrl: effectiveProjectUrl,
    excludeReportId: normalizedReportId,
    sourceBucket,
    sourcePath,
  });

  const liveTargetRow = liveRows.find(
    (r) => typeof r.id === "string" && r.id.toLowerCase() === normalizedReportId,
  );
  if (
    claimToken !== undefined &&
    (!liveTargetRow || liveTargetRow.screenshot_migration_claim_token !== claimToken)
  ) {
    return { outcome: "contention", reason: "claim_lost" };
  }
  const targetRowMatches = Boolean(
    liveTargetRow &&
      liveTargetRow.screenshot_object_path === expectedRowState.screenshotObjectPath &&
      (expectedRowState.screenshotUrl === null
        ? !liveTargetRow.screenshot_url
        : liveTargetRow.screenshot_url === expectedRowState.screenshotUrl),
  );
  if (!targetRowMatches) {
    return { outcome: "quarantined", reason: "row_drifted" };
  }

  if (hasOtherReference) {
    return { outcome: "ambiguous", reason: "other_row_reference" };
  }

  // Step 3: Re-verify durable project-bound receipt and bind to CURRENT public
  // source bytes + CURRENT private destination bytes.
  const persistedReceipt = await receiptStore.get({
    projectOrigin: normalizedProjectOrigin,
    reportId: normalizedReportId,
    sourceBucket,
    sourcePath,
    destinationPath,
  });
  if (
    !persistedReceipt ||
    !isValidReceipt(persistedReceipt, normalizedProjectOrigin) ||
    persistedReceipt.reportId !== normalizedReportId ||
    persistedReceipt.sourceBucket !== sourceBucket ||
    persistedReceipt.sourcePath !== sourcePath ||
    persistedReceipt.destinationPath !== normalizedDestinationPath ||
    persistedReceipt.sha256 !== receipt.sha256 ||
    persistedReceipt.byteLength !== receipt.byteLength
  ) {
    return { outcome: "unverified_resume", reason: "receipt_mismatch" };
  }

  const currentPublic = await readObjectDetailed(client, sourceBucket, sourcePath);
  if (currentPublic.status === "error") {
    return { outcome: "retry", reason: "public_read_error" };
  }

  if (currentPublic.status === "missing") {
    const currentPrivate = await readObjectDetailed(client, PRIVATE_BUCKET, destinationPath);
    if (currentPrivate.status === "error") {
      return { outcome: "retry", reason: "private_read_error" };
    }
    if (
      currentPrivate.status !== "ok" ||
      currentPrivate.bytes.length !== persistedReceipt.byteLength ||
      currentPrivate.hash !== persistedReceipt.sha256
    ) {
      return { outcome: "quarantined", reason: "private_bytes_mismatch" };
    }
    return { outcome: "already_missing", receipt: persistedReceipt };
  }

  if (currentPublic.status !== "ok") {
    return { outcome: "quarantined", reason: "public_bytes_invalid" };
  }

  const currentPrivate = await readObjectDetailed(client, PRIVATE_BUCKET, destinationPath);
  if (currentPrivate.status === "error") {
    return { outcome: "retry", reason: "private_read_error" };
  }
  if (currentPrivate.status !== "ok") {
    return { outcome: "quarantined", reason: "private_bytes_mismatch" };
  }

  const publicMatchesReceipt =
    currentPublic.bytes.length === persistedReceipt.byteLength &&
    currentPublic.hash === persistedReceipt.sha256;
  const privateMatchesReceipt =
    currentPrivate.bytes.length === persistedReceipt.byteLength &&
    currentPrivate.hash === persistedReceipt.sha256;
  const publicMatchesPrivate = currentPublic.hash === currentPrivate.hash;

  if (!publicMatchesReceipt || !privateMatchesReceipt || !publicMatchesPrivate) {
    return { outcome: "quarantined", reason: "bytes_mismatch" };
  }

  // Step 4: Only when Steps 1-3 ALL pass, retire the public legacy object.
  const { error: removeError } = await client.storage
    .from(sourceBucket)
    .remove([sourcePath]);
  if (removeError) {
    if (isMissingObjectError(removeError)) {
      return { outcome: "already_missing", receipt: persistedReceipt };
    }
    return { outcome: "retry", reason: "remove_error" };
  }

  return { outcome: "retired", receipt: persistedReceipt };
}

async function verifyPrivateRetention({
  client,
  projectOrigin,
  rows,
  verifiedRunReceiptsByReportId,
  receiptStore,
}) {
  let verifiedPrivateRows = 0;
  let verifiedMigratedRows = 0;
  let unverifiedPrivateRows = 0;
  const seenRunReportIds = new Set();

  for (const row of rows) {
    if (!row || !row.screenshot_object_path) continue;
    const normalizedReportId =
      typeof row.id === "string" ? row.id.toLowerCase() : null;
    const hasOwnedPrivatePath =
      Boolean(normalizedReportId) &&
      UUID_PATTERN.test(normalizedReportId) &&
      typeof row.screenshot_object_path === "string" &&
      DIRECT_PRIVATE_PATH.test(row.screenshot_object_path) &&
      row.screenshot_object_path.toLowerCase().startsWith(`${normalizedReportId}/`);

    if (!hasOwnedPrivatePath) {
      unverifiedPrivateRows += 1;
      continue;
    }

    const destRead = await readObjectDetailed(
      client,
      PRIVATE_BUCKET,
      row.screenshot_object_path,
    );
    if (destRead.status !== "ok") {
      unverifiedPrivateRows += 1;
      continue;
    }

    const runReceipt = verifiedRunReceiptsByReportId.get(normalizedReportId);
    const persistedReceipts =
      typeof receiptStore?.findByDestination === "function"
        ? await receiptStore.findByDestination(
            normalizedReportId,
            row.screenshot_object_path,
            projectOrigin,
          )
        : [];
    const validPersistedReceipts = persistedReceipts.filter((entry) =>
      isValidReceipt(entry, projectOrigin),
    );
    if (validPersistedReceipts.length > 0) {
      const allPersistedMatch = validPersistedReceipts.every(
        (entry) =>
          destRead.bytes.length === entry.byteLength &&
          destRead.hash === entry.sha256,
      );
      if (!allPersistedMatch) {
        if (runReceipt) {
          seenRunReportIds.add(normalizedReportId);
        }
        unverifiedPrivateRows += 1;
        continue;
      }
    }

    if (runReceipt) {
      seenRunReportIds.add(normalizedReportId);
      const matchesReceipt =
        !row.screenshot_url &&
        row.screenshot_object_path.toLowerCase() === runReceipt.destinationPath &&
        destRead.bytes.length === runReceipt.byteLength &&
        destRead.hash === runReceipt.sha256;
      if (!matchesReceipt) {
        unverifiedPrivateRows += 1;
        continue;
      }
      verifiedPrivateRows += 1;
      verifiedMigratedRows += 1;
    } else {
      verifiedPrivateRows += 1;
    }
  }

  for (const reportId of verifiedRunReceiptsByReportId.keys()) {
    if (!seenRunReportIds.has(reportId)) {
      unverifiedPrivateRows += 1;
    }
  }

  return {
    verifiedMigratedRows,
    verifiedPrivateRows,
    unverifiedPrivateRows,
    unverifiedRows: unverifiedPrivateRows,
  };
}

/**
 * @param {{
 *   client: any;
 *   projectUrl: string;
 *   execute?: boolean;
 *   logger?: Console;
 *   receiptStore?: any;
 *   writeFence?: { acquire: (metadata?: Record<string, unknown>) => Promise<() => Promise<void>> };
 * }} options
 */
export async function runBugScreenshotMigration({
  client,
  projectUrl,
  execute = false,
  logger = console,
  receiptStore,
  writeFence,
}) {
  const projectOrigin = normalizeProjectOrigin(projectUrl);
  let releaseWriteFence = null;

  if (execute) {
    if (
      !receiptStore ||
      receiptStore.durable !== true ||
      typeof receiptStore.get !== "function" ||
      typeof receiptStore.set !== "function" ||
      typeof receiptStore.findBySource !== "function"
    ) {
      throw new Error("--execute requires a durable --receipt-file <path>.");
    }

    const effectiveWriteFence = writeFence ?? receiptStore.writeFence ?? null;
    if (!effectiveWriteFence || typeof effectiveWriteFence.acquire !== "function") {
      throw new Error(
        "--execute requires a controlled write fence (use createFileReceiptStore or provide writeFence).",
      );
    }

    releaseWriteFence = await effectiveWriteFence.acquire({ projectOrigin });
  }

  try {
    const effectiveReceiptStore = receiptStore ?? createMemoryReceiptStore();
    if (typeof effectiveReceiptStore.assertProjectOrigin === "function") {
      await effectiveReceiptStore.assertProjectOrigin(projectOrigin);
    }

    const [reportRows, legacyObjects, privateObjects] = await Promise.all([
      inventoryBugReports(client),
      inventoryStorageObjects(client, LEGACY_BUCKET, LEGACY_PREFIX),
      inventoryStorageObjects(client, PRIVATE_BUCKET, ""),
    ]);

    const rowsById = new Map();
    const sourceReferences = new Map();
    const parsedCandidates = [];
    const accountedRemainingLegacyPaths = new Set();
    let alreadyPrivate = 0;
    let invalidScreenshotUrls = 0;
    let quarantined = 0;

    function addSourceReference(sKey, reportId) {
      let refs = sourceReferences.get(sKey);
      if (!refs) {
        refs = new Set();
        sourceReferences.set(sKey, refs);
      }
      refs.add(reportId);
    }

    for (const row of reportRows) {
      if (typeof row.id === "string") {
        rowsById.set(row.id.toLowerCase(), row);
      }

      if (!row.screenshot_url) {
        if (row.screenshot_object_path) alreadyPrivate += 1;
        continue;
      }

      const legacyRef = extractLegacySourceRef(row.screenshot_url, projectUrl);
      if (legacyRef) {
        addSourceReference(sourceKey(legacyRef.bucket, legacyRef.objectPath), row.id);
      }

      const source = parseLegacyBugScreenshotUrl(row.screenshot_url, projectUrl, row.id);
      if (!source) {
        invalidScreenshotUrls += 1;
        quarantined += 1;
        if (legacyRef && legacyRef.bucket === LEGACY_BUCKET) {
          accountedRemainingLegacyPaths.add(legacyRef.objectPath);
        }
        continue;
      }

      if (source.bucket === LEGACY_BUCKET) {
        addSourceReference(sourceKey(source.bucket, source.objectPath), row.id);
      }

      if (
        row.screenshot_object_path &&
        row.screenshot_object_path !== source.destinationPath
      ) {
        quarantined += 1;
        if (source.bucket === LEGACY_BUCKET) {
          accountedRemainingLegacyPaths.add(source.objectPath);
        }
        continue;
      }

      parsedCandidates.push({ row, source });
    }

    const ambiguousSourceKeys = new Set();
    for (const [sKey, refs] of sourceReferences.entries()) {
      if (refs.size > 1) {
        ambiguousSourceKeys.add(sKey);
      }
    }

    const candidates = [];
    for (const candidate of parsedCandidates) {
      const sKey = sourceKey(candidate.source.bucket, candidate.source.objectPath);
      if (ambiguousSourceKeys.has(sKey)) {
        if (candidate.source.bucket === LEGACY_BUCKET) {
          accountedRemainingLegacyPaths.add(candidate.source.objectPath);
        }
        continue;
      }
      candidates.push(candidate);
    }

    // Reconcile legacy storage objects against DB rows and durable project-bound receipts.
    const leftoverVerifiedRetirements = [];
    let unreconciledLegacyObjects = 0;
    for (const objectPath of legacyObjects) {
      const sKey = sourceKey(LEGACY_BUCKET, objectPath);
      if (sourceReferences.has(sKey)) continue;

      const receipts =
        typeof effectiveReceiptStore.findBySource === "function"
          ? await effectiveReceiptStore.findBySource(LEGACY_BUCKET, objectPath, projectOrigin)
          : [];
      const matchingReceipt = receipts.find((receipt) => {
        if (!isValidReceipt(receipt, projectOrigin)) return false;
        const matchedRow = rowsById.get(receipt.reportId.toLowerCase());
        return Boolean(
          matchedRow &&
            !matchedRow.screenshot_url &&
            matchedRow.screenshot_object_path === receipt.destinationPath,
        );
      });

      if (matchingReceipt) {
        leftoverVerifiedRetirements.push({
          sKey,
          source: {
            bucket: LEGACY_BUCKET,
            objectPath,
            destinationPath: matchingReceipt.destinationPath,
          },
          receipt: matchingReceipt,
        });
      } else {
        unreconciledLegacyObjects += 1;
        accountedRemainingLegacyPaths.add(objectPath);
      }
    }

    let ambiguousReferences = ambiguousSourceKeys.size;
    let unverifiedResume = 0;
    let contention = 0;
    let retry = 0;
    let migrated = 0;
    let retiredSources = 0;
    let pendingLeftoverRetirements = leftoverVerifiedRetirements.length;
    let remainingLegacyObjects = legacyObjects.size;
    let liveUnresolvedRows = countLiveUnresolvedRows(reportRows);
    let latestTotalRows = reportRows.length;
    let latestPrivateObjectsCount = privateObjects.size;
    let retentionVerification = {
      verifiedMigratedRows: 0,
      verifiedPrivateRows: 0,
      unverifiedPrivateRows: 0,
      unverifiedRows: 0,
    };

    const buildResult = () => {
      const publicPrefixEmpty = remainingLegacyObjects === 0;
      const unresolved = {
        quarantined,
        ambiguousReferences,
        unreconciledLegacyObjects,
        unverifiedResume,
        contention,
        retry,
        liveUnresolvedRows,
        total:
          quarantined +
          ambiguousReferences +
          unreconciledLegacyObjects +
          unverifiedResume +
          contention +
          retry +
          liveUnresolvedRows,
      };
      const complete =
        unresolved.total === 0 &&
        liveUnresolvedRows === 0 &&
        remainingLegacyObjects === 0 &&
        retentionVerification.unverifiedRows === 0 &&
        migrated === candidates.length &&
        pendingLeftoverRetirements === 0;

      return {
        execute,
        complete,
        candidates: candidates.length,
        migrated,
        retiredSources,
        alreadyPrivate,
        invalidScreenshotUrls,
        quarantined,
        ambiguousReferences,
        unreconciledLegacyObjects,
        remainingLegacyObjects,
        publicPrefixEmpty,
        verifiedPrivateRows: retentionVerification.verifiedPrivateRows,
        unverifiedPrivateRows: retentionVerification.unverifiedPrivateRows,
        contention,
        liveUnresolvedRows,
        retry,
        inventory: {
          totalRows: latestTotalRows,
          legacyObjects: legacyObjects.size,
          privateObjects: latestPrivateObjectsCount,
        },
        inventoryEvidence: {
          scope: "public_prefix_inventory_only",
          publicPrefixEmpty,
          remainingLegacyObjects,
          totalRows: latestTotalRows,
          privateObjects: latestPrivateObjectsCount,
        },
        retentionVerification,
        unresolved,
      };
    };

    const verifiedRunReceiptsByReportId = new Map();

    if (!execute) {
      retentionVerification = await verifyPrivateRetention({
        client,
        projectOrigin,
        rows: reportRows,
        verifiedRunReceiptsByReportId,
        receiptStore: effectiveReceiptStore,
      });
      const result = buildResult();
      logger.info("Bug screenshot migration dry-run counts", result);
      return result;
    }

    // Crash-safe execution order per candidate under BOTH the local exclusive
    // write fence AND the shared Postgres row-scoped claim lease:
    // 0) Acquire shared Postgres row-scoped claim (claim_bug_screenshot_migration).
    // 1) Copy + SHA-256 verify + persist fsynced project-bound receipt.
    // 2) Set screenshot_object_path (bound to claimToken) while preserving screenshot_url.
    // 3) Run shared verifyAndRetireLegacySource gate (live row state + claimToken,
    //    live cross-row references, current public bytes == current private bytes == receipt)
    //    and retire the public legacy object BEFORE clearing screenshot_url.
    // 4) Clear screenshot_url (bound to claimToken) strictly AFTER public retirement
    //    succeeds (or verified 404 with live private match) and record retiredAt in receipt.
    // 5) Release the shared Postgres row-scoped claim in finally.
    for (const { row, source } of candidates) {
      const claimToken = randomUUID();
      let claimed = false;
      try {
        const claimResult = await claimBugScreenshotMigration(
          client,
          row.id,
          claimToken,
          MIGRATION_CLAIM_LEASE_SECONDS,
        );
        if (!claimResult.claimed) {
          contention += 1;
          if (source.bucket === LEGACY_BUCKET) {
            accountedRemainingLegacyPaths.add(source.objectPath);
          }
          continue;
        }
        claimed = true;

        const sKey = sourceKey(source.bucket, source.objectPath);
        const copyResult = await ensureVerifiedCopy({
          client,
          projectOrigin,
          reportId: row.id,
          source,
          existingObjectPath: row.screenshot_object_path,
          receiptStore: effectiveReceiptStore,
        });
        if (!copyResult.ok) {
          if (copyResult.reason === "unverified_resume") {
            unverifiedResume += 1;
          } else {
            retry += 1;
          }
          if (source.bucket === LEGACY_BUCKET) {
            accountedRemainingLegacyPaths.add(source.objectPath);
          }
          continue;
        }

        if (!row.screenshot_object_path) {
          const pathUpdated = await setBugScreenshotObjectPath(
            client,
            row.id,
            row.screenshot_url,
            source.destinationPath,
            claimToken,
          );
          if (!pathUpdated) {
            retry += 1;
            if (source.bucket === LEGACY_BUCKET) {
              accountedRemainingLegacyPaths.add(source.objectPath);
            }
            continue;
          }
        }

        const sourceIsDestination =
          source.bucket === PRIVATE_BUCKET && source.objectPath === source.destinationPath;

        if (!sourceIsDestination) {
          const retireResult = await verifyAndRetireLegacySource({
            client,
            projectUrl,
            projectOrigin,
            receipt: copyResult.receipt,
            sourceBucket: source.bucket,
            sourcePath: source.objectPath,
            destinationPath: source.destinationPath,
            reportId: row.id,
            claimToken,
            expectedRowState: {
              screenshotObjectPath: source.destinationPath,
              screenshotUrl: row.screenshot_url,
            },
            receiptStore: effectiveReceiptStore,
          });

          if (retireResult.outcome === "contention") {
            contention += 1;
            if (source.bucket === LEGACY_BUCKET) {
              accountedRemainingLegacyPaths.add(source.objectPath);
            }
            continue;
          }
          if (retireResult.outcome === "ambiguous") {
            if (!ambiguousSourceKeys.has(sKey)) {
              ambiguousSourceKeys.add(sKey);
              ambiguousReferences += 1;
            }
            if (source.bucket === LEGACY_BUCKET) {
              accountedRemainingLegacyPaths.add(source.objectPath);
            }
            continue;
          }
          if (retireResult.outcome === "quarantined") {
            quarantined += 1;
            if (source.bucket === LEGACY_BUCKET) {
              accountedRemainingLegacyPaths.add(source.objectPath);
            }
            continue;
          }
          if (retireResult.outcome === "unverified_resume") {
            unverifiedResume += 1;
            if (source.bucket === LEGACY_BUCKET) {
              accountedRemainingLegacyPaths.add(source.objectPath);
            }
            continue;
          }
          if (retireResult.outcome === "retry") {
            retry += 1;
            if (source.bucket === LEGACY_BUCKET) {
              accountedRemainingLegacyPaths.add(source.objectPath);
            }
            continue;
          }
          if (retireResult.outcome === "retired") {
            retiredSources += 1;
          }
        } else {
          const stillVerified = await verifyDestinationMatchesReceipt(
            client,
            copyResult.receipt,
            projectOrigin,
          );
          if (!stillVerified) {
            unverifiedResume += 1;
            continue;
          }
        }

        const urlCleared = await clearBugLegacyUrl(
          client,
          row.id,
          row.screenshot_url,
          source.destinationPath,
          claimToken,
        );
        if (!urlCleared) {
          retry += 1;
          continue;
        }

        const retiredReceipt = normalizeReceipt({
          ...copyResult.receipt,
          retiredAt: new Date().toISOString(),
        });
        await effectiveReceiptStore.set(retiredReceipt);
        verifiedRunReceiptsByReportId.set(row.id.toLowerCase(), retiredReceipt);
        migrated += 1;
      } catch {
        retry += 1;
        if (source.bucket === LEGACY_BUCKET) {
          accountedRemainingLegacyPaths.add(source.objectPath);
        }
      } finally {
        if (claimed) {
          await releaseBugScreenshotMigration(client, row.id, claimToken);
        }
      }
    }

    // Retire leftover legacy objects through the EXACT SAME shared row-scoped
    // claim and shared retirement gate.
    for (const item of leftoverVerifiedRetirements) {
      const claimToken = randomUUID();
      let claimed = false;
      try {
        const claimResult = await claimBugScreenshotMigration(
          client,
          item.receipt.reportId,
          claimToken,
          MIGRATION_CLAIM_LEASE_SECONDS,
        );
        if (!claimResult.claimed) {
          contention += 1;
          accountedRemainingLegacyPaths.add(item.source.objectPath);
          continue;
        }
        claimed = true;

        const retireResult = await verifyAndRetireLegacySource({
          client,
          projectUrl,
          projectOrigin,
          receipt: item.receipt,
          sourceBucket: item.source.bucket,
          sourcePath: item.source.objectPath,
          destinationPath: item.source.destinationPath,
          reportId: item.receipt.reportId,
          claimToken,
          expectedRowState: {
            screenshotObjectPath: item.receipt.destinationPath,
            screenshotUrl: null,
          },
          receiptStore: effectiveReceiptStore,
        });

        if (retireResult.outcome === "contention") {
          contention += 1;
          accountedRemainingLegacyPaths.add(item.source.objectPath);
          continue;
        }
        if (retireResult.outcome === "ambiguous") {
          if (!ambiguousSourceKeys.has(item.sKey)) {
            ambiguousSourceKeys.add(item.sKey);
            ambiguousReferences += 1;
          }
          accountedRemainingLegacyPaths.add(item.source.objectPath);
          continue;
        }
        if (retireResult.outcome === "quarantined") {
          quarantined += 1;
          accountedRemainingLegacyPaths.add(item.source.objectPath);
          continue;
        }
        if (retireResult.outcome === "unverified_resume") {
          unverifiedResume += 1;
          accountedRemainingLegacyPaths.add(item.source.objectPath);
          continue;
        }
        if (retireResult.outcome === "retry") {
          retry += 1;
          accountedRemainingLegacyPaths.add(item.source.objectPath);
          continue;
        }

        const retiredReceipt = normalizeReceipt({
          ...retireResult.receipt,
          retiredAt: new Date().toISOString(),
        });
        await effectiveReceiptStore.set(retiredReceipt);
        verifiedRunReceiptsByReportId.set(item.receipt.reportId.toLowerCase(), retiredReceipt);
        if (retireResult.outcome === "retired") {
          retiredSources += 1;
        }
        pendingLeftoverRetirements -= 1;
      } catch {
        retry += 1;
        accountedRemainingLegacyPaths.add(item.source.objectPath);
      } finally {
        if (claimed) {
          await releaseBugScreenshotMigration(client, item.receipt.reportId, claimToken);
        }
      }
    }

    // Step 5: Re-inventory ALL live bug_reports rows, re-list public source
    // prefix (inventory evidence only), and verify live private retention
    // against persisted project-bound receipts before declaring completion.
    const [postRunRows, postRunLegacyObjects, postRunPrivateObjects] = await Promise.all([
      inventoryBugReports(client),
      inventoryStorageObjects(client, LEGACY_BUCKET, LEGACY_PREFIX),
      inventoryStorageObjects(client, PRIVATE_BUCKET, ""),
    ]);
    latestTotalRows = postRunRows.length;
    latestPrivateObjectsCount = postRunPrivateObjects.size;
    remainingLegacyObjects = postRunLegacyObjects.size;
    liveUnresolvedRows = countLiveUnresolvedRows(postRunRows);
    for (const objectPath of postRunLegacyObjects) {
      if (!accountedRemainingLegacyPaths.has(objectPath)) {
        unreconciledLegacyObjects += 1;
      }
    }

    retentionVerification = await verifyPrivateRetention({
      client,
      projectOrigin,
      rows: postRunRows,
      verifiedRunReceiptsByReportId,
      receiptStore: effectiveReceiptStore,
    });

    const result = buildResult();
    logger.info("Bug screenshot migration execute counts", result);
    return result;
  } finally {
    if (releaseWriteFence) {
      await releaseWriteFence();
    }
  }
}

export function parseCliArgs(args) {
  let execute = false;
  let receiptFile = null;

  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (arg === "--execute") {
      execute = true;
    } else if (arg.startsWith("--receipt-file=")) {
      const value = arg.slice("--receipt-file=".length).trim();
      if (!value) {
        throw new Error(
          "Usage: node tools/migrations/migrate-bug-screenshots.mjs [--execute --receipt-file <path>]",
        );
      }
      receiptFile = value;
    } else if (arg === "--receipt-file") {
      const value = args[i + 1]?.trim();
      if (!value || value.startsWith("--")) {
        throw new Error(
          "Usage: node tools/migrations/migrate-bug-screenshots.mjs [--execute --receipt-file <path>]",
        );
      }
      receiptFile = value;
      i += 1;
    } else {
      throw new Error(
        "Usage: node tools/migrations/migrate-bug-screenshots.mjs [--execute --receipt-file <path>]",
      );
    }
  }

  return { execute, receiptFile };
}

/**
 * @param {string[]} [argv]
 * @param {Record<string, string | undefined>} [env]
 * @param {Console} [logger]
 * @param {typeof createClient} [clientFactory]
 */
export async function runCli(
  argv = process.argv.slice(2),
  env = process.env,
  logger = console,
  clientFactory = createClient,
) {
  const { execute, receiptFile } = parseCliArgs(argv);
  if (execute && !receiptFile) {
    logger.error("--execute requires a durable --receipt-file <path>.");
    return { exitCode: 1, result: null };
  }

  const projectUrl = env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = env.SUPABASE_SERVICE_ROLE_KEY;
  if (!projectUrl || !serviceRoleKey) {
    throw new Error("Required Supabase environment variables are unavailable.");
  }

  const client = clientFactory(projectUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const receiptStore = receiptFile
    ? createFileReceiptStore(receiptFile)
    : createMemoryReceiptStore();
  const result = await runBugScreenshotMigration({
    client,
    projectUrl,
    execute,
    logger,
    receiptStore,
  });

  return {
    exitCode: execute && !result.complete ? 1 : 0,
    result,
  };
}

async function main() {
  const { exitCode } = await runCli();
  if (exitCode !== 0) {
    process.exitCode = exitCode;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : "Bug screenshot migration failed.");
    process.exitCode = 1;
  });
}
