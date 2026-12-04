import type { PostgrestError } from "@supabase/supabase-js";
import { StorageError } from "@supabase/storage-js";
import { STORAGE_BUCKETS, STORAGE_LIMITS, STORAGE_PATHS } from "@/lib/constants/storage";
import {
  getSupabaseServerClient,
  getSupabaseServiceRoleClient,
} from "./server-client";

type StorageResult<T> = {
  data: T | null;
  error: PostgrestError | StorageError | null;
};

const BUCKET = STORAGE_BUCKETS.facilityImages;
const PUBLIC_OBJECT_PREFIX = `/storage/v1/object/public/${BUCKET}/`;
const MAX_COMPRESSED_BYTES = STORAGE_LIMITS.compressedMaxMB * 1024 * 1024;
const SCHEME_PREFIX_PATTERN = /^[a-zA-Z][a-zA-Z0-9+.-]*:/;

const stripBucket = (path: string) =>
  path.replace(new RegExp(`^${BUCKET}/?`), "");

function isAllowedSupabaseOrigin(parsedUrl: URL): boolean {
  const configuredUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (configuredUrl) {
    try {
      return parsedUrl.origin === new URL(configuredUrl).origin;
    } catch {
      return false;
    }
  }

  const host = parsedUrl.hostname.toLowerCase();
  return (
    host.endsWith(".supabase.co") ||
    host === "localhost" ||
    host === "127.0.0.1"
  );
}

export function extractRelativeStoragePath(input: string): string | null {
  if (typeof input !== "string") return null;
  const trimmed = input.trim();
  if (!trimmed || trimmed.startsWith("//")) return null;

  const rawWithoutQuery = trimmed.split(/[?#]/, 1)[0] ?? "";
  const rawPathname = /^https?:\/\//i.test(rawWithoutQuery)
    ? rawWithoutQuery.replace(/^https?:\/\/[^/]*/i, "")
    : rawWithoutQuery;

  let rawDecodedPathname: string;
  try {
    rawDecodedPathname = decodeURIComponent(rawPathname);
  } catch {
    return null;
  }

  if (
    rawDecodedPathname.includes("\\") ||
    rawDecodedPathname.includes("\0") ||
    rawDecodedPathname.split("/").some((segment) => segment === "." || segment === "..")
  ) {
    return null;
  }

  let rawRelative: string;

  if (/^https?:\/\//i.test(trimmed)) {
    let parsed: URL;
    try {
      parsed = new URL(trimmed);
    } catch {
      return null;
    }
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return null;
    }
    if (!isAllowedSupabaseOrigin(parsed)) {
      return null;
    }
    if (!parsed.pathname.startsWith(PUBLIC_OBJECT_PREFIX)) {
      return null;
    }
    rawRelative = parsed.pathname.slice(PUBLIC_OBJECT_PREFIX.length);
  } else if (SCHEME_PREFIX_PATTERN.test(trimmed)) {
    return null;
  } else {
    if (rawWithoutQuery.startsWith(PUBLIC_OBJECT_PREFIX)) {
      rawRelative = rawWithoutQuery.slice(PUBLIC_OBJECT_PREFIX.length);
    } else if (rawWithoutQuery.startsWith("/")) {
      return null;
    } else {
      rawRelative = stripBucket(rawWithoutQuery);
    }
  }

  if (!rawRelative) return null;

  let decoded: string;
  try {
    decoded = decodeURIComponent(rawRelative);
  } catch {
    return null;
  }

  if (!decoded || decoded.includes("\\") || decoded.includes("\0")) {
    return null;
  }

  const segments = decoded.split("/");
  if (segments.some((segment) => segment === "" || segment === "." || segment === "..")) {
    return null;
  }

  return decoded;
}

export function sanitizeStorageFilename(filename: string): string {
  const basename = filename.split(/[\\/]/).pop() ?? "";
  const sanitized = basename
    .trim()
    .replace(/[^a-zA-Z0-9._-]+/g, "-")
    .replace(/\.{2,}/g, ".")
    .replace(/^[.-]+|[.-]+$/g, "");
  return sanitized || "image.webp";
}

const makePath = (prefix: string, filename: string) => {
  const safeName = sanitizeStorageFilename(filename);
  return `${prefix}/${Date.now()}-${safeName}`;
};

const normalizeError = (message: string): StorageError => new StorageError(message);

const validateFile = (file: File | Blob) => {
  const type = (file as File).type || "";
  if (type !== "image/webp") {
    return "Images must be converted to WebP in the browser before storage.";
  }
  if (file.size > MAX_COMPRESSED_BYTES) {
    return `Image must be ${STORAGE_LIMITS.compressedMaxMB} MB or smaller after browser compression.`;
  }
  return null;
};

const getStorageClient = async (useServiceRole = false) =>
  useServiceRole ? getSupabaseServiceRoleClient() : getSupabaseServerClient();

export const uploadFacilityHero = async (
  facilityId: string,
  file: File | Blob,
  filename: string,
  useServiceRole = false,
): Promise<StorageResult<{ path: string; publicUrl: string | null }>> => {
  const validationError = validateFile(file);
  if (validationError) {
    return { data: null, error: normalizeError(validationError) };
  }

  const prefix = stripBucket(STORAGE_PATHS.facilityHero(facilityId));
  const path = makePath(prefix, filename);
  const supabase = await getStorageClient(useServiceRole);
  const { error } = await supabase.storage.from(BUCKET).upload(path, file, {
    contentType: "image/webp",
    upsert: true,
  });
  if (error) return { data: null, error };

  const { data } = supabase.storage.from(BUCKET).getPublicUrl(path);
  const publicUrl = data?.publicUrl
    ? `${data.publicUrl}?t=${Date.now()}`
    : null;

  return { data: { path, publicUrl }, error: null };
};

export const uploadRoomImage = async (
  facilityId: string,
  roomId: string,
  file: File | Blob,
  filename: string,
  useServiceRole = false,
): Promise<StorageResult<{ path: string; publicUrl: string | null }>> => {
  const validationError = validateFile(file);
  if (validationError) {
    return { data: null, error: normalizeError(validationError) };
  }

  const prefix = stripBucket(STORAGE_PATHS.roomImage(facilityId, roomId));
  const path = makePath(prefix, filename);
  const supabase = await getStorageClient(useServiceRole);
  const { error } = await supabase.storage.from(BUCKET).upload(path, file, {
    contentType: "image/webp",
    upsert: true,
  });
  if (error) return { data: null, error };

  const { data } = supabase.storage.from(BUCKET).getPublicUrl(path);
  const publicUrl = data?.publicUrl
    ? `${data.publicUrl}?t=${Date.now()}`
    : null;

  return { data: { path, publicUrl }, error: null };
};

export const getPublicImageUrl = async (
  path: string,
): Promise<StorageResult<{ publicUrl: string | null }>> => {
  const relativePath = stripBucket(path);
  const supabase = await getStorageClient();
  const { data } = supabase.storage.from(BUCKET).getPublicUrl(relativePath);
  const publicUrl = data?.publicUrl
    ? `${data.publicUrl}?t=${Date.now()}`
    : null;

  return { data: { publicUrl }, error: null };
};

export const deleteImage = async (
  path: string,
  useServiceRole = false,
): Promise<StorageResult<{ success: boolean }>> => {
  const relativePath = extractRelativeStoragePath(path);
  if (!relativePath) {
    return {
      data: null,
      error: normalizeError("Invalid storage image path."),
    };
  }
  const supabase = await getStorageClient(useServiceRole);
  const { error } = await supabase.storage.from(BUCKET).remove([relativePath]);
  if (error) return { data: null, error };
  return { data: { success: true }, error: null };
};
