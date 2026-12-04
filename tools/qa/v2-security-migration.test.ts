import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const migrationUrl = new URL(
  "../../supabase/migrations/20261204000000_v2_security_and_atomicity.sql",
  import.meta.url,
);

async function migrationSql() {
  return (await readFile(migrationUrl, "utf8"))
    .replaceAll(/\s+/g, " ")
    .trim();
}

test("v2 security migration creates private bug-report-screenshots bucket and strict path constraint", async () => {
  const sql = await migrationSql();
  assert.match(
    sql,
    /INSERT INTO storage\.buckets \(id, name, public, file_size_limit, allowed_mime_types\) VALUES \( 'bug-report-screenshots', 'bug-report-screenshots', false, 5242880, ARRAY\['image\/webp', 'image\/jpeg', 'image\/png'\] \)/,
  );
  for (const policy of [
    "Public read bug-report-screenshots",
    "Authenticated read bug-report-screenshots",
    "Authenticated upload bug-report-screenshots",
    "Authenticated update bug-report-screenshots",
    "Authenticated delete bug-report-screenshots",
  ]) {
    assert.match(sql, new RegExp(`DROP POLICY IF EXISTS "${policy}" ON storage\\.objects`));
  }
  assert.match(
    sql,
    /ALTER TABLE public\.bug_reports ADD COLUMN IF NOT EXISTS screenshot_object_path TEXT, ADD COLUMN IF NOT EXISTS screenshot_migration_claim_token UUID, ADD COLUMN IF NOT EXISTS screenshot_migration_claimed_at TIMESTAMPTZ/,
  );
  assert.match(
    sql,
    /bug_reports_screenshot_object_path_check CHECK \( screenshot_object_path IS NULL OR screenshot_object_path ~ '\^\[0-9a-f-\]\{36\}\/\[0-9a-f-\]\{36\}\\\.webp\$' \)/,
  );
  assert.match(
    sql,
    /bug_reports_screenshot_migration_claim_pair_check CHECK \( \(screenshot_migration_claim_token IS NULL\) = \(screenshot_migration_claimed_at IS NULL\) \)/,
  );
  assert.match(
    sql,
    /CREATE OR REPLACE FUNCTION public\.claim_bug_screenshot_migration\( p_bug_id UUID, p_claim_token UUID, p_lease_seconds INTEGER DEFAULT 900 \) RETURNS BOOLEAN[\s\S]*SECURITY DEFINER SET search_path = ''/,
  );
  assert.match(
    sql,
    /REVOKE ALL ON FUNCTION public\.claim_bug_screenshot_migration\(UUID, UUID, INTEGER\) FROM PUBLIC, anon, authenticated, service_role/,
  );
  assert.match(
    sql,
    /GRANT EXECUTE ON FUNCTION public\.claim_bug_screenshot_migration\(UUID, UUID, INTEGER\) TO service_role/,
  );
  assert.match(
    sql,
    /CREATE OR REPLACE FUNCTION public\.release_bug_screenshot_migration\( p_bug_id UUID, p_claim_token UUID \) RETURNS BOOLEAN[\s\S]*SECURITY DEFINER SET search_path = ''/,
  );
  assert.match(
    sql,
    /REVOKE ALL ON FUNCTION public\.release_bug_screenshot_migration\(UUID, UUID\) FROM PUBLIC, anon, authenticated, service_role/,
  );
  assert.match(
    sql,
    /GRANT EXECUTE ON FUNCTION public\.release_bug_screenshot_migration\(UUID, UUID\) TO service_role/,
  );
  assert.match(
    sql,
    /CREATE OR REPLACE FUNCTION public\.claim_bug_report_for_admin_delete\( p_bug_id UUID, p_claim_token UUID, p_lease_seconds INTEGER DEFAULT 900 \) RETURNS TABLE \( id UUID, screenshot_url TEXT, screenshot_object_path TEXT \)[\s\S]*SECURITY DEFINER SET search_path = ''/,
  );
  assert.match(
    sql,
    /RAISE EXCEPTION 'bug_screenshot_migration_in_progress' USING ERRCODE = 'PT409'/,
  );
  assert.match(
    sql,
    /REVOKE ALL ON FUNCTION public\.claim_bug_report_for_admin_delete\(UUID, UUID, INTEGER\) FROM PUBLIC, anon, authenticated, service_role/,
  );
  assert.match(
    sql,
    /GRANT EXECUTE ON FUNCTION public\.claim_bug_report_for_admin_delete\(UUID, UUID, INTEGER\) TO service_role/,
  );
});

test("v2 security migration enforces single strict verification path contract, upload fence, positive metadata reconciliation, quarantine, and retention claim hardening", async () => {
  const sql = await migrationSql();
  assert.match(
    sql,
    /ALTER TABLE public\.owner_verification_documents ADD COLUMN IF NOT EXISTS uploaded_at TIMESTAMPTZ, ADD COLUMN IF NOT EXISTS upload_state TEXT NOT NULL DEFAULT 'uploading', ADD COLUMN IF NOT EXISTS upload_started_at TIMESTAMPTZ, ADD COLUMN IF NOT EXISTS cleanup_absence_checks INTEGER NOT NULL DEFAULT 0, ADD COLUMN IF NOT EXISTS cleanup_last_checked_at TIMESTAMPTZ/,
  );
  assert.match(
    sql,
    /owner_verification_documents_upload_state_check CHECK \( upload_state IN \('uploading', 'confirmed', 'upload_failed', 'quarantined'\) \)/,
  );
  assert.match(
    sql,
    /CREATE OR REPLACE FUNCTION public\.is_valid_owner_verification_document_binding\( p_bucket TEXT, p_path TEXT, p_user_id UUID, p_application_id UUID \) RETURNS BOOLEAN LANGUAGE sql IMMUTABLE SET search_path = ''/,
  );
  assert.match(sql, /p_path NOT LIKE '%\.\.%'/);
  assert.match(sql, /\/\(identity\|authority\)-\[0-9\]\{1,16\}-\[a-z0-9\.-\]\+\$/);
  assert.match(
    sql,
    /REVOKE ALL ON FUNCTION public\.is_valid_owner_verification_document_binding\(TEXT, TEXT, UUID, UUID\) FROM PUBLIC, anon, authenticated, service_role/,
  );
  assert.match(
    sql,
    /GRANT EXECUTE ON FUNCTION public\.is_valid_owner_verification_document_binding\(TEXT, TEXT, UUID, UUID\) TO service_role/,
  );

  // Migration quarantines unmatched rows without deleting any Storage object.
  assert.match(
    sql,
    /UPDATE public\.owner_verification_documents AS doc SET upload_state = 'quarantined', uploaded_at = NULL WHERE NOT public\.is_valid_owner_verification_document_binding/,
  );

  // Verified evidence reconciliation requires strict path binding AND positive trustworthy metadata size (NO IS NULL escape hatch!).
  assert.match(
    sql,
    /UPDATE public\.owner_verification_documents AS doc SET uploaded_at = COALESCE\(obj\.created_at, doc\.created_at, pg_catalog\.now\(\)\), upload_state = 'confirmed' FROM public\.owner_applications AS app JOIN storage\.objects AS obj ON obj\.bucket_id = 'boarding-house-verification'/,
  );
  assert.match(sql, /AND app\.status = 'pending'::public\.owner_application_status/);
  assert.match(sql, /AND obj\.name = doc\.storage_path/);
  assert.match(sql, /AND doc\.uploaded_at IS NULL/);
  assert.match(sql, /AND \(obj\.metadata->>'size'\) IS NOT NULL AND \(obj\.metadata->>'size'\) ~ '\^\[1-9\]\[0-9\]\*\$'/);
  assert.doesNotMatch(
    sql,
    /\(obj\.metadata->>'size'\) IS NULL/,
    "reconciliation must never allow NULL/unknown object size",
  );

  assert.match(
    sql,
    /DROP POLICY IF EXISTS "Users can create their own verification document rows" ON public\.owner_verification_documents/,
  );
  assert.match(
    sql,
    /DROP POLICY IF EXISTS "Admins can manage verification document rows" ON public\.owner_verification_documents/,
  );
  assert.match(
    sql,
    /REVOKE INSERT, UPDATE, DELETE ON TABLE public\.owner_verification_documents FROM anon, authenticated/,
  );
  assert.match(
    sql,
    /DROP POLICY IF EXISTS "Owners can upload private verification documents" ON storage\.objects/,
  );
  assert.match(
    sql,
    /CREATE OR REPLACE FUNCTION public\.approve_owner_application\( p_application_id UUID, p_reviewer_id UUID, p_reviewer_note TEXT DEFAULT NULL \)[\s\S]*SECURITY DEFINER SET search_path = ''/,
  );
  assert.match(sql, /FROM public\.owner_applications WHERE id = p_application_id FOR UPDATE/);
  const confirmedStateChecks = sql.match(/doc\.upload_state = 'confirmed' AND doc\.uploaded_at IS NOT NULL/g) ?? [];
  assert.equal(confirmedStateChecks.length, 2, "both identity and authority queries must require upload_state = 'confirmed' and uploaded_at IS NOT NULL");
  assert.match(sql, /\/identity-\[0-9\]\{1,16\}-\[a-z0-9\.-\]\+\$/);
  assert.match(sql, /\/authority-\[0-9\]\{1,16\}-\[a-z0-9\.-\]\+\$/);
  assert.match(sql, /IF NOT \(v_has_identity AND v_has_authority\) THEN RAISE EXCEPTION/);
  assert.match(
    sql,
    /REVOKE ALL ON FUNCTION public\.approve_owner_application\(UUID, UUID, TEXT\) FROM PUBLIC, anon, authenticated, service_role/,
  );
  assert.match(
    sql,
    /GRANT EXECUTE ON FUNCTION public\.approve_owner_application\(UUID, UUID, TEXT\) TO service_role/,
  );

  // Durable upload fence RPC under owner_applications FOR UPDATE lock.
  assert.match(
    sql,
    /CREATE OR REPLACE FUNCTION public\.begin_owner_verification_document_upload_atomic\( p_application_id UUID, p_user_id UUID, p_document_id UUID, p_storage_path TEXT, p_original_filename TEXT, p_mime_type TEXT, p_size_bytes BIGINT, p_delete_after TIMESTAMPTZ \)[\s\S]*SECURITY DEFINER SET search_path = ''/,
  );
  assert.match(
    sql,
    /REVOKE ALL ON FUNCTION public\.begin_owner_verification_document_upload_atomic\( UUID, UUID, UUID, TEXT, TEXT, TEXT, BIGINT, TIMESTAMPTZ \) FROM PUBLIC, anon, authenticated, service_role/,
  );
  assert.match(
    sql,
    /GRANT EXECUTE ON FUNCTION public\.begin_owner_verification_document_upload_atomic\( UUID, UUID, UUID, TEXT, TEXT, TEXT, BIGINT, TIMESTAMPTZ \) TO service_role/,
  );

  // Confirm and cancel RPCs share the exact same owner_applications FOR UPDATE lock.
  assert.match(
    sql,
    /CREATE OR REPLACE FUNCTION public\.confirm_owner_verification_document_atomic\( p_application_id UUID, p_user_id UUID, p_document_id UUID \)[\s\S]*SECURITY DEFINER SET search_path = ''/,
  );
  assert.match(sql, /SET uploaded_at = pg_catalog\.now\(\), upload_state = 'confirmed'/);
  assert.match(sql, /AND upload_state = 'uploading'/);
  assert.match(
    sql,
    /REVOKE ALL ON FUNCTION public\.confirm_owner_verification_document_atomic\(UUID, UUID, UUID\) FROM PUBLIC, anon, authenticated, service_role/,
  );
  assert.match(
    sql,
    /GRANT EXECUTE ON FUNCTION public\.confirm_owner_verification_document_atomic\(UUID, UUID, UUID\) TO service_role/,
  );

  assert.match(
    sql,
    /CREATE OR REPLACE FUNCTION public\.cancel_pending_owner_application_atomic\( p_application_id UUID, p_user_id UUID, p_reason TEXT DEFAULT NULL \) RETURNS TABLE \( id UUID, storage_bucket TEXT, storage_path TEXT, upload_state TEXT, can_delete_immediately BOOLEAN \)[\s\S]*SECURITY DEFINER SET search_path = ''/,
  );
  assert.match(sql, /SET status = 'withdrawn'::public\.owner_application_status/);
  assert.match(
    sql,
    /\(doc\.upload_state IN \('confirmed', 'upload_failed'\)\) AS can_delete_immediately/,
  );
  assert.match(
    sql,
    /REVOKE ALL ON FUNCTION public\.cancel_pending_owner_application_atomic\(UUID, UUID, TEXT\) FROM PUBLIC, anon, authenticated, service_role/,
  );
  assert.match(
    sql,
    /GRANT EXECUTE ON FUNCTION public\.cancel_pending_owner_application_atomic\(UUID, UUID, TEXT\) TO service_role/,
  );

  // Retention claim RPC enforces strict binding, skips quarantined rows, applies a 10-minute grace window
  // with created_at fallback, and returns created_at + upload_state + absence metadata.
  assert.match(
    sql,
    /CREATE OR REPLACE FUNCTION public\.claim_expired_verification_documents\( p_now TIMESTAMPTZ, p_limit INTEGER DEFAULT 100, p_lease_seconds INTEGER DEFAULT 900 \) RETURNS TABLE \( id UUID, user_id UUID, application_id UUID, storage_bucket TEXT, storage_path TEXT, claim_token UUID, upload_state TEXT, cleanup_absence_checks INTEGER, cleanup_last_checked_at TIMESTAMPTZ, upload_started_at TIMESTAMPTZ, created_at TIMESTAMPTZ \)[\s\S]*SECURITY DEFINER SET search_path = ''/,
  );
  assert.match(sql, /AND document\.upload_state <> 'quarantined'/);
  assert.match(sql, /COALESCE\(document\.upload_started_at, document\.created_at, document\.delete_after\) < p_now - INTERVAL '10 minutes'/);
  assert.match(
    sql,
    /REVOKE ALL ON FUNCTION public\.claim_expired_verification_documents\(TIMESTAMPTZ, INTEGER, INTEGER\) FROM PUBLIC, anon, authenticated, service_role/,
  );
  assert.match(
    sql,
    /GRANT EXECUTE ON FUNCTION public\.claim_expired_verification_documents\(TIMESTAMPTZ, INTEGER, INTEGER\) TO service_role/,
  );

  // Durable absence-check tombstone RPC and never-age-out completion RPC.
  assert.match(
    sql,
    /CREATE OR REPLACE FUNCTION public\.record_verification_document_absence_check\( p_document_id UUID, p_claim_token UUID, p_now TIMESTAMPTZ DEFAULT pg_catalog\.now\(\), p_recheck_delay INTERVAL DEFAULT INTERVAL '24 hours' \)[\s\S]*SECURITY DEFINER SET search_path = ''/,
  );
  assert.match(sql, /SET cleanup_absence_checks = cleanup_absence_checks \+ 1, cleanup_last_checked_at = p_now, deletion_started_at = NULL, deletion_claim_token = NULL, delete_after = p_now \+ p_recheck_delay/);
  assert.match(
    sql,
    /REVOKE ALL ON FUNCTION public\.record_verification_document_absence_check\(UUID, UUID, TIMESTAMPTZ, INTERVAL\) FROM PUBLIC, anon, authenticated, service_role/,
  );
  assert.match(
    sql,
    /GRANT EXECUTE ON FUNCTION public\.record_verification_document_absence_check\(UUID, UUID, TIMESTAMPTZ, INTERVAL\) TO service_role/,
  );

  assert.match(
    sql,
    /CREATE OR REPLACE FUNCTION public\.complete_verification_document_deletion\( p_document_id UUID, p_claim_token UUID, p_object_confirmed_removed BOOLEAN DEFAULT false \)[\s\S]*SECURITY DEFINER SET search_path = ''/,
  );
  assert.match(
    sql,
    /IF v_doc\.upload_state = 'uploading' AND NOT COALESCE\(p_object_confirmed_removed, false\) THEN RAISE EXCEPTION 'unresolved_upload_requires_confirmed_object_removal' USING ERRCODE = 'PT409'/,
  );
  assert.doesNotMatch(
    sql,
    /cleanup_absence_checks >= 2/,
    "unresolved uploading verification documents must NEVER age out on absence checks",
  );
  assert.match(
    sql,
    /REVOKE ALL ON FUNCTION public\.complete_verification_document_deletion\(UUID, UUID, BOOLEAN\) FROM PUBLIC, anon, authenticated, service_role/,
  );
  assert.match(
    sql,
    /GRANT EXECUTE ON FUNCTION public\.complete_verification_document_deletion\(UUID, UUID, BOOLEAN\) TO service_role/,
  );
});

test("v2 security migration revokes direct authenticated boarding-house writes and creates atomic listing update RPC", async () => {
  const sql = await migrationSql();
  assert.match(
    sql,
    /DROP POLICY IF EXISTS "Owners can create boarding house drafts" ON public\.boarding_house_listings/,
  );
  assert.match(
    sql,
    /DROP POLICY IF EXISTS "Owners can update their own non-suspended boarding houses" ON public\.boarding_house_listings/,
  );
  assert.match(
    sql,
    /DROP POLICY IF EXISTS "Owners can manage their own boarding house offerings" ON public\.boarding_house_offerings/,
  );
  assert.match(
    sql,
    /DROP POLICY IF EXISTS "Owners can manage their own boarding house photos" ON public\.boarding_house_photos/,
  );
  assert.match(
    sql,
    /REVOKE INSERT, UPDATE, DELETE ON TABLE public\.boarding_house_listings, public\.boarding_house_offerings, public\.boarding_house_photos FROM anon, authenticated/,
  );
  for (const photoPolicy of [
    "Owners can upload boarding house listing photos",
    "Owners can manage their boarding house listing photos",
    "Owners can delete their boarding house listing photos",
  ]) {
    assert.match(sql, new RegExp(`DROP POLICY IF EXISTS "${photoPolicy}" ON storage\\.objects`));
  }
  assert.match(
    sql,
    /CREATE TABLE IF NOT EXISTS public\.owner_listing_write_operations \(/,
  );
  assert.match(
    sql,
    /commit_outcome TEXT NOT NULL DEFAULT 'pending' CHECK \(commit_outcome IN \('pending', 'committed', 'aborted', 'unknown'\)\)/,
  );
  assert.match(
    sql,
    /owner_listing_write_operations_commit_outcome_check CHECK \( commit_outcome IN \('pending', 'committed', 'aborted', 'unknown'\) \)/,
  );
  assert.match(
    sql,
    /WHEN status = 'reconciled' THEN 'unknown'/,
  );
  assert.doesNotMatch(
    sql,
    /WHEN status = 'reconciled' AND retired_paths <> '\{\}'::TEXT\[\] THEN 'committed'/,
    "legacy reconciled rows must be preserved as 'unknown' rather than guessing 'committed' from retired_paths",
  );
  assert.match(
    sql,
    /cleanup_status TEXT NOT NULL DEFAULT 'pending' CHECK \(cleanup_status IN \('pending', 'claimed', 'reconciled'\)\)/,
  );
  assert.match(
    sql,
    /owner_listing_write_operations_claim_pair_check CHECK \( \(cleanup_claim_token IS NULL\) = \(cleanup_claimed_at IS NULL\) \)/,
  );
  assert.match(
    sql,
    /owner_listing_write_operations_claimed_state_check CHECK \( \(cleanup_status = 'claimed'\) = \(cleanup_claim_token IS NOT NULL\) \)/,
  );
  assert.match(
    sql,
    /ALTER TABLE public\.owner_listing_write_operations ENABLE ROW LEVEL SECURITY/,
  );
  assert.match(
    sql,
    /REVOKE ALL ON TABLE public\.owner_listing_write_operations FROM PUBLIC, anon, authenticated/,
  );
  assert.match(
    sql,
    /GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public\.owner_listing_write_operations TO service_role/,
  );
  assert.match(
    sql,
    /DROP FUNCTION IF EXISTS public\.update_owner_listing_atomic\( UUID, UUID, UUID, TEXT, TIMESTAMPTZ, BOOLEAN, JSONB, JSONB, JSONB, TEXT \)/,
  );
  assert.match(
    sql,
    /CREATE OR REPLACE FUNCTION public\.update_owner_listing_atomic\( p_listing_id UUID, p_owner_id UUID, p_actor_id UUID, p_expected_status TEXT, p_expected_updated_at TIMESTAMPTZ, p_requires_review BOOLEAN, p_listing_patch JSONB, p_offerings JSONB, p_photos JSONB, p_moderation_event_type TEXT, p_operation_id UUID, p_staged_paths TEXT\[\] DEFAULT '\{\}'::TEXT\[\], p_retired_paths TEXT\[\] DEFAULT '\{\}'::TEXT\[\] \)[\s\S]*SECURITY DEFINER SET search_path = ''/,
  );
  assert.match(sql, /IF p_operation_id IS NULL THEN RAISE EXCEPTION 'missing_listing_operation_id' USING ERRCODE = '22023'/);
  assert.match(sql, /FROM public\.boarding_house_listings WHERE id = p_listing_id FOR UPDATE/);
  assert.match(sql, /FROM public\.owner_listing_write_operations AS op WHERE op\.operation_id = p_operation_id FOR UPDATE/);
  assert.match(sql, /IF v_op\.commit_outcome <> 'pending' OR v_op\.cleanup_status <> 'pending' THEN RAISE EXCEPTION 'listing_operation_not_staged' USING ERRCODE = 'PT409'/);
  assert.match(sql, /v_listing\.status = 'suspended'::public\.boarding_house_status/);
  assert.match(sql, /v_listing\.updated_at <> p_expected_updated_at/);
  assert.match(sql, /WHEN p_requires_review THEN 'pending_review'::public\.boarding_house_status/);
  assert.match(sql, /thumbnail_url = NULLIF\(p_listing_patch->>'thumbnail_url', ''\)/);
  assert.match(sql, /DELETE FROM public\.boarding_house_offerings/);
  assert.match(sql, /INSERT INTO public\.boarding_house_offerings/);
  assert.match(sql, /DELETE FROM public\.boarding_house_photos/);
  assert.match(sql, /INSERT INTO public\.boarding_house_photos/);
  assert.match(sql, /INSERT INTO public\.boarding_house_moderation_events/);
  assert.match(sql, /UPDATE public\.owner_listing_write_operations SET commit_outcome = 'committed'/);
  assert.match(
    sql,
    /WHERE operation_id = p_operation_id AND commit_outcome = 'pending' AND cleanup_status = 'pending'/,
  );
  assert.match(
    sql,
    /IF v_op\.commit_outcome NOT IN \('pending', 'aborted'\) THEN RETURN; END IF;/,
  );
  assert.doesNotMatch(
    sql,
    /ON CONFLICT \(operation_id\) DO UPDATE SET status = 'committed'/,
    "update_owner_listing_atomic must NEVER upsert over a cancelled/aborted/claimed operation",
  );
  assert.match(
    sql,
    /REVOKE ALL ON FUNCTION public\.update_owner_listing_atomic\( UUID, UUID, UUID, TEXT, TIMESTAMPTZ, BOOLEAN, JSONB, JSONB, JSONB, TEXT, UUID, TEXT\[\], TEXT\[\] \) FROM PUBLIC, anon, authenticated, service_role/,
  );
  assert.match(
    sql,
    /GRANT EXECUTE ON FUNCTION public\.update_owner_listing_atomic\( UUID, UUID, UUID, TEXT, TIMESTAMPTZ, BOOLEAN, JSONB, JSONB, JSONB, TEXT, UUID, TEXT\[\], TEXT\[\] \) TO service_role/,
  );

  // Mutually exclusive listing write operation cleanup claim/complete/release RPCs.
  assert.match(
    sql,
    /CREATE OR REPLACE FUNCTION public\.claim_owner_listing_write_operation_cleanup\( p_now TIMESTAMPTZ DEFAULT pg_catalog\.now\(\), p_grace_interval INTERVAL DEFAULT INTERVAL '5 minutes', p_staged_grace_interval INTERVAL DEFAULT INTERVAL '15 minutes', p_claim_token UUID DEFAULT NULL, p_limit INTEGER DEFAULT 25 \)[\s\S]*SECURITY DEFINER SET search_path = ''/,
  );
  assert.match(
    sql,
    /CREATE OR REPLACE FUNCTION public\.claim_single_owner_listing_operation_cleanup\( p_operation_id UUID, p_claim_token UUID, p_abort_if_pending BOOLEAN DEFAULT false, p_now TIMESTAMPTZ DEFAULT pg_catalog\.now\(\) \)[\s\S]*SECURITY DEFINER SET search_path = ''/,
  );
  assert.match(
    sql,
    /CREATE OR REPLACE FUNCTION public\.complete_owner_listing_write_operation_cleanup\( p_operation_id UUID, p_claim_token UUID, p_now TIMESTAMPTZ DEFAULT pg_catalog\.now\(\) \) RETURNS BOOLEAN[\s\S]*SECURITY DEFINER SET search_path = ''/,
  );
  assert.match(
    sql,
    /CREATE OR REPLACE FUNCTION public\.release_owner_listing_write_operation_cleanup\( p_operation_id UUID, p_claim_token UUID \) RETURNS BOOLEAN[\s\S]*SECURITY DEFINER SET search_path = ''/,
  );
  for (const sig of [
    "claim_owner_listing_write_operation_cleanup\\( TIMESTAMPTZ, INTERVAL, INTERVAL, UUID, INTEGER \\)",
    "claim_single_owner_listing_operation_cleanup\\( UUID, UUID, BOOLEAN, TIMESTAMPTZ \\)",
    "complete_owner_listing_write_operation_cleanup\\( UUID, UUID, TIMESTAMPTZ \\)",
    "release_owner_listing_write_operation_cleanup\\( UUID, UUID \\)",
  ]) {
    assert.match(
      sql,
      new RegExp(`REVOKE ALL ON FUNCTION public\\.${sig} FROM PUBLIC, anon, authenticated, service_role`),
    );
    assert.match(
      sql,
      new RegExp(`GRANT EXECUTE ON FUNCTION public\\.${sig} TO service_role`),
    );
  }
});

test("v2 security migration creates atomic map suggestion approval RPC with mandatory review bindings, stored room lock binding, and reviewer audit columns", async () => {
  const sql = await migrationSql();
  assert.match(
    sql,
    /ALTER TABLE public\.suggestions ADD COLUMN IF NOT EXISTS reviewed_by UUID REFERENCES auth\.users\(id\) ON DELETE SET NULL, ADD COLUMN IF NOT EXISTS reviewed_at TIMESTAMPTZ/,
  );
  assert.match(
    sql,
    /DROP FUNCTION IF EXISTS public\.approve_map_suggestion_atomic\( UUID, UUID, JSONB, JSONB, UUID \)/,
  );
  assert.match(
    sql,
    /CREATE OR REPLACE FUNCTION public\.approve_map_suggestion_atomic\( p_suggestion_id UUID, p_reviewer_id UUID, p_facility_payload JSONB, p_room_payload JSONB, p_target_room_id UUID, p_expected_suggestion_type public\.suggestion_type, p_expected_suggestion_revision TIMESTAMPTZ, p_expected_parent_facility_id UUID, p_expected_target_updated_at TIMESTAMPTZ \)[\s\S]*SECURITY DEFINER SET search_path = ''/,
  );
  assert.match(
    sql,
    /FROM public\.suggestions WHERE id = p_suggestion_id AND status = 'PENDING'::public\.suggestion_status FOR UPDATE/,
  );
  assert.match(sql, /RAISE EXCEPTION 'missing_review_binding' USING ERRCODE = '22023'/);
  assert.match(sql, /RAISE EXCEPTION 'suggestion_stale_review' USING ERRCODE = 'PT409'/);
  assert.match(sql, /FROM public\.facilities WHERE id = v_suggestion\.target_id FOR UPDATE/);
  assert.match(sql, /FROM public\.facilities WHERE id = v_facility_id FOR UPDATE/);
  assert.match(
    sql,
    /ELSIF v_suggestion\.type = 'ADD_ROOM'::public\.suggestion_type THEN IF p_expected_parent_facility_id IS NULL OR p_expected_target_updated_at IS NULL THEN RAISE EXCEPTION 'missing_review_binding' USING ERRCODE = '22023'/,
  );
  assert.match(
    sql,
    /v_suggestion_facility_id_text := NULLIF\( pg_catalog\.btrim\(v_suggestion\.payload->>'facilityId'\), '' \)/,
  );
  assert.doesNotMatch(
    sql,
    /COALESCE\(v_suggestion\.target_id, v_payload_facility_id\)/,
    "ADD_ROOM must never derive canonical facility authority from mutable p_room_payload",
  );
  assert.match(sql, /FROM public\.rooms WHERE id = p_target_room_id FOR UPDATE/);
  assert.match(sql, /IF v_room\.facility_id <> p_expected_parent_facility_id THEN RAISE EXCEPTION 'target_facility_mismatch' USING ERRCODE = 'PT409'/);
  assert.match(sql, /RAISE EXCEPTION 'target_room_mismatch' USING ERRCODE = 'PT409'/);
  assert.match(sql, /RAISE EXCEPTION 'target_modified_since_review' USING ERRCODE = 'PT409'/);
  for (const type of ["ADD_FACILITY", "EDIT_FACILITY", "ADD_ROOM", "EDIT_ROOM"]) {
    assert.match(sql, new RegExp(`'${type}'::public\\.suggestion_type`));
  }
  assert.match(
    sql,
    /UPDATE public\.suggestions SET status = 'APPROVED'::public\.suggestion_status, target_id = v_target_id, payload = v_audit_payload, reviewed_by = p_reviewer_id, reviewed_at = pg_catalog\.now\(\)/,
  );
  assert.match(
    sql,
    /REVOKE ALL ON FUNCTION public\.approve_map_suggestion_atomic\( UUID, UUID, JSONB, JSONB, UUID, public\.suggestion_type, TIMESTAMPTZ, UUID, TIMESTAMPTZ \) FROM PUBLIC, anon, authenticated, service_role/,
  );
  assert.match(
    sql,
    /GRANT EXECUTE ON FUNCTION public\.approve_map_suggestion_atomic\( UUID, UUID, JSONB, JSONB, UUID, public\.suggestion_type, TIMESTAMPTZ, UUID, TIMESTAMPTZ \) TO service_role/,
  );
});

test("v2 security migration bounds rate-limit cleanup and never deletes storage.objects in SQL", async () => {
  const sql = await migrationSql();
  assert.match(
    sql,
    /DROP FUNCTION IF EXISTS public\.cleanup_security_rate_limit_buckets\(INTERVAL\)/,
  );
  assert.match(
    sql,
    /CREATE OR REPLACE FUNCTION public\.cleanup_security_rate_limit_buckets\( p_older_than INTERVAL DEFAULT INTERVAL '2 days', p_limit INTEGER DEFAULT 1000 \)[\s\S]*SECURITY DEFINER SET search_path = ''/,
  );
  assert.match(sql, /LEAST\(GREATEST\(COALESCE\(p_limit, 1000\), 1\), 5000\)/);
  assert.match(
    sql,
    /DELETE FROM public\.security_rate_limit_buckets WHERE ctid IN \( SELECT ctid FROM public\.security_rate_limit_buckets WHERE window_start < \(pg_catalog\.now\(\) - p_older_than\) LIMIT v_limit \)/,
  );
  assert.match(
    sql,
    /REVOKE ALL ON FUNCTION public\.cleanup_security_rate_limit_buckets\(INTERVAL, INTEGER\) FROM PUBLIC, anon, authenticated, service_role/,
  );
  assert.match(
    sql,
    /GRANT EXECUTE ON FUNCTION public\.cleanup_security_rate_limit_buckets\(INTERVAL, INTEGER\) TO service_role/,
  );
  assert.doesNotMatch(
    sql,
    /DELETE FROM storage\.objects/i,
    "database SQL must never delete storage.objects directly",
  );
});

test("v2 security migration requires mandatory revision token in moderate_boarding_house_listing RPC", async () => {
  const sql = await migrationSql();
  assert.match(
    sql,
    /DROP FUNCTION IF EXISTS public\.moderate_boarding_house_listing\(UUID, TEXT, UUID, TEXT\)/,
  );
  assert.match(
    sql,
    /DROP FUNCTION IF EXISTS public\.moderate_boarding_house_listing\(UUID, TEXT, UUID, TEXT, TIMESTAMPTZ\)/,
  );
  assert.match(
    sql,
    /CREATE OR REPLACE FUNCTION public\.moderate_boarding_house_listing\( p_listing_id UUID, p_action TEXT, p_actor_id UUID, p_note TEXT, p_expected_updated_at TIMESTAMPTZ \)[\s\S]*SECURITY DEFINER SET search_path = ''/,
  );
  assert.match(
    sql,
    /IF p_expected_updated_at IS NULL THEN RAISE EXCEPTION 'Missing listing review revision token; reload and review again\.' USING ERRCODE = '22023'/,
  );
  assert.match(
    sql,
    /IF listing\.updated_at IS DISTINCT FROM p_expected_updated_at THEN RAISE EXCEPTION 'Listing changed while review was open; reload and review again\.' USING ERRCODE = 'PT409'/,
  );
  assert.match(
    sql,
    /REVOKE ALL ON FUNCTION public\.moderate_boarding_house_listing\(UUID, TEXT, UUID, TEXT, TIMESTAMPTZ\) FROM PUBLIC, anon, authenticated, service_role/,
  );
  assert.match(
    sql,
    /GRANT EXECUTE ON FUNCTION public\.moderate_boarding_house_listing\(UUID, TEXT, UUID, TEXT, TIMESTAMPTZ\) TO service_role/,
  );
});

test("every SECURITY DEFINER function in v2 security migration uses empty search_path", async () => {
  const sql = await migrationSql();
  const definerBlocks = sql.match(/SECURITY DEFINER[^$]*AS \$\$/g) ?? [];
  assert.equal(definerBlocks.length, 18, "expected 18 SECURITY DEFINER functions");
  for (const block of definerBlocks) {
    assert.match(block, /SET search_path = ''/);
  }
  assert.doesNotMatch(
    sql,
    /ERRCODE = '40001'/,
    "RPC conflict rejections must use PT409 (HTTP 409) instead of 40001, which PostgREST retries in a loop until gateway timeout",
  );
});
