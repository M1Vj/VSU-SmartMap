// Local-only populated pre-v2 upgrade verification harness.
// Resets the disposable local Supabase database strictly to the migration right
// before `20261204000000_v2_security_and_atomicity.sql`, seeds realistic legacy
// pre-v2 records, applies the v2 migration on top via `supabase migration up`,
// and verifies legacy reconciliation, quarantine, withdrawal, and locked
// ADD_ROOM / EDIT_ROOM suggestion authority.

import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createClient } from "@supabase/supabase-js";
import { assertLocalSupabaseUrl, parseSupabaseEnv } from "../dev/local-supabase.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, "../..");
const MIGRATIONS_DIR = join(ROOT, "supabase/migrations");
const V2_MIGRATION_FILE = "20261204000000_v2_security_and_atomicity.sql";
const PASSWORD = "LocalSmartMap123!";
const LOCAL_LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "::1", "[::1]"]);

function findPreV2MigrationVersion() {
  const files = readdirSync(MIGRATIONS_DIR)
    .filter((file) => file.endsWith(".sql"))
    .sort();
  const v2Index = files.indexOf(V2_MIGRATION_FILE);
  if (v2Index <= 0) {
    throw new Error(`Unable to determine migration immediately preceding ${V2_MIGRATION_FILE}.`);
  }
  const previousFile = files[v2Index - 1];
  const match = previousFile.match(/^(\d+)_/);
  if (!match) {
    throw new Error(`Unexpected migration filename format: ${previousFile}`);
  }
  return match[1];
}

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
  delete pgEnv.DATABASE_URL;
  return pgEnv;
}

function querySqlRows(sql, apiUrl) {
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
    return {
      url: assertLocalSupabaseUrl(process.env.NEXT_PUBLIC_SUPABASE_URL),
      serviceKey: process.env.SUPABASE_SERVICE_ROLE_KEY,
    };
  }

  const output = execFileSync("npx", ["--yes", "supabase@2.107.0", "status", "-o", "env"], {
    cwd: ROOT,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
  const env = parseSupabaseEnv(output);
  return {
    url: assertLocalSupabaseUrl(env.API_URL),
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

async function main() {
  const { url, serviceKey } = localEnvironment();
  if (!serviceKey) throw new Error("Local Supabase service_role key is unavailable.");

  const preV2Version = findPreV2MigrationVersion();
  console.log(`Populated pre-v2 upgrade verification (resetting to ${preV2Version})\n`);

  execFileSync(
    "npx",
    ["--yes", "supabase@2.107.0", "db", "reset", "--local", "--no-seed", "--version", preV2Version],
    { cwd: ROOT, stdio: "inherit" },
  );

  // Confirm we are strictly on the pre-v2 schema before seeding legacy data.
  const preV2Columns = querySqlRows(
    `SELECT column_name FROM information_schema.columns
     WHERE table_schema = 'public'
       AND table_name = 'owner_verification_documents'
       AND column_name = 'upload_state';`,
    url,
  );
  check(
    "pre-v2 schema confirmed (owner_verification_documents.upload_state does not exist yet)",
    preV2Columns.length === 0,
    preV2Columns.join(","),
  );

  const service = createClient(url, serviceKey, { auth: { persistSession: false } });
  const runId = randomUUID().slice(0, 8);
  const deleteAfter = new Date(Date.now() + 90 * 86_400_000).toISOString();

  // Seed disposable users on the pre-v2 database.
  const createDisposableUser = async (prefix) => {
    const res = await service.auth.admin.createUser({
      email: `upgrade-${prefix}-${runId}@smartmap.example`,
      password: PASSWORD,
      email_confirm: true,
    });
    if (res.error || !res.data.user) {
      throw new Error(`Unable to seed ${prefix} user: ${res.error?.message}`);
    }
    return res.data.user.id;
  };

  const adminUserId = await createDisposableUser("admin");
  const validApplicantId = await createDisposableUser("valid");
  const invalidApplicantId = await createDisposableUser("invalid");

  // 1. Valid legacy pending application with 2 real retained Storage objects.
  const { data: validApp, error: validAppErr } = await service
    .from("owner_applications")
    .insert({
      user_id: validApplicantId,
      display_name: `Legacy Valid Owner ${runId}`,
      phone: "09171110001",
      email: `upgrade-valid-${runId}@smartmap.example`,
      authority_notes: "Legacy pending application with retained documents",
      status: "pending",
    })
    .select("id")
    .single();
  if (validAppErr || !validApp) throw new Error(`Seed valid legacy app failed: ${validAppErr?.message}`);

  const validIdentityPath = `${validApplicantId}/${validApp.id}/identity-1720000000001-id.pdf`;
  const validAuthorityPath = `${validApplicantId}/${validApp.id}/authority-1720000000002-permit.pdf`;
  const pdfBlob = new Blob([new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34])], {
    type: "application/pdf",
  });

  for (const path of [validIdentityPath, validAuthorityPath]) {
    const upload = await service.storage
      .from("boarding-house-verification")
      .upload(path, pdfBlob, { contentType: "application/pdf", upsert: false });
    if (upload.error) throw new Error(`Seed legacy storage object failed (${path}): ${upload.error.message}`);
  }

  const { error: validDocsErr } = await service.from("owner_verification_documents").insert([
    {
      application_id: validApp.id,
      user_id: validApplicantId,
      storage_bucket: "boarding-house-verification",
      storage_path: validIdentityPath,
      original_filename: "id.pdf",
      mime_type: "application/pdf",
      size_bytes: 8,
      delete_after: deleteAfter,
    },
    {
      application_id: validApp.id,
      user_id: validApplicantId,
      storage_bucket: "boarding-house-verification",
      storage_path: validAuthorityPath,
      original_filename: "permit.pdf",
      mime_type: "application/pdf",
      size_bytes: 8,
      delete_after: deleteAfter,
    },
  ]);
  if (validDocsErr) throw new Error(`Seed valid legacy docs failed: ${validDocsErr.message}`);

  // 2. Incomplete/invalid legacy pending application (1 missing Storage object + 1 foreign invalid path).
  const { data: invalidApp, error: invalidAppErr } = await service
    .from("owner_applications")
    .insert({
      user_id: invalidApplicantId,
      display_name: `Legacy Invalid Owner ${runId}`,
      phone: "09171110002",
      email: `upgrade-invalid-${runId}@smartmap.example`,
      authority_notes: "Legacy pending application with missing/foreign documents",
      status: "pending",
    })
    .select("id")
    .single();
  if (invalidAppErr || !invalidApp) throw new Error(`Seed invalid legacy app failed: ${invalidAppErr?.message}`);

  const missingObjectDocId = randomUUID();
  const foreignPathDocId = randomUUID();
  const { error: invalidDocsErr } = await service.from("owner_verification_documents").insert([
    {
      id: missingObjectDocId,
      application_id: invalidApp.id,
      user_id: invalidApplicantId,
      storage_bucket: "boarding-house-verification",
      storage_path: `${invalidApplicantId}/${invalidApp.id}/identity-1720000000010-missing.pdf`,
      original_filename: "missing.pdf",
      mime_type: "application/pdf",
      size_bytes: 128,
      delete_after: deleteAfter,
    },
    {
      id: foreignPathDocId,
      application_id: invalidApp.id,
      user_id: invalidApplicantId,
      storage_bucket: "boarding-house-verification",
      storage_path: "foreign-owner/other-app/authority-1-hijack.pdf",
      original_filename: "hijack.pdf",
      mime_type: "application/pdf",
      size_bytes: 128,
      delete_after: deleteAfter,
    },
  ]);
  if (invalidDocsErr) throw new Error(`Seed invalid legacy docs failed: ${invalidDocsErr.message}`);

  // 3. Seed facilities, rooms, and legacy ADD_ROOM / EDIT_ROOM suggestions.
  const { data: facA, error: facAErr } = await service
    .from("facilities")
    .insert({
      name: `Upgrade Facility A ${runId}`,
      slug: `upgrade-fac-a-${runId}`,
      category: "academic",
      has_rooms: true,
      latitude: 10.7445,
      longitude: 124.7921,
    })
    .select("id, updated_at, created_at")
    .single();
  const { data: facB, error: facBErr } = await service
    .from("facilities")
    .insert({
      name: `Upgrade Facility B ${runId}`,
      slug: `upgrade-fac-b-${runId}`,
      category: "academic",
      has_rooms: true,
      latitude: 10.7455,
      longitude: 124.7931,
    })
    .select("id, updated_at, created_at")
    .single();
  if (facAErr || !facA || facBErr || !facB) {
    throw new Error(`Seed facilities failed: ${facAErr?.message ?? facBErr?.message}`);
  }

  const { data: roomA, error: roomAErr } = await service
    .from("rooms")
    .insert({
      facility_id: facA.id,
      room_code: `UPG-A1-${runId}`,
      name: "Original Room A1",
      floor: 1,
    })
    .select("id, updated_at, created_at")
    .single();
  const { data: roomB, error: roomBErr } = await service
    .from("rooms")
    .insert({
      facility_id: facA.id,
      room_code: `UPG-A2-${runId}`,
      name: "Other Room A2",
      floor: 2,
    })
    .select("id, updated_at, created_at")
    .single();
  if (roomAErr || !roomA || roomBErr || !roomB) {
    throw new Error(`Seed rooms failed: ${roomAErr?.message ?? roomBErr?.message}`);
  }

  const { data: legacyAddRoom, error: addRoomSugErr } = await service
    .from("suggestions")
    .insert({
      type: "ADD_ROOM",
      status: "PENDING",
      target_id: null,
      payload: {
        facilityId: facA.id,
        roomCode: `UPG-NEW-${runId}`,
        name: "Legacy Added Room",
        floor: 2,
      },
    })
    .select("id, updated_at, created_at")
    .single();

  const { data: legacyEditRoom, error: editRoomSugErr } = await service
    .from("suggestions")
    .insert({
      type: "EDIT_ROOM",
      status: "PENDING",
      target_id: facA.id,
      payload: {
        roomId: roomA.id,
        facilityId: facA.id,
        roomCode: `UPG-A1-${runId}`,
        name: "Renamed Room A1",
      },
    })
    .select("id, updated_at, created_at")
    .single();
  if (addRoomSugErr || !legacyAddRoom || editRoomSugErr || !legacyEditRoom) {
    throw new Error(`Seed legacy suggestions failed: ${addRoomSugErr?.message ?? editRoomSugErr?.message}`);
  }

  // Apply v2 migration on top of the populated pre-v2 database!
  console.log("Applying v2 security migration on populated pre-v2 database...\n");
  execFileSync("npx", ["--yes", "supabase@2.107.0", "migration", "up", "--local"], {
    cwd: ROOT,
    stdio: "inherit",
  });

  // Assert 1: Valid retained legacy docs reconciled to confirmed + approvable.
  const { data: reconciledValidDocs } = await service
    .from("owner_verification_documents")
    .select("upload_state, uploaded_at")
    .eq("application_id", validApp.id);
  const approveValid = await service.rpc("approve_owner_application", {
    p_application_id: validApp.id,
    p_reviewer_id: adminUserId,
    p_reviewer_note: "Approved after v2 upgrade",
  });
  check(
    "upgrade reconciles retained valid legacy docs to confirmed/uploaded_at and allows approval",
    (reconciledValidDocs ?? []).length === 2
      && (reconciledValidDocs ?? []).every(
        (d) => d.upload_state === "confirmed" && d.uploaded_at !== null,
      )
      && !approveValid.error,
    approveValid.error?.message ?? JSON.stringify(reconciledValidDocs),
  );

  // Assert 2: Missing-object & foreign-path legacy docs stay unconfirmed/quarantined, block approval, and safely withdraw.
  const { data: invalidDocsAfter } = await service
    .from("owner_verification_documents")
    .select("id, upload_state, uploaded_at")
    .eq("application_id", invalidApp.id);
  const missingDocRow = (invalidDocsAfter ?? []).find((d) => d.id === missingObjectDocId);
  const foreignDocRow = (invalidDocsAfter ?? []).find((d) => d.id === foreignPathDocId);

  const approveInvalid = await service.rpc("approve_owner_application", {
    p_application_id: invalidApp.id,
    p_reviewer_id: adminUserId,
    p_reviewer_note: "Must fail",
  });
  const cancelInvalid = await service.rpc("cancel_pending_owner_application_atomic", {
    p_application_id: invalidApp.id,
    p_user_id: invalidApplicantId,
    p_reason: "Applicant withdraws incomplete legacy app",
  });
  const cancelledReturnedIds = (Array.isArray(cancelInvalid.data) ? cancelInvalid.data : []).map(
    (r) => r.id,
  );
  check(
    "upgrade leaves missing-object doc unconfirmed, quarantines foreign path, blocks approval, and safely withdraws without returning quarantined path",
    missingDocRow?.uploaded_at === null
      && foreignDocRow?.upload_state === "quarantined"
      && foreignDocRow?.uploaded_at === null
      && Boolean(approveInvalid.error)
      && !cancelInvalid.error
      && !cancelledReturnedIds.includes(foreignPathDocId),
    JSON.stringify({
      missingDocRow,
      foreignDocRow,
      approveInvalidErr: approveInvalid.error?.message,
      cancelErr: cancelInvalid.error?.message,
      cancelledReturnedIds,
    }),
  );

  // Assert 3: Legacy ADD_ROOM (target_id IS NULL) enforces canonical locked payload->>'facilityId' strictly in SQL.
  const facARev = facA.updated_at ?? facA.created_at;
  const facBRev = facB.updated_at ?? facB.created_at;
  const addRoomSugRev = legacyAddRoom.updated_at ?? legacyAddRoom.created_at;

  const spoofedAddRoom = await service.rpc("approve_map_suggestion_atomic", {
    p_suggestion_id: legacyAddRoom.id,
    p_reviewer_id: adminUserId,
    p_facility_payload: null,
    p_room_payload: {
      facility_id: facB.id,
      room_code: `UPG-NEW-${runId}`,
      name: "Hijacked Facility Room",
    },
    p_target_room_id: null,
    p_expected_suggestion_type: "ADD_ROOM",
    p_expected_suggestion_revision: addRoomSugRev,
    p_expected_parent_facility_id: facB.id,
    p_expected_target_updated_at: facBRev,
  });
  const validAddRoom = await service.rpc("approve_map_suggestion_atomic", {
    p_suggestion_id: legacyAddRoom.id,
    p_reviewer_id: adminUserId,
    p_facility_payload: null,
    p_room_payload: {
      facility_id: facA.id,
      room_code: `UPG-NEW-${runId}`,
      name: "Legacy Added Room",
      floor: 2,
    },
    p_target_room_id: null,
    p_expected_suggestion_type: "ADD_ROOM",
    p_expected_suggestion_revision: addRoomSugRev,
    p_expected_parent_facility_id: facA.id,
    p_expected_target_updated_at: facARev,
  });
  check(
    "legacy ADD_ROOM (target_id NULL) rejects spoofed facility_id (40001) and approves exact canonical locked facility",
    spoofedAddRoom.error?.code === "40001"
      && !validAddRoom.error,
    JSON.stringify({
      spoofedCode: spoofedAddRoom.error?.code,
      spoofedMsg: spoofedAddRoom.error?.message,
      validErr: validAddRoom.error?.message,
    }),
  );

  // Assert 4: Legacy EDIT_ROOM (target_id = facility_id, payload->>'roomId' = roomA.id) enforces canonical locked roomId.
  const roomARev = roomA.updated_at ?? roomA.created_at;
  const roomBRev = roomB.updated_at ?? roomB.created_at;
  const editRoomSugRev = legacyEditRoom.updated_at ?? legacyEditRoom.created_at;

  const spoofedEditRoom = await service.rpc("approve_map_suggestion_atomic", {
    p_suggestion_id: legacyEditRoom.id,
    p_reviewer_id: adminUserId,
    p_facility_payload: null,
    p_room_payload: { name: "Wrong Room Overwrite" },
    p_target_room_id: roomB.id,
    p_expected_suggestion_type: "EDIT_ROOM",
    p_expected_suggestion_revision: editRoomSugRev,
    p_expected_parent_facility_id: facA.id,
    p_expected_target_updated_at: roomBRev,
  });
  const validEditRoom = await service.rpc("approve_map_suggestion_atomic", {
    p_suggestion_id: legacyEditRoom.id,
    p_reviewer_id: adminUserId,
    p_facility_payload: null,
    p_room_payload: { name: "Renamed Room A1" },
    p_target_room_id: roomA.id,
    p_expected_suggestion_type: "EDIT_ROOM",
    p_expected_suggestion_revision: editRoomSugRev,
    p_expected_parent_facility_id: facA.id,
    p_expected_target_updated_at: roomARev,
  });
  check(
    "legacy EDIT_ROOM (target_id = facility_id) rejects wrong target room (40001) and approves exact canonical locked room",
    spoofedEditRoom.error?.code === "40001"
      && !validEditRoom.error,
    JSON.stringify({
      spoofedCode: spoofedEditRoom.error?.code,
      spoofedMsg: spoofedEditRoom.error?.message,
      validErr: validEditRoom.error?.message,
    }),
  );

  // Assert 5: Post-upgrade schema has mutually exclusive listing-op columns, bug claim columns,
  // and never-age-out verification document completion behavior.
  const newColumns = querySqlRows(
    `SELECT table_name || '.' || column_name
     FROM information_schema.columns
     WHERE table_schema = 'public'
       AND (
         (table_name = 'owner_listing_write_operations' AND column_name IN ('commit_outcome', 'cleanup_status', 'cleanup_claim_token', 'cleanup_claimed_at'))
         OR (table_name = 'bug_reports' AND column_name IN ('screenshot_migration_claim_token', 'screenshot_migration_claimed_at'))
       )
     ORDER BY 1;`,
    url,
  );
  check(
    "upgrade creates owner_listing_write_operations claim/outcome columns and bug_reports screenshot claim columns",
    newColumns.length === 6,
    newColumns.join(", "),
  );

  console.log(`\nPopulated pre-v2 upgrade verification: ${passed} passed, ${failed} failed`);
  process.exit(failed > 0 ? 1 : 0);
}

main().catch((error) => {
  console.error(`Populated pre-v2 upgrade verification failed: ${error.message}`);
  process.exit(1);
});
