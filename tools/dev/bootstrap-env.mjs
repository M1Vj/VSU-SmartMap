import { lstatSync, readFileSync } from "node:fs";

import { assertLocalSupabaseUrl } from "./local-supabase.mjs";

function parseDotEnv(raw) {
  const values = {};
  for (const line of raw.split(/\r?\n/)) {
    const match = line.match(/^([A-Z][A-Z0-9_]*)=(.*)$/);
    if (match) values[match[1]] = match[2].replace(/^(["'])(.*)\1$/, "$2");
  }
  return values;
}

// False means the file is absent. An existing, unusable file must stop setup.
export function checkExistingLocalEnv(path) {
  if (!lstatSync(path, { throwIfNoEntry: false })) return false;
  const current = parseDotEnv(readFileSync(path, "utf8"));
  if (!current.NEXT_PUBLIC_SUPABASE_URL) {
    throw new Error(".env.local already exists without a local Supabase URL; it was left untouched.");
  }
  try {
    assertLocalSupabaseUrl(current.NEXT_PUBLIC_SUPABASE_URL);
  } catch {
    throw new Error(".env.local already targets a non-local project; it was left untouched.");
  }
  return true;
}
