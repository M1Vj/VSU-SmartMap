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
    /ALTER TABLE public\.bug_reports ADD COLUMN IF NOT EXISTS screenshot_object_path TEXT/,
  );
  assert.match(
    sql,
    /bug_reports_screenshot_object_path_check CHECK \( screenshot_object_path IS NULL OR screenshot_object_path ~ '\^\[0-9a-f-\]\{36\}\/\[0-9a-f-\]\{36\}\\\.webp\$' \)/,
  );
});

test("v2 security migration hardens approve_owner_application to require server-confirmed identity and authority documents", async () => {
  const sql = await migrationSql();
  assert.match(
    sql,
    /ALTER TABLE public\.owner_verification_documents ADD COLUMN IF NOT EXISTS uploaded_at TIMESTAMPTZ/,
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
  assert.match(sql, /doc\.storage_bucket = 'boarding-house-verification'/);
  const uploadedAtChecks = sql.match(/doc\.uploaded_at IS NOT NULL/g) ?? [];
  assert.equal(uploadedAtChecks.length, 2, "both identity and authority queries must require uploaded_at IS NOT NULL");
  assert.match(sql, /\/identity-\[0-9\]\{1,16\}-\[a-z0-9\.-\]\*\$/);
  assert.match(sql, /\/authority-\[0-9\]\{1,16\}-\[a-z0-9\.-\]\*\$/);
  assert.match(sql, /IF NOT \(v_has_identity AND v_has_authority\) THEN RAISE EXCEPTION/);
  assert.match(
    sql,
    /REVOKE ALL ON FUNCTION public\.approve_owner_application\(UUID, UUID, TEXT\) FROM PUBLIC, anon, authenticated, service_role/,
  );
  assert.match(
    sql,
    /GRANT EXECUTE ON FUNCTION public\.approve_owner_application\(UUID, UUID, TEXT\) TO service_role/,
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
    /CREATE OR REPLACE FUNCTION public\.update_owner_listing_atomic\( p_listing_id UUID, p_owner_id UUID, p_actor_id UUID, p_expected_status TEXT, p_expected_updated_at TIMESTAMPTZ, p_requires_review BOOLEAN, p_listing_patch JSONB, p_offerings JSONB, p_photos JSONB, p_moderation_event_type TEXT \)[\s\S]*SECURITY DEFINER SET search_path = ''/,
  );
  assert.match(sql, /FROM public\.boarding_house_listings WHERE id = p_listing_id FOR UPDATE/);
  assert.match(sql, /v_listing\.status = 'suspended'::public\.boarding_house_status/);
  assert.match(sql, /v_listing\.updated_at <> p_expected_updated_at/);
  assert.match(sql, /WHEN p_requires_review THEN 'pending_review'::public\.boarding_house_status/);
  assert.match(sql, /thumbnail_url = NULLIF\(p_listing_patch->>'thumbnail_url', ''\)/);
  assert.match(sql, /DELETE FROM public\.boarding_house_offerings/);
  assert.match(sql, /INSERT INTO public\.boarding_house_offerings/);
  assert.match(sql, /DELETE FROM public\.boarding_house_photos/);
  assert.match(sql, /INSERT INTO public\.boarding_house_photos/);
  assert.match(sql, /INSERT INTO public\.boarding_house_moderation_events/);
  assert.match(
    sql,
    /REVOKE ALL ON FUNCTION public\.update_owner_listing_atomic\( UUID, UUID, UUID, TEXT, TIMESTAMPTZ, BOOLEAN, JSONB, JSONB, JSONB, TEXT \) FROM PUBLIC, anon, authenticated, service_role/,
  );
  assert.match(
    sql,
    /GRANT EXECUTE ON FUNCTION public\.update_owner_listing_atomic\( UUID, UUID, UUID, TEXT, TIMESTAMPTZ, BOOLEAN, JSONB, JSONB, JSONB, TEXT \) TO service_role/,
  );
});

test("v2 security migration creates atomic map suggestion approval RPC", async () => {
  const sql = await migrationSql();
  assert.match(
    sql,
    /CREATE OR REPLACE FUNCTION public\.approve_map_suggestion_atomic\( p_suggestion_id UUID, p_reviewer_id UUID, p_facility_payload JSONB DEFAULT NULL, p_room_payload JSONB DEFAULT NULL, p_target_room_id UUID DEFAULT NULL \)[\s\S]*SECURITY DEFINER SET search_path = ''/,
  );
  assert.match(
    sql,
    /FROM public\.suggestions WHERE id = p_suggestion_id AND status = 'PENDING'::public\.suggestion_status FOR UPDATE/,
  );
  for (const type of ["ADD_FACILITY", "EDIT_FACILITY", "ADD_ROOM", "EDIT_ROOM"]) {
    assert.match(sql, new RegExp(`'${type}'::public\\.suggestion_type`));
  }
  assert.match(
    sql,
    /UPDATE public\.suggestions SET status = 'APPROVED'::public\.suggestion_status, target_id = v_target_id/,
  );
  assert.match(
    sql,
    /REVOKE ALL ON FUNCTION public\.approve_map_suggestion_atomic\( UUID, UUID, JSONB, JSONB, UUID \) FROM PUBLIC, anon, authenticated, service_role/,
  );
  assert.match(
    sql,
    /GRANT EXECUTE ON FUNCTION public\.approve_map_suggestion_atomic\( UUID, UUID, JSONB, JSONB, UUID \) TO service_role/,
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

test("v2 security migration adds revision-bound moderate_boarding_house_listing RPC", async () => {
  const sql = await migrationSql();
  assert.match(
    sql,
    /DROP FUNCTION IF EXISTS public\.moderate_boarding_house_listing\(UUID, TEXT, UUID, TEXT\)/,
  );
  assert.match(
    sql,
    /CREATE OR REPLACE FUNCTION public\.moderate_boarding_house_listing\( p_listing_id UUID, p_action TEXT, p_actor_id UUID, p_note TEXT DEFAULT NULL, p_expected_updated_at TIMESTAMPTZ DEFAULT NULL \)[\s\S]*SECURITY DEFINER SET search_path = ''/,
  );
  assert.match(
    sql,
    /IF p_expected_updated_at IS NOT NULL AND listing\.updated_at <> p_expected_updated_at THEN RAISE EXCEPTION 'Listing changed while review was open; reload and review again\.'/,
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
  assert.equal(definerBlocks.length, 5, "expected 5 SECURITY DEFINER functions");
  for (const block of definerBlocks) {
    assert.match(block, /SET search_path = ''/);
  }
});
