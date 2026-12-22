import { lstatSync, readFileSync } from "node:fs";

import { parse as parseDotEnv } from "dotenv";

import { assertLocalSupabaseUrl } from "./local-supabase.mjs";

// False means the file is absent. An existing, unusable file must stop setup.
export function checkExistingLocalEnv(path) {
  if (!lstatSync(path, { throwIfNoEntry: false })) return false;
  const current = parseDotEnv(readFileSync(path));
  const url = current.NEXT_PUBLIC_SUPABASE_URL;
  if (!url) {
    throw new Error(".env.local already exists without a local Supabase URL; it was left untouched.");
  }
  try {
    // Match Next’s pinned dotenv file syntax and last-assignment precedence.
    // Never expand variables from files or the parent environment in this guard.
    if (/[$\u0000\r\n]/.test(url)) throw new Error("Expected a static Supabase URL.");
    assertLocalSupabaseUrl(url);
  } catch {
    throw new Error(".env.local already targets a non-local project; it was left untouched.");
  }
  return true;
}
