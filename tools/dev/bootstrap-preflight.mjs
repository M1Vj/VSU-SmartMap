import { checkExistingLocalEnv } from "./bootstrap-env.mjs";

// Check before db:start, not just when fixtures are created after the reset.
// An accepted URL says nothing about ownership of the local Docker stack.
try {
  checkExistingLocalEnv(new URL("../../.env.local", import.meta.url));
} catch {
  console.error(
    "Cannot bootstrap: check that .env.local is readable and NEXT_PUBLIC_SUPABASE_URL " +
      "points to local Supabase on port 57321. This command did not start or reset the local database.",
  );
  process.exitCode = 1;
}
