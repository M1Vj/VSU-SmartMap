// Local-only adversarial RLS matrix for boarding-house and storage policies.
// The service role is used only to discover deterministic fixture identifiers;
// every assertion is performed through an anon-key client.

import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { assertLocalSupabaseUrl, parseSupabaseEnv } from "../dev/local-supabase.mjs";

const ZERO_UUID = "00000000-0000-0000-0000-000000000000";
const PASSWORD = "LocalSmartMap123!";
const NON_ACL_ERROR_CODES = new Set([
  "42883",
  "PGRST202",
  "22023",
  "P0001",
  "P0002",
  "PT409",
  "40001",
]);

const LOCAL_LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "::1", "[::1]"]);

function buildLocalPgEnv(rawDatabaseUrl, apiUrl) {
  let dbUrl;
  try {
    dbUrl = new URL(rawDatabaseUrl);
  } catch {
    throw new Error("DATABASE_URL is not a valid PostgreSQL connection URL.");
  }
  if (dbUrl.protocol !== "postgres:" && dbUrl.protocol !== "postgresql:") {
    throw new Error(`Refusing non-PostgreSQL DATABASE_URL protocol: ${dbUrl.protocol}`);
  }
  if (!LOCAL_LOOPBACK_HOSTS.has(dbUrl.hostname)) {
    throw new Error(`Refusing non-local DATABASE_URL host: ${dbUrl.hostname}`);
  }

  const parsedApiUrl = new URL(apiUrl);
  if (!LOCAL_LOOPBACK_HOSTS.has(parsedApiUrl.hostname)) {
    throw new Error(`Refusing non-local Supabase API host: ${parsedApiUrl.hostname}`);
  }
  if (process.env.SUPABASE_DB_PORT && dbUrl.port && dbUrl.port !== String(process.env.SUPABASE_DB_PORT)) {
    throw new Error(
      `Refusing DATABASE_URL port ${dbUrl.port}; expected local SUPABASE_DB_PORT ${process.env.SUPABASE_DB_PORT}.`,
    );
  }

  const pgEnv = {
    ...process.env,
    PGHOST: dbUrl.hostname.replace(/^\[|\]$/g, ""),
    PGPORT: dbUrl.port || "5432",
    PGDATABASE: decodeURIComponent(dbUrl.pathname.replace(/^\//, "")) || "postgres",
    PGUSER: decodeURIComponent(dbUrl.username || "postgres"),
  };
  if (dbUrl.password) {
    pgEnv.PGPASSWORD = decodeURIComponent(dbUrl.password);
  } else {
    delete pgEnv.PGPASSWORD;
  }
  // Never leak DATABASE_URL into child process environment or argv.
  delete pgEnv.DATABASE_URL;
  return pgEnv;
}

function queryCatalogRows(sql, apiUrl) {
  if (process.env.DATABASE_URL) {
    const pgEnv = buildLocalPgEnv(process.env.DATABASE_URL, apiUrl);
    return execFileSync(
      "psql",
      ["-v", "ON_ERROR_STOP=1", "-At", "-F", "|", "-c", sql],
      { encoding: "utf8", env: pgEnv, stdio: ["ignore", "pipe", "pipe"] },
    )
      .trim()
      .split("\n")
      .filter(Boolean);
  }

  assertLocalSupabaseUrl(apiUrl);
  const container = process.env.SUPABASE_DB_CONTAINER || "supabase_db_vsu-smartmap";
  return execFileSync(
    "docker",
    [
      "exec",
      container,
      "psql",
      "-v",
      "ON_ERROR_STOP=1",
      "-U",
      "postgres",
      "-d",
      "postgres",
      "-At",
      "-F",
      "|",
      "-c",
      sql,
    ],
    { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
  )
    .trim()
    .split("\n")
    .filter(Boolean);
}

function localEnvironment() {
  if (process.env.NEXT_PUBLIC_SUPABASE_URL) {
    const url = assertLocalSupabaseUrl(process.env.NEXT_PUBLIC_SUPABASE_URL);
    return {
      url,
      anonKey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
      serviceKey: process.env.SUPABASE_SERVICE_ROLE_KEY,
    };
  }

  const output = execFileSync("npx", ["--yes", "supabase@2.107.0", "status", "-o", "env"], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
  const env = parseSupabaseEnv(output);
  return {
    url: assertLocalSupabaseUrl(env.API_URL),
    anonKey: env.ANON_KEY || env.PUBLISHABLE_KEY,
    serviceKey: env.SERVICE_ROLE_KEY || env.SECRET_KEY,
  };
}

let passed = 0;
let failed = 0;
function check(name, ok, detail = "") {
  if (ok) {
    passed += 1;
    console.log(`  ✔ ${name}`);
  } else {
    failed += 1;
    console.log(`  ✖ ${name}${detail ? ` — ${detail}` : ""}`);
  }
}

function assertPermissionDenied(error, label) {
  if (!error) {
    check(label, false, "expected 42501 permission denied, got success");
    return;
  }
  const code = typeof error.code === "string" ? error.code : "";
  const message = typeof error.message === "string" ? error.message : "";
  if (NON_ACL_ERROR_CODES.has(code)) {
    check(
      label,
      false,
      `non-ACL error (${code}: ${message}) cannot prove a permission denial`,
    );
    return;
  }
  const isDenied = code === "42501" || /permission denied/i.test(message);
  check(
    label,
    isDenied,
    isDenied ? "" : `expected 42501 permission denied, got ${code || "no-code"}: ${message}`,
  );
}

function browserClient(url, anonKey) {
  return createClient(url, anonKey, { auth: { persistSession: false } });
}

async function authenticatedClient(url, anonKey, email) {
  const client = browserClient(url, anonKey);
  const { error } = await client.auth.signInWithPassword({ email, password: PASSWORD });
  if (error) throw new Error(`Unable to sign in ${email}: ${error.message}`);
  return client;
}

async function main() {
  const { url, anonKey, serviceKey } = localEnvironment();
  if (!anonKey || !serviceKey) throw new Error("Local Supabase API keys are unavailable.");

  const anon = browserClient(url, anonKey);
  const student = await authenticatedClient(url, anonKey, "student@smartmap.example");
  const reviewer = await authenticatedClient(url, anonKey, "reviewer@smartmap.example");
  const owner = await authenticatedClient(url, anonKey, "owner@smartmap.example");
  const admin = await authenticatedClient(url, anonKey, "admin@smartmap.example");
  const service = createClient(url, serviceKey, { auth: { persistSession: false } });

  const { data: publicListing } = await service
    .from("boarding_house_listings")
    .select("id")
    .eq("slug", "green-gate-residence")
    .single();
  const { data: pendingListing } = await service
    .from("boarding_house_listings")
    .select("id")
    .eq("slug", "riverside-rooms-pending")
    .single();
  if (!publicListing || !pendingListing) throw new Error("Run npm run dev:bootstrap before qa:rls.");

  console.log("RLS adversarial matrix (loopback Supabase only)\n");

  // Bind API and SQL connection paths to the exact same disposable local instance.
  const sqlPublicListingIds = queryCatalogRows(
    "SELECT id FROM public.boarding_house_listings WHERE slug = 'green-gate-residence' LIMIT 1;",
    url,
  );
  check(
    "SQL catalog path and Supabase API path target the exact same local disposable instance",
    sqlPublicListingIds.length === 1 && sqlPublicListingIds[0] === publicListing.id,
    `api=${publicListing.id}, sql=${sqlPublicListingIds.join(",") || "none"}`,
  );

  const { data: publicRows, error: publicError } = await anon
    .from("boarding_house_listings")
    .select("id,status,verification_status")
    .limit(1000);
  check("anon listing read succeeds", !publicError, publicError?.message);
  check(
    "anon sees only published and verified listings",
    (publicRows ?? []).every(
      (row) => row.status === "published" && row.verification_status === "verified",
    ),
  );

  for (const table of [
    "app_user_roles",
    "owner_profiles",
    "owner_applications",
    "owner_verification_documents",
    "owner_listing_write_operations",
    "boarding_house_moderation_events",
  ]) {
    const { data, error } = await anon.from(table).select("*").limit(1);
    check(`anon cannot read ${table}`, Boolean(error) || (data ?? []).length === 0);
  }

  const { data: reviews } = await anon
    .from("boarding_house_reviews")
    .select("status")
    .limit(1000);
  check("anon sees only approved reviews", (reviews ?? []).every((row) => row.status === "approved"));

  const { error: anonReviewError } = await anon.from("boarding_house_reviews").insert({
    listing_id: publicListing.id,
    author_id: ZERO_UUID,
    rating: 5,
    body: "rls-test",
  });
  check("anon cannot insert reviews", Boolean(anonReviewError));

  const { error: anonReportError } = await anon.from("boarding_house_reports").insert({
    listing_id: publicListing.id,
    reason: "safety",
    details: "direct API write must be rejected",
  });
  check("anon cannot bypass server controls for reports", anonReportError?.code === "42501");

  const { data: studentIdentity } = await student.auth.getUser();
  const { error: directReviewError } = await student.from("boarding_house_reviews").insert({
    listing_id: publicListing.id,
    author_id: studentIdentity.user?.id ?? ZERO_UUID,
    author_display_name: "Local Student",
    rating: 5,
    body: "direct API write must be rejected",
  });
  check("authenticated users cannot bypass server controls for reviews", directReviewError?.code === "42501");

  for (const table of ["suggestions", "bug_reports", "event_suggestions", "submissions"]) {
    const { error } = await anon.from(table).insert({});
    check(`anon has no direct write privilege on ${table}`, error?.code === "42501");
  }

  for (const [name, client] of [["student", student], ["reviewer", reviewer]]) {
    const { data: roles, error } = await client.from("app_user_roles").select("role");
    check(`${name} can query only its own empty role set`, !error && (roles ?? []).length === 0);
    const { data: profiles } = await client.from("owner_profiles").select("id");
    check(`${name} cannot read owner profiles`, (profiles ?? []).length === 0);
  }

  const { data: ownerRoles, error: ownerRoleError } = await owner
    .from("app_user_roles")
    .select("role");
  check(
    "owner reads its boarding-house role",
    !ownerRoleError && (ownerRoles ?? []).some((row) => row.role === "boarding_house_owner"),
  );
  const { data: ownerProfiles, error: ownerProfileError } = await owner
    .from("owner_profiles")
    .select("id,user_id");
  check("owner reads exactly its own profile", !ownerProfileError && ownerProfiles?.length === 1);

  const { data: ownerPublish, error: ownerPublishError } = await owner
    .from("boarding_house_listings")
    .update({ status: "published", verification_status: "verified" })
    .eq("id", pendingListing.id)
    .select("id");
  check(
    "owner cannot self-publish a pending listing",
    Boolean(ownerPublishError) || (ownerPublish ?? []).length === 0,
  );

  const { data: reviewerModeration, error: reviewerModerationError } = await reviewer
    .from("boarding_house_listings")
    .update({ status: "suspended" })
    .eq("id", publicListing.id)
    .select("id");
  check(
    "reviewer cannot moderate listings",
    Boolean(reviewerModerationError) || (reviewerModeration ?? []).length === 0,
  );

  const { data: adminRoles, error: adminRoleError } = await admin
    .from("app_user_roles")
    .select("user_id,role");
  check("admin can read protected role rows", !adminRoleError && (adminRoles ?? []).length >= 2);
  const { data: adminListings, error: adminListingError } = await admin
    .from("boarding_house_listings")
    .select("id,status")
    .limit(1000);
  check(
    "admin can read non-public listings",
    !adminListingError && (adminListings ?? []).some((row) => row.status !== "published"),
  );

  for (const bucket of ["boarding-house-photos", "boarding-house-verification", "event-proofs", "bug-report-screenshots"]) {
    const { data, error } = await anon.storage.from(bucket).list();
    check(`anon cannot list private ${bucket}`, Boolean(error) || (data ?? []).length === 0);
  }

  const { error: legacyWriteError } = await student.storage
    .from("event-images")
    .upload("rls-test/must-not-exist.txt", new Blob(["blocked"], { type: "text/plain" }));
  check("authenticated users cannot write legacy event-images", Boolean(legacyWriteError));

  // Service-role-only durable operation table must be strictly permission-denied for non-service roles.
  for (const [roleName, client] of [["anon", anon], ["student", student], ["owner", owner]]) {
    const { error: opError } = await client
      .from("owner_listing_write_operations")
      .select("*")
      .limit(1);
    assertPermissionDenied(opError, `${roleName} is denied access to owner_listing_write_operations`);
  }

  // Verify full-signature catalog identity, zero shadow overloads, SECURITY DEFINER / search_path, and exact effective grants.
  const criticalRpcSignatures = [
    [
      "approve_owner_application",
      "approve_owner_application(p_application_id uuid, p_reviewer_id uuid, p_reviewer_note text)",
    ],
    [
      "begin_owner_verification_document_upload_atomic",
      "begin_owner_verification_document_upload_atomic(p_application_id uuid, p_user_id uuid, p_document_id uuid, p_storage_path text, p_original_filename text, p_mime_type text, p_size_bytes bigint, p_delete_after timestamp with time zone)",
    ],
    [
      "confirm_owner_verification_document_atomic",
      "confirm_owner_verification_document_atomic(p_application_id uuid, p_user_id uuid, p_document_id uuid)",
    ],
    [
      "cancel_pending_owner_application_atomic",
      "cancel_pending_owner_application_atomic(p_application_id uuid, p_user_id uuid, p_reason text)",
    ],
    [
      "claim_expired_verification_documents",
      "claim_expired_verification_documents(p_now timestamp with time zone, p_limit integer, p_lease_seconds integer)",
    ],
    [
      "record_verification_document_absence_check",
      "record_verification_document_absence_check(p_document_id uuid, p_claim_token uuid, p_now timestamp with time zone, p_recheck_delay interval)",
    ],
    [
      "complete_verification_document_deletion",
      "complete_verification_document_deletion(p_document_id uuid, p_claim_token uuid, p_object_confirmed_removed boolean)",
    ],
    [
      "update_owner_listing_atomic",
      "update_owner_listing_atomic(p_listing_id uuid, p_owner_id uuid, p_actor_id uuid, p_expected_status text, p_expected_updated_at timestamp with time zone, p_requires_review boolean, p_listing_patch jsonb, p_offerings jsonb, p_photos jsonb, p_moderation_event_type text, p_operation_id uuid, p_staged_paths text[], p_retired_paths text[])",
    ],
    [
      "claim_owner_listing_write_operation_cleanup",
      "claim_owner_listing_write_operation_cleanup(p_now timestamp with time zone, p_grace_interval interval, p_staged_grace_interval interval, p_claim_token uuid, p_limit integer)",
    ],
    [
      "claim_single_owner_listing_operation_cleanup",
      "claim_single_owner_listing_operation_cleanup(p_operation_id uuid, p_claim_token uuid, p_abort_if_pending boolean, p_now timestamp with time zone)",
    ],
    [
      "complete_owner_listing_write_operation_cleanup",
      "complete_owner_listing_write_operation_cleanup(p_operation_id uuid, p_claim_token uuid, p_now timestamp with time zone)",
    ],
    [
      "release_owner_listing_write_operation_cleanup",
      "release_owner_listing_write_operation_cleanup(p_operation_id uuid, p_claim_token uuid)",
    ],
    [
      "claim_bug_screenshot_migration",
      "claim_bug_screenshot_migration(p_bug_id uuid, p_claim_token uuid, p_lease_seconds integer)",
    ],
    [
      "release_bug_screenshot_migration",
      "release_bug_screenshot_migration(p_bug_id uuid, p_claim_token uuid)",
    ],
    [
      "claim_bug_report_for_admin_delete",
      "claim_bug_report_for_admin_delete(p_bug_id uuid, p_claim_token uuid, p_lease_seconds integer)",
    ],
    [
      "moderate_boarding_house_listing",
      "moderate_boarding_house_listing(p_listing_id uuid, p_action text, p_actor_id uuid, p_note text, p_expected_updated_at timestamp with time zone)",
    ],
    [
      "approve_map_suggestion_atomic",
      "approve_map_suggestion_atomic(p_suggestion_id uuid, p_reviewer_id uuid, p_facility_payload jsonb, p_room_payload jsonb, p_target_room_id uuid, p_expected_suggestion_type suggestion_type, p_expected_suggestion_revision timestamp with time zone, p_expected_parent_facility_id uuid, p_expected_target_updated_at timestamp with time zone)",
    ],
  ];
  const rpcSqlList = criticalRpcSignatures.map(([name]) => `'${name}'`).join(", ");
  const catalogEntries = queryCatalogRows(`
    SELECT
      p.proname,
      p.proname || '(' || pg_catalog.replace(pg_catalog.pg_get_function_identity_arguments(p.oid), 'public.', '') || ')',
      p.prosecdef,
      p.proconfig = ARRAY['search_path=""'],
      pg_catalog.has_function_privilege('public', p.oid, 'EXECUTE'),
      pg_catalog.has_function_privilege('anon', p.oid, 'EXECUTE'),
      pg_catalog.has_function_privilege('authenticated', p.oid, 'EXECUTE'),
      pg_catalog.has_function_privilege('service_role', p.oid, 'EXECUTE')
    FROM pg_catalog.pg_proc AS p
    JOIN pg_catalog.pg_namespace AS n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname IN (${rpcSqlList})
    ORDER BY p.proname, p.oid;
  `, url);
  const catalogBySignature = new Map();
  const overloadCountsByName = new Map();
  for (const row of catalogEntries) {
    const [proname, fullSignature] = row.split("|");
    catalogBySignature.set(fullSignature, row);
    overloadCountsByName.set(proname, (overloadCountsByName.get(proname) ?? 0) + 1);
  }
  for (const [rpcName, expectedSignature] of criticalRpcSignatures) {
    const overloadCount = overloadCountsByName.get(rpcName) ?? 0;
    const entry = catalogBySignature.get(expectedSignature);
    check(
      `catalog full signature for ${rpcName} has zero shadow overloads and is SECURITY DEFINER, empty search_path, service_role-only`,
      overloadCount === 1 && entry === `${rpcName}|${expectedSignature}|t|t|f|f|f|t`,
      `overloads=${overloadCount}, entry=${entry ?? "missing expected signature"}`,
    );
  }

  const expectedHelperSignature =
    "is_valid_owner_verification_document_binding(p_bucket text, p_path text, p_user_id uuid, p_application_id uuid)";
  const helperCatalog = queryCatalogRows(`
    SELECT
      p.proname || '(' || pg_catalog.replace(pg_catalog.pg_get_function_identity_arguments(p.oid), 'public.', '') || ')',
      p.provolatile,
      p.proconfig = ARRAY['search_path=""'],
      pg_catalog.has_function_privilege('public', p.oid, 'EXECUTE'),
      pg_catalog.has_function_privilege('anon', p.oid, 'EXECUTE'),
      pg_catalog.has_function_privilege('authenticated', p.oid, 'EXECUTE'),
      pg_catalog.has_function_privilege('service_role', p.oid, 'EXECUTE')
    FROM pg_catalog.pg_proc AS p
    JOIN pg_catalog.pg_namespace AS n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname = 'is_valid_owner_verification_document_binding';
  `, url);
  check(
    "is_valid_owner_verification_document_binding exact signature has zero shadow overloads, is IMMUTABLE with empty search_path, and is service_role-only",
    helperCatalog.length === 1
      && helperCatalog[0] === `${expectedHelperSignature}|i|t|f|f|f|t`,
    helperCatalog.join("; ") || "missing from pg_proc",
  );

  // Runtime PostgREST RPC ACL checks: both anon and authenticated owner MUST get strict 42501 permission denied
  // (never 42883/PGRST202 missing function or 22023/P0001/P0002 business errors).
  const rpcProbes = [
    [
      "approve_owner_application",
      { p_application_id: ZERO_UUID, p_reviewer_id: ZERO_UUID, p_reviewer_note: null },
    ],
    [
      "begin_owner_verification_document_upload_atomic",
      {
        p_application_id: ZERO_UUID,
        p_user_id: ZERO_UUID,
        p_document_id: ZERO_UUID,
        p_storage_path: `${ZERO_UUID}/${ZERO_UUID}/identity-1-id.pdf`,
        p_original_filename: "id.pdf",
        p_mime_type: "application/pdf",
        p_size_bytes: 128,
        p_delete_after: "2027-01-01T00:00:00Z",
      },
    ],
    [
      "confirm_owner_verification_document_atomic",
      { p_application_id: ZERO_UUID, p_user_id: ZERO_UUID, p_document_id: ZERO_UUID },
    ],
    [
      "cancel_pending_owner_application_atomic",
      { p_application_id: ZERO_UUID, p_user_id: ZERO_UUID, p_reason: "probe" },
    ],
    [
      "claim_expired_verification_documents",
      { p_now: "2026-01-01T00:00:00Z", p_limit: 1, p_lease_seconds: 900 },
    ],
    [
      "record_verification_document_absence_check",
      {
        p_document_id: ZERO_UUID,
        p_claim_token: ZERO_UUID,
        p_now: "2026-01-01T00:00:00Z",
      },
    ],
    [
      "complete_verification_document_deletion",
      {
        p_document_id: ZERO_UUID,
        p_claim_token: ZERO_UUID,
        p_object_confirmed_removed: false,
      },
    ],
    [
      "update_owner_listing_atomic",
      {
        p_listing_id: ZERO_UUID,
        p_owner_id: ZERO_UUID,
        p_actor_id: ZERO_UUID,
        p_expected_status: "draft",
        p_expected_updated_at: "2026-01-01T00:00:00Z",
        p_requires_review: false,
        p_listing_patch: {},
        p_offerings: [{}],
        p_photos: {},
        p_moderation_event_type: "owner_edited",
        p_operation_id: ZERO_UUID,
        p_staged_paths: [],
        p_retired_paths: [],
      },
    ],
    [
      "claim_owner_listing_write_operation_cleanup",
      {
        p_now: "2026-01-01T00:00:00Z",
        p_grace_interval: "5 minutes",
        p_staged_grace_interval: "15 minutes",
        p_claim_token: ZERO_UUID,
        p_limit: 5,
      },
    ],
    [
      "claim_single_owner_listing_operation_cleanup",
      {
        p_operation_id: ZERO_UUID,
        p_claim_token: ZERO_UUID,
        p_abort_if_pending: false,
        p_now: "2026-01-01T00:00:00Z",
      },
    ],
    [
      "complete_owner_listing_write_operation_cleanup",
      {
        p_operation_id: ZERO_UUID,
        p_claim_token: ZERO_UUID,
        p_now: "2026-01-01T00:00:00Z",
      },
    ],
    [
      "release_owner_listing_write_operation_cleanup",
      {
        p_operation_id: ZERO_UUID,
        p_claim_token: ZERO_UUID,
      },
    ],
    [
      "claim_bug_screenshot_migration",
      {
        p_bug_id: ZERO_UUID,
        p_claim_token: ZERO_UUID,
        p_lease_seconds: 900,
      },
    ],
    [
      "release_bug_screenshot_migration",
      {
        p_bug_id: ZERO_UUID,
        p_claim_token: ZERO_UUID,
      },
    ],
    [
      "claim_bug_report_for_admin_delete",
      {
        p_bug_id: ZERO_UUID,
        p_claim_token: ZERO_UUID,
        p_lease_seconds: 900,
      },
    ],
    [
      "moderate_boarding_house_listing",
      {
        p_listing_id: ZERO_UUID,
        p_action: "publish",
        p_actor_id: ZERO_UUID,
        p_note: null,
        p_expected_updated_at: "2026-01-01T00:00:00Z",
      },
    ],
    [
      "approve_map_suggestion_atomic",
      {
        p_suggestion_id: ZERO_UUID,
        p_reviewer_id: ZERO_UUID,
        p_facility_payload: null,
        p_room_payload: null,
        p_target_room_id: null,
        p_expected_suggestion_type: "ADD_FACILITY",
        p_expected_suggestion_revision: "2026-01-01T00:00:00Z",
        p_expected_parent_facility_id: null,
        p_expected_target_updated_at: null,
      },
    ],
  ];

  for (const [rpcName, rpcArgs] of rpcProbes) {
    const { error: anonRpcError } = await anon.rpc(rpcName, rpcArgs);
    assertPermissionDenied(anonRpcError, `anon is strictly denied ${rpcName}`);

    const { error: ownerRpcError } = await owner.rpc(rpcName, rpcArgs);
    assertPermissionDenied(ownerRpcError, `owner is strictly denied ${rpcName}`);

    const { error: serviceProbeError } = await service.rpc(rpcName, rpcArgs);
    const serviceCallable =
      !serviceProbeError
      || (serviceProbeError.code !== "42501"
        && serviceProbeError.code !== "42883"
        && serviceProbeError.code !== "PGRST202");
    check(
      `service_role can reach ${rpcName} (exists and permitted)`,
      serviceCallable,
      serviceProbeError ? `${serviceProbeError.code}: ${serviceProbeError.message}` : "",
    );
  }

  // Independent positive-flow verification in disposable data (cleaned up in finally).
  const runId = randomUUID().slice(0, 8);
  const { data: adminIdentity } = await admin.auth.getUser();
  const adminUserId = adminIdentity.user?.id;
  if (!adminUserId) throw new Error("Unable to resolve admin user ID for positive-flow QA.");

  const createdUserIds = [];
  const createdApplicationIds = [];
  const createdListingIds = [];
  try {
    // 1. Disposable user for begin -> confirm -> approve + listing update receipt + moderation revision flow.
    const approveUser = await service.auth.admin.createUser({
      email: `qa-approve-${runId}@smartmap.example`,
      password: PASSWORD,
      email_confirm: true,
    });
    if (approveUser.error || !approveUser.data.user) {
      throw new Error(`Unable to create disposable approve user: ${approveUser.error?.message}`);
    }
    const approveUserId = approveUser.data.user.id;
    createdUserIds.push(approveUserId);

    const { data: appToApprove, error: appInsertErr } = await service
      .from("owner_applications")
      .insert({
        user_id: approveUserId,
        display_name: `QA Owner ${runId}`,
        phone: "09170001111",
        email: `qa-approve-${runId}@smartmap.example`,
        authority_notes: "Disposable QA verification application",
        status: "pending",
      })
      .select("id")
      .single();
    if (appInsertErr || !appToApprove) {
      throw new Error(`Unable to seed disposable pending application: ${appInsertErr?.message}`);
    }
    createdApplicationIds.push(appToApprove.id);

    const identityDocId = randomUUID();
    const authorityDocId = randomUUID();
    const deleteAfter = new Date(Date.now() + 86_400_000).toISOString();

    const beginIdentity = await service.rpc("begin_owner_verification_document_upload_atomic", {
      p_application_id: appToApprove.id,
      p_user_id: approveUserId,
      p_document_id: identityDocId,
      p_storage_path: `${approveUserId}/${appToApprove.id}/identity-1720000000001-id.pdf`,
      p_original_filename: "id.pdf",
      p_mime_type: "application/pdf",
      p_size_bytes: 256,
      p_delete_after: deleteAfter,
    });
    const beginAuthority = await service.rpc("begin_owner_verification_document_upload_atomic", {
      p_application_id: appToApprove.id,
      p_user_id: approveUserId,
      p_document_id: authorityDocId,
      p_storage_path: `${approveUserId}/${appToApprove.id}/authority-1720000000002-permit.pdf`,
      p_original_filename: "permit.pdf",
      p_mime_type: "application/pdf",
      p_size_bytes: 512,
      p_delete_after: deleteAfter,
    });
    check(
      "positive flow: begin_owner_verification_document_upload_atomic registers fenced uploading docs",
      !beginIdentity.error && !beginAuthority.error,
      beginIdentity.error?.message ?? beginAuthority.error?.message,
    );

    const approveBeforeConfirm = await service.rpc("approve_owner_application", {
      p_application_id: appToApprove.id,
      p_reviewer_id: adminUserId,
      p_reviewer_note: "should fail while uploading",
    });
    check(
      "positive flow: approve_owner_application rejects unconfirmed uploading docs",
      Boolean(approveBeforeConfirm.error)
        && /missing required verification documents/i.test(approveBeforeConfirm.error.message),
      approveBeforeConfirm.error?.message ?? "unexpectedly succeeded",
    );

    const confirmIdentity = await service.rpc("confirm_owner_verification_document_atomic", {
      p_application_id: appToApprove.id,
      p_user_id: approveUserId,
      p_document_id: identityDocId,
    });
    const confirmAuthority = await service.rpc("confirm_owner_verification_document_atomic", {
      p_application_id: appToApprove.id,
      p_user_id: approveUserId,
      p_document_id: authorityDocId,
    });
    const approveAfterConfirm = await service.rpc("approve_owner_application", {
      p_application_id: appToApprove.id,
      p_reviewer_id: adminUserId,
      p_reviewer_note: "QA verified",
    });
    const { data: approvedOwnerProfile } = await service
      .from("owner_profiles")
      .select("id,verification_status")
      .eq("user_id", approveUserId)
      .single();
    check(
      "positive flow: confirm -> approve_owner_application verifies owner profile and approves application",
      !confirmIdentity.error
        && !confirmAuthority.error
        && !approveAfterConfirm.error
        && approvedOwnerProfile?.verification_status === "verified",
      confirmIdentity.error?.message
        ?? confirmAuthority.error?.message
        ?? approveAfterConfirm.error?.message,
    );

    // 2. Disposable user for begin -> cancel (withdrawn + upload_state fence + historical path quarantine).
    const cancelUser = await service.auth.admin.createUser({
      email: `qa-cancel-${runId}@smartmap.example`,
      password: PASSWORD,
      email_confirm: true,
    });
    if (cancelUser.error || !cancelUser.data.user) {
      throw new Error(`Unable to create disposable cancel user: ${cancelUser.error?.message}`);
    }
    const cancelUserId = cancelUser.data.user.id;
    createdUserIds.push(cancelUserId);

    const { data: appToCancel, error: cancelAppInsertErr } = await service
      .from("owner_applications")
      .insert({
        user_id: cancelUserId,
        display_name: `QA Cancel ${runId}`,
        phone: "09170002222",
        email: `qa-cancel-${runId}@smartmap.example`,
        authority_notes: "Disposable QA cancellation application",
        status: "pending",
      })
      .select("id")
      .single();
    if (cancelAppInsertErr || !appToCancel) {
      throw new Error(`Unable to seed cancel application: ${cancelAppInsertErr?.message}`);
    }
    createdApplicationIds.push(appToCancel.id);

    const confirmedDocId = randomUUID();
    const uploadingDocId = randomUUID();
    const invalidDocId = randomUUID();
    await service.rpc("begin_owner_verification_document_upload_atomic", {
      p_application_id: appToCancel.id,
      p_user_id: cancelUserId,
      p_document_id: confirmedDocId,
      p_storage_path: `${cancelUserId}/${appToCancel.id}/identity-1720000000010-id.pdf`,
      p_original_filename: "id.pdf",
      p_mime_type: "application/pdf",
      p_size_bytes: 256,
      p_delete_after: deleteAfter,
    });
    await service.rpc("confirm_owner_verification_document_atomic", {
      p_application_id: appToCancel.id,
      p_user_id: cancelUserId,
      p_document_id: confirmedDocId,
    });
    await service.rpc("begin_owner_verification_document_upload_atomic", {
      p_application_id: appToCancel.id,
      p_user_id: cancelUserId,
      p_document_id: uploadingDocId,
      p_storage_path: `${cancelUserId}/${appToCancel.id}/authority-1720000000011-permit.pdf`,
      p_original_filename: "permit.pdf",
      p_mime_type: "application/pdf",
      p_size_bytes: 256,
      p_delete_after: deleteAfter,
    });
    await service.from("owner_verification_documents").insert({
      id: invalidDocId,
      application_id: appToCancel.id,
      user_id: cancelUserId,
      storage_bucket: "boarding-house-verification",
      storage_path: "legacy-foreign/evil-path.pdf",
      original_filename: "evil.pdf",
      mime_type: "application/pdf",
      size_bytes: 128,
      delete_after: deleteAfter,
    });

    const cancelResult = await service.rpc("cancel_pending_owner_application_atomic", {
      p_application_id: appToCancel.id,
      p_user_id: cancelUserId,
      p_reason: "QA withdrawal test",
    });
    const returnedRows = Array.isArray(cancelResult.data) ? cancelResult.data : [];
    const confirmedRow = returnedRows.find((r) => r.id === confirmedDocId);
    const uploadingRow = returnedRows.find((r) => r.id === uploadingDocId);
    const invalidRowReturned = returnedRows.some((r) => r.id === invalidDocId);
    const { data: quarantinedDoc } = await service
      .from("owner_verification_documents")
      .select("upload_state,uploaded_at")
      .eq("id", invalidDocId)
      .single();
    const { data: withdrawnApp } = await service
      .from("owner_applications")
      .select("status")
      .eq("id", appToCancel.id)
      .single();

    check(
      "positive flow: cancel_pending_owner_application_atomic withdraws app, quarantines invalid path, and respects upload fence",
      !cancelResult.error
        && withdrawnApp?.status === "withdrawn"
        && confirmedRow?.can_delete_immediately === true
        && uploadingRow?.can_delete_immediately === false
        && !invalidRowReturned
        && quarantinedDoc?.upload_state === "quarantined"
        && quarantinedDoc?.uploaded_at === null,
      cancelResult.error?.message
        ?? JSON.stringify({
          status: withdrawnApp?.status,
          confirmedRow,
          uploadingRow,
          invalidRowReturned,
          quarantinedDoc,
        }),
    );

    // 3. Disposable listing: update_owner_listing_atomic durable receipt + mandatory revision in moderate_boarding_house_listing.
    if (approvedOwnerProfile?.id) {
      const { data: disposableListing, error: listingInsertErr } = await service
        .from("boarding_house_listings")
        .insert({
          owner_id: approvedOwnerProfile.id,
          slug: `qa-listing-${runId}`,
          name: `QA Listing ${runId}`,
          description: "Disposable QA listing",
          address_line: "QA Lane, Baybay",
          latitude: 10.7445,
          longitude: 124.7921,
          status: "draft",
          verification_status: "unverified",
          available_slots: 2,
          price_min: 1500,
          price_max: 1500,
        })
        .select("id,status,updated_at")
        .single();
      if (listingInsertErr || !disposableListing) {
        throw new Error(`Unable to seed disposable listing: ${listingInsertErr?.message}`);
      }
      createdListingIds.push(disposableListing.id);

      const operationId = randomUUID();
      const preReserve = await service
        .from("owner_listing_write_operations")
        .insert({
          operation_id: operationId,
          listing_id: disposableListing.id,
          actor_id: approveUserId,
          commit_outcome: "pending",
          cleanup_status: "pending",
          staged_paths: [],
          retired_paths: [],
        });
      check(
        "positive flow: pre-upload listing reservation inserts pending operation row",
        !preReserve.error,
        preReserve.error?.message,
      );

      // Verify NULL operation_id is rejected (22023) and cleanup-claimed/aborted op cannot publish (PT409).
      const abortedOpId = randomUUID();
      await service.from("owner_listing_write_operations").insert({
        operation_id: abortedOpId,
        listing_id: disposableListing.id,
        actor_id: approveUserId,
        commit_outcome: "pending",
        cleanup_status: "pending",
        staged_paths: [],
        retired_paths: [],
      });
      const abortClaimToken = randomUUID();
      await service.rpc("claim_single_owner_listing_operation_cleanup", {
        p_operation_id: abortedOpId,
        p_claim_token: abortClaimToken,
        p_abort_if_pending: true,
        p_now: new Date().toISOString(),
      });
      const publishAbortedOp = await service.rpc("update_owner_listing_atomic", {
        p_listing_id: disposableListing.id,
        p_owner_id: approvedOwnerProfile.id,
        p_actor_id: approveUserId,
        p_expected_status: disposableListing.status,
        p_expected_updated_at: disposableListing.updated_at,
        p_requires_review: false,
        p_listing_patch: {
          name: `Must Fail ${runId}`,
          description: "Should fail",
          address_line: "QA Lane, Baybay",
          latitude: 10.7445,
          longitude: 124.7921,
          price_min: 1600,
          price_max: 1600,
          available_slots: 3,
          room_types: ["bedspace"],
          occupancy_policies: ["any_gender"],
          safety_features: ["cctv"],
          mobile_carriers: [],
        },
        p_offerings: [
          {
            room_type: "bedspace",
            label: "Bedspace A",
            monthly_price: 1600,
            available_slots: 3,
            occupancy_policy: "any_gender",
            has_aircon: false,
            private_bathroom: false,
          },
        ],
        p_photos: { delete_ids: [], updates: [], inserts: [] },
        p_moderation_event_type: "owner_edited",
        p_operation_id: abortedOpId,
        p_staged_paths: [],
        p_retired_paths: [],
      });
      check(
        "positive flow: update_owner_listing_atomic rejects cleanup-claimed/aborted operation with PT409",
        publishAbortedOp.error?.code === "PT409"
          && /listing_operation_not_staged/i.test(publishAbortedOp.error?.message ?? ""),
        publishAbortedOp.error?.message ?? "unexpectedly succeeded",
      );

      const updateResult = await service.rpc("update_owner_listing_atomic", {
        p_listing_id: disposableListing.id,
        p_owner_id: approvedOwnerProfile.id,
        p_actor_id: approveUserId,
        p_expected_status: disposableListing.status,
        p_expected_updated_at: disposableListing.updated_at,
        p_requires_review: true,
        p_listing_patch: {
          name: `QA Listing Updated ${runId}`,
          description: "Updated disposable listing",
          address_line: "QA Lane, Baybay",
          latitude: 10.7445,
          longitude: 124.7921,
          price_min: 1600,
          price_max: 1600,
          available_slots: 3,
          room_types: ["bedspace"],
          occupancy_policies: ["any_gender"],
          safety_features: ["cctv"],
          mobile_carriers: [],
        },
        p_offerings: [
          {
            room_type: "bedspace",
            label: "Bedspace A",
            monthly_price: 1600,
            available_slots: 3,
            occupancy_policy: "any_gender",
            has_aircon: false,
            private_bathroom: false,
          },
        ],
        p_photos: { delete_ids: [], updates: [], inserts: [] },
        p_moderation_event_type: "owner_resubmitted_for_review",
        p_operation_id: operationId,
        p_staged_paths: [],
        p_retired_paths: [],
      });
      const updatedRow = Array.isArray(updateResult.data) ? updateResult.data[0] : updateResult.data;
      const { data: receipt } = await service
        .from("owner_listing_write_operations")
        .select("operation_id,commit_outcome,cleanup_status")
        .eq("operation_id", operationId)
        .single();
      const cleanupToken = randomUUID();
      const cleanupClaim = await service.rpc("claim_single_owner_listing_operation_cleanup", {
        p_operation_id: operationId,
        p_claim_token: cleanupToken,
        p_abort_if_pending: false,
        p_now: new Date().toISOString(),
      });
      const cleanupComplete = await service.rpc("complete_owner_listing_write_operation_cleanup", {
        p_operation_id: operationId,
        p_claim_token: cleanupToken,
        p_now: new Date().toISOString(),
      });
      const { data: reconciledReceipt } = await service
        .from("owner_listing_write_operations")
        .select("commit_outcome,cleanup_status")
        .eq("operation_id", operationId)
        .single();
      check(
        "positive flow: update_owner_listing_atomic commits and cleanup claim/complete keeps commit_outcome independent of cleanup_status",
        !updateResult.error
          && updatedRow?.status === "pending_review"
          && receipt?.commit_outcome === "committed"
          && receipt?.cleanup_status === "pending"
          && !cleanupClaim.error
          && Array.isArray(cleanupClaim.data)
          && cleanupClaim.data.length === 1
          && !cleanupComplete.error
          && cleanupComplete.data === true
          && reconciledReceipt?.commit_outcome === "committed"
          && reconciledReceipt?.cleanup_status === "reconciled",
        updateResult.error?.message
          ?? JSON.stringify({ updatedRow, receipt, cleanupClaim, cleanupComplete, reconciledReceipt }),
      );

      const nullRevMod = await service.rpc("moderate_boarding_house_listing", {
        p_listing_id: disposableListing.id,
        p_action: "publish",
        p_actor_id: adminUserId,
        p_note: null,
        p_expected_updated_at: null,
      });
      const staleRevMod = await service.rpc("moderate_boarding_house_listing", {
        p_listing_id: disposableListing.id,
        p_action: "publish",
        p_actor_id: adminUserId,
        p_note: null,
        p_expected_updated_at: "2020-01-01T00:00:00Z",
      });
      const validRevMod = await service.rpc("moderate_boarding_house_listing", {
        p_listing_id: disposableListing.id,
        p_action: "publish",
        p_actor_id: adminUserId,
        p_note: "QA publish",
        p_expected_updated_at: updatedRow?.updated_at,
      });
      const { data: publishedListing } = await service
        .from("boarding_house_listings")
        .select("status,verification_status")
        .eq("id", disposableListing.id)
        .single();

      check(
        "positive flow: moderate_boarding_house_listing enforces mandatory revision (22023/PT409) and publishes exact revision",
        nullRevMod.error?.code === "22023"
          && staleRevMod.error?.code === "PT409"
          && !validRevMod.error
          && publishedListing?.status === "published"
          && publishedListing?.verification_status === "verified",
        JSON.stringify({
          nullCode: nullRevMod.error?.code,
          staleCode: staleRevMod.error?.code,
          validError: validRevMod.error?.message,
          publishedListing,
        }),
      );
    }
  } finally {
    if (createdListingIds.length > 0) {
      await service.from("boarding_house_listings").delete().in("id", createdListingIds);
    }
    if (createdApplicationIds.length > 0) {
      await service
        .from("owner_verification_documents")
        .delete()
        .in("application_id", createdApplicationIds);
      await service.from("owner_applications").delete().in("id", createdApplicationIds);
    }
    for (const userId of createdUserIds) {
      await service.from("app_user_roles").delete().eq("user_id", userId);
      await service.from("owner_profiles").delete().eq("user_id", userId);
      await service.auth.admin.deleteUser(userId);
    }
  }

  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed > 0 ? 1 : 0);
}

main().catch((error) => {
  console.error(`RLS test harness error: ${error.message}`);
  process.exit(2);
});
