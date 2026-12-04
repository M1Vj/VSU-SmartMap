#!/usr/bin/env node

import { createHash } from "node:crypto";
import { pathToFileURL } from "node:url";

import { createClient } from "@supabase/supabase-js";

const MAX_BYTES = 5 * 1024 * 1024;
const INVENTORY_PAGE_SIZE = 200;
const LEGACY_BUCKET = "smartmap-bucket";
const PRIVATE_BUCKET = "bug-report-screenshots";
const CONTROL_CHAR_PATTERN = /[\u0000-\u001f\u007f]/;
const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}";
const UUID_PATTERN = new RegExp(`^${UUID}$`, "i");
const DIRECT_PRIVATE_PATH = new RegExp(`^(${UUID})/(${UUID})\\.webp$`, "i");
const PREFIXED_UUID_WEBP = new RegExp(`^bug-reports/(${UUID})/(${UUID})\\.webp$`, "i");
const PREFIXED_LEGACY_WEBP = /^bug-reports\/(?=[0-9a-f-]*[0-9a-f])[0-9a-f-]+\/([^/]+)\.webp$/i;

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

  if (!objectPath || objectPath.includes("//")) return null;
  const segments = objectPath.split("/");
  if (segments.some((segment) => segment === "" || segment === "." || segment === "..")) {
    return null;
  }

  if (bucket === LEGACY_BUCKET) {
    const exactMatch = PREFIXED_UUID_WEBP.exec(objectPath);
    if (exactMatch && exactMatch[1].toLowerCase() === normalizedReportId) {
      return {
        bucket,
        objectPath,
        destinationPath: `${normalizedReportId}/${exactMatch[2].toLowerCase()}.webp`,
      };
    }
    if (PREFIXED_LEGACY_WEBP.test(objectPath)) {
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
      error.code?.toLowerCase() === "not_found" ||
      error.message?.toLowerCase().includes("not found")
    ),
  );
}

async function readObject(client, bucket, objectPath) {
  const { data, error } = await client.storage.from(bucket).download(objectPath);
  if (error || !data) return null;
  const bytes = Buffer.from(await data.arrayBuffer());
  if (bytes.length < 1 || bytes.length > MAX_BYTES) return null;
  return {
    bytes,
    hash: digest(bytes),
    contentType: data.type || "image/webp",
  };
}

async function verifiedTransfer(client, source) {
  const original = await readObject(client, source.bucket, source.objectPath);
  if (!original) return false;

  const alreadyPrivate =
    source.bucket === PRIVATE_BUCKET && source.objectPath === source.destinationPath;
  if (!alreadyPrivate) {
    const { error: uploadError } = await client.storage.from(PRIVATE_BUCKET).upload(
      source.destinationPath,
      original.bytes,
      {
        upsert: false,
        contentType: original.contentType,
        cacheControl: "3600",
      },
    );
    // Allow idempotent continuation if the exact bytes already exist at destinationPath,
    // verified strictly via readback hash comparison below.
    if (uploadError && !uploadError.message?.toLowerCase().includes("already exists")) {
      const existing = await readObject(client, PRIVATE_BUCKET, source.destinationPath);
      if (!existing || existing.bytes.length !== original.bytes.length || existing.hash !== original.hash) {
        return false;
      }
    }
  }

  const copied = alreadyPrivate
    ? original
    : await readObject(client, PRIVATE_BUCKET, source.destinationPath);
  return Boolean(
    copied && copied.bytes.length === original.bytes.length && copied.hash === original.hash,
  );
}

async function inventoryBugReports(client) {
  const rows = [];
  for (let from = 0; ; from += INVENTORY_PAGE_SIZE) {
    const { data, error } = await client
      .from("bug_reports")
      .select("id,screenshot_url,screenshot_object_path")
      .order("id", { ascending: true })
      .range(from, from + INVENTORY_PAGE_SIZE - 1);
    if (error) throw new Error("Unable to inventory legacy bug report screenshots.");
    const page = data ?? [];
    rows.push(...page);
    if (page.length < INVENTORY_PAGE_SIZE) return rows;
  }
}

async function setBugScreenshotObjectPath(client, id, originalUrl, destinationPath) {
  const { error, count } = await client
    .from("bug_reports")
    .update({ screenshot_object_path: destinationPath }, { count: "exact" })
    .eq("id", id)
    .eq("screenshot_url", originalUrl)
    .is("screenshot_object_path", null);
  return !error && count === 1;
}

async function clearBugLegacyUrl(client, id, originalUrl, destinationPath) {
  const { error, count } = await client
    .from("bug_reports")
    .update({ screenshot_url: null }, { count: "exact" })
    .eq("id", id)
    .eq("screenshot_url", originalUrl)
    .eq("screenshot_object_path", destinationPath);
  return !error && count === 1;
}

export async function runBugScreenshotMigration({
  client,
  projectUrl,
  execute = false,
  logger = console,
}) {
  const reportRows = await inventoryBugReports(client);
  const candidates = [];
  let alreadyPrivate = 0;
  let invalidScreenshotUrls = 0;

  for (const row of reportRows) {
    if (!row.screenshot_url) {
      if (row.screenshot_object_path) alreadyPrivate += 1;
      continue;
    }
    const source = parseLegacyBugScreenshotUrl(row.screenshot_url, projectUrl, row.id);
    if (!source) {
      invalidScreenshotUrls += 1;
      continue;
    }
    candidates.push({ row, source });
  }

  const result = {
    execute,
    candidates: candidates.length,
    migrated: 0,
    alreadyPrivate,
    invalidScreenshotUrls,
    retry: 0,
  };

  if (!execute) {
    logger.info("Bug screenshot migration dry-run counts", result);
    return result;
  }

  for (const { row, source } of candidates) {
    try {
      if (
        row.screenshot_object_path &&
        row.screenshot_object_path !== source.destinationPath
      ) {
        result.retry += 1;
        continue;
      }

      const existingDestination = row.screenshot_object_path
        ? await readObject(client, PRIVATE_BUCKET, source.destinationPath)
        : null;
      if (!existingDestination && !(await verifiedTransfer(client, source))) {
        result.retry += 1;
        continue;
      }

      if (!row.screenshot_object_path) {
        if (
          !(await setBugScreenshotObjectPath(
            client,
            row.id,
            row.screenshot_url,
            source.destinationPath,
          ))
        ) {
          result.retry += 1;
          continue;
        }
      }

      const sourceIsDestination =
        source.bucket === PRIVATE_BUCKET && source.objectPath === source.destinationPath;
      if (!sourceIsDestination) {
        const { error: removeError } = await client.storage
          .from(source.bucket)
          .remove([source.objectPath]);
        if (removeError && !isMissingObjectError(removeError)) {
          result.retry += 1;
          continue;
        }
      }

      if (
        !(await clearBugLegacyUrl(
          client,
          row.id,
          row.screenshot_url,
          source.destinationPath,
        ))
      ) {
        result.retry += 1;
        continue;
      }
      result.migrated += 1;
    } catch {
      result.retry += 1;
    }
  }

  logger.info("Bug screenshot migration execute counts", result);
  return result;
}

async function main() {
  const args = process.argv.slice(2);
  if (args.some((argument) => argument !== "--execute")) {
    throw new Error("Usage: node tools/migrations/migrate-bug-screenshots.mjs [--execute]");
  }
  const projectUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!projectUrl || !serviceRoleKey) {
    throw new Error("Required Supabase environment variables are unavailable.");
  }

  const client = createClient(projectUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  await runBugScreenshotMigration({
    client,
    projectUrl,
    execute: args.includes("--execute"),
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(() => {
    console.error("Bug screenshot migration failed.");
    process.exitCode = 1;
  });
}
