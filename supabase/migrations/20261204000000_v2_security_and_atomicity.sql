-- V2 security and transactional atomicity hardening.
-- Additive and idempotent: safe to replay on top of existing schema.

-- ============================================================================
-- 1. Private bug report screenshots bucket + object path column
-- ============================================================================

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'bug-report-screenshots',
  'bug-report-screenshots',
  false,
  5242880,
  ARRAY['image/webp', 'image/jpeg', 'image/png']
)
ON CONFLICT (id) DO UPDATE SET
  public = false,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

DROP POLICY IF EXISTS "Public read bug-report-screenshots" ON storage.objects;
DROP POLICY IF EXISTS "Authenticated read bug-report-screenshots" ON storage.objects;
DROP POLICY IF EXISTS "Authenticated upload bug-report-screenshots" ON storage.objects;
DROP POLICY IF EXISTS "Authenticated update bug-report-screenshots" ON storage.objects;
DROP POLICY IF EXISTS "Authenticated delete bug-report-screenshots" ON storage.objects;

ALTER TABLE public.bug_reports
  ADD COLUMN IF NOT EXISTS screenshot_object_path TEXT,
  ADD COLUMN IF NOT EXISTS screenshot_migration_claim_token UUID,
  ADD COLUMN IF NOT EXISTS screenshot_migration_claimed_at TIMESTAMPTZ;

ALTER TABLE public.bug_reports
  DROP CONSTRAINT IF EXISTS bug_reports_screenshot_object_path_check,
  DROP CONSTRAINT IF EXISTS bug_reports_screenshot_migration_claim_pair_check;

ALTER TABLE public.bug_reports
  ADD CONSTRAINT bug_reports_screenshot_object_path_check CHECK (
    screenshot_object_path IS NULL
    OR screenshot_object_path ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.webp$'
  ),
  ADD CONSTRAINT bug_reports_screenshot_migration_claim_pair_check CHECK (
    (screenshot_migration_claim_token IS NULL) = (screenshot_migration_claimed_at IS NULL)
  );

DROP FUNCTION IF EXISTS public.claim_bug_screenshot_migration(UUID, UUID, INTEGER);

CREATE OR REPLACE FUNCTION public.claim_bug_screenshot_migration(
  p_bug_id UUID,
  p_claim_token UUID,
  p_lease_seconds INTEGER DEFAULT 900
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_row public.bug_reports%ROWTYPE;
BEGIN
  IF p_bug_id IS NULL
     OR p_claim_token IS NULL
     OR p_lease_seconds IS NULL
     OR p_lease_seconds < 30
     OR p_lease_seconds > 3600
  THEN
    RAISE EXCEPTION 'invalid_bug_screenshot_claim_parameters' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_row
  FROM public.bug_reports AS br
  WHERE br.id = p_bug_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN false;
  END IF;

  IF v_row.screenshot_migration_claim_token IS NOT NULL
     AND v_row.screenshot_migration_claimed_at >=
       pg_catalog.now() - pg_catalog.make_interval(secs => p_lease_seconds)
  THEN
    RETURN false;
  END IF;

  UPDATE public.bug_reports AS br
  SET screenshot_migration_claim_token = p_claim_token,
      screenshot_migration_claimed_at = pg_catalog.now()
  WHERE br.id = p_bug_id;

  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.claim_bug_screenshot_migration(UUID, UUID, INTEGER)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.claim_bug_screenshot_migration(UUID, UUID, INTEGER)
  TO service_role;

DROP FUNCTION IF EXISTS public.release_bug_screenshot_migration(UUID, UUID);

CREATE OR REPLACE FUNCTION public.release_bug_screenshot_migration(
  p_bug_id UUID,
  p_claim_token UUID
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF p_bug_id IS NULL OR p_claim_token IS NULL THEN
    RETURN false;
  END IF;

  UPDATE public.bug_reports AS br
  SET screenshot_migration_claim_token = NULL,
      screenshot_migration_claimed_at = NULL
  WHERE br.id = p_bug_id
    AND br.screenshot_migration_claim_token = p_claim_token;

  RETURN FOUND;
END;
$$;

REVOKE ALL ON FUNCTION public.release_bug_screenshot_migration(UUID, UUID)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.release_bug_screenshot_migration(UUID, UUID)
  TO service_role;

DROP FUNCTION IF EXISTS public.claim_bug_report_for_admin_delete(UUID, UUID, INTEGER);

CREATE OR REPLACE FUNCTION public.claim_bug_report_for_admin_delete(
  p_bug_id UUID,
  p_claim_token UUID,
  p_lease_seconds INTEGER DEFAULT 900
)
RETURNS TABLE (
  id UUID,
  screenshot_url TEXT,
  screenshot_object_path TEXT
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_row public.bug_reports%ROWTYPE;
BEGIN
  IF p_bug_id IS NULL
     OR p_claim_token IS NULL
     OR p_lease_seconds IS NULL
     OR p_lease_seconds < 30
     OR p_lease_seconds > 3600
  THEN
    RAISE EXCEPTION 'invalid_bug_screenshot_claim_parameters' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_row
  FROM public.bug_reports AS br
  WHERE br.id = p_bug_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'bug_report_not_found' USING ERRCODE = 'P0002';
  END IF;

  IF (
    v_row.screenshot_migration_claim_token IS NOT NULL
    AND v_row.screenshot_migration_claimed_at >=
      pg_catalog.now() - pg_catalog.make_interval(secs => p_lease_seconds)
  ) OR (
    v_row.screenshot_object_path IS NOT NULL
    AND v_row.screenshot_url IS NOT NULL
  ) THEN
    RAISE EXCEPTION 'bug_screenshot_migration_in_progress' USING ERRCODE = '40001';
  END IF;

  UPDATE public.bug_reports AS br
  SET screenshot_migration_claim_token = p_claim_token,
      screenshot_migration_claimed_at = pg_catalog.now()
  WHERE br.id = p_bug_id;

  RETURN QUERY SELECT v_row.id, v_row.screenshot_url, v_row.screenshot_object_path;
END;
$$;

REVOKE ALL ON FUNCTION public.claim_bug_report_for_admin_delete(UUID, UUID, INTEGER)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.claim_bug_report_for_admin_delete(UUID, UUID, INTEGER)
  TO service_role;

-- ============================================================================
-- 2. Harden owner application approval: single strict path contract, upload fence,
--    positive metadata reconciliation, quarantine, and retention claim hardening
-- ============================================================================

ALTER TABLE public.owner_verification_documents
  ADD COLUMN IF NOT EXISTS uploaded_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS upload_state TEXT NOT NULL DEFAULT 'uploading',
  ADD COLUMN IF NOT EXISTS upload_started_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS cleanup_absence_checks INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS cleanup_last_checked_at TIMESTAMPTZ;

ALTER TABLE public.owner_verification_documents
  DROP CONSTRAINT IF EXISTS owner_verification_documents_upload_state_check;

ALTER TABLE public.owner_verification_documents
  ADD CONSTRAINT owner_verification_documents_upload_state_check CHECK (
    upload_state IN ('uploading', 'confirmed', 'upload_failed', 'quarantined')
  );

CREATE OR REPLACE FUNCTION public.is_valid_owner_verification_document_binding(
  p_bucket TEXT,
  p_path TEXT,
  p_user_id UUID,
  p_application_id UUID
)
RETURNS BOOLEAN
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT
    p_user_id IS NOT NULL
    AND p_application_id IS NOT NULL
    AND p_bucket = 'boarding-house-verification'
    AND p_path IS NOT NULL
    AND pg_catalog.btrim(p_path) <> ''
    AND pg_catalog.octet_length(p_path) <= 1024
    AND p_path NOT LIKE '%..%'
    AND p_path NOT LIKE '%\\%'
    AND p_path ~* (
      '^' || p_user_id::TEXT || '/' || p_application_id::TEXT
      || '/(identity|authority)-[0-9]{1,16}-[a-z0-9.-]+$'
    );
$$;

REVOKE ALL ON FUNCTION public.is_valid_owner_verification_document_binding(TEXT, TEXT, UUID, UUID)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.is_valid_owner_verification_document_binding(TEXT, TEXT, UUID, UUID)
  TO service_role;

-- Quarantine historical rows that fail the strict bucket/user/application/path
-- contract without deleting any underlying Storage object.
UPDATE public.owner_verification_documents AS doc
SET upload_state = 'quarantined',
    uploaded_at = NULL
WHERE NOT public.is_valid_owner_verification_document_binding(
  doc.storage_bucket,
  doc.storage_path,
  doc.user_id,
  doc.application_id
)
OR EXISTS (
  SELECT 1
  FROM public.owner_applications AS app
  WHERE app.id = doc.application_id
    AND app.user_id <> doc.user_id
);

-- Keep already-confirmed valid rows aligned with upload_state = 'confirmed'.
UPDATE public.owner_verification_documents AS doc
SET upload_state = 'confirmed'
FROM public.owner_applications AS app
WHERE doc.application_id = app.id
  AND doc.user_id = app.user_id
  AND doc.uploaded_at IS NOT NULL
  AND doc.upload_state <> 'confirmed'
  AND public.is_valid_owner_verification_document_binding(
    doc.storage_bucket,
    doc.storage_path,
    app.user_id,
    app.id
  );

-- Reconcile pre-existing pending owner applications ONLY when a real,
-- positively sized, strictly path-bound object is retained in storage.objects.
-- Rows with unknown/missing metadata size remain unconfirmed so approval stays
-- blocked while preserving the applicant's withdrawal recovery path.
UPDATE public.owner_verification_documents AS doc
SET uploaded_at = COALESCE(obj.created_at, doc.created_at, pg_catalog.now()),
    upload_state = 'confirmed'
FROM public.owner_applications AS app
JOIN storage.objects AS obj
  ON obj.bucket_id = 'boarding-house-verification'
WHERE doc.application_id = app.id
  AND app.status = 'pending'::public.owner_application_status
  AND doc.user_id = app.user_id
  AND public.is_valid_owner_verification_document_binding(
    doc.storage_bucket,
    doc.storage_path,
    app.user_id,
    app.id
  )
  AND obj.name = doc.storage_path
  AND doc.uploaded_at IS NULL
  AND doc.upload_state <> 'quarantined'
  AND doc.deletion_started_at IS NULL
  AND (doc.delete_after IS NULL OR doc.delete_after > pg_catalog.now())
  AND (obj.metadata->>'size') IS NOT NULL
  AND (obj.metadata->>'size') ~ '^[1-9][0-9]*$';

-- Verification document registration and Storage uploads must go strictly
-- through server-side service_role actions so uploaded_at is server-confirmed.
DROP POLICY IF EXISTS "Users can create their own verification document rows"
  ON public.owner_verification_documents;
DROP POLICY IF EXISTS "Admins can manage verification document rows"
  ON public.owner_verification_documents;

REVOKE INSERT, UPDATE, DELETE
  ON TABLE public.owner_verification_documents
  FROM anon, authenticated;

DROP POLICY IF EXISTS "Owners can upload private verification documents"
  ON storage.objects;

CREATE OR REPLACE FUNCTION public.approve_owner_application(
  p_application_id UUID,
  p_reviewer_id UUID,
  p_reviewer_note TEXT DEFAULT NULL
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  app public.owner_applications%ROWTYPE;
  v_has_identity BOOLEAN;
  v_has_authority BOOLEAN;
BEGIN
  IF p_application_id IS NULL OR p_reviewer_id IS NULL THEN
    RAISE EXCEPTION 'Invalid owner application approval parameters' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO app
  FROM public.owner_applications
  WHERE id = p_application_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Application not found';
  END IF;

  IF app.status <> 'pending'::public.owner_application_status THEN
    RAISE EXCEPTION 'Application is already %', app.status;
  END IF;

  SELECT EXISTS (
    SELECT 1
    FROM public.owner_verification_documents AS doc
    WHERE doc.application_id = p_application_id
      AND doc.user_id = app.user_id
      AND public.is_valid_owner_verification_document_binding(
        doc.storage_bucket,
        doc.storage_path,
        app.user_id,
        p_application_id
      )
      AND doc.upload_state = 'confirmed'
      AND doc.uploaded_at IS NOT NULL
      AND doc.deletion_started_at IS NULL
      AND (doc.delete_after IS NULL OR doc.delete_after > pg_catalog.now())
      AND doc.storage_path ~* (
        '^' || app.user_id::TEXT || '/' || p_application_id::TEXT
        || '/identity-[0-9]{1,16}-[a-z0-9.-]+$'
      )
  )
  INTO v_has_identity;

  SELECT EXISTS (
    SELECT 1
    FROM public.owner_verification_documents AS doc
    WHERE doc.application_id = p_application_id
      AND doc.user_id = app.user_id
      AND public.is_valid_owner_verification_document_binding(
        doc.storage_bucket,
        doc.storage_path,
        app.user_id,
        p_application_id
      )
      AND doc.upload_state = 'confirmed'
      AND doc.uploaded_at IS NOT NULL
      AND doc.deletion_started_at IS NULL
      AND (doc.delete_after IS NULL OR doc.delete_after > pg_catalog.now())
      AND doc.storage_path ~* (
        '^' || app.user_id::TEXT || '/' || p_application_id::TEXT
        || '/authority-[0-9]{1,16}-[a-z0-9.-]+$'
      )
  )
  INTO v_has_authority;

  IF NOT (v_has_identity AND v_has_authority) THEN
    RAISE EXCEPTION 'Application is missing required verification documents';
  END IF;

  INSERT INTO public.owner_profiles (
    user_id,
    display_name,
    phone,
    email,
    verification_status
  )
  VALUES (
    app.user_id,
    app.display_name,
    app.phone,
    app.email,
    'verified'::public.boarding_house_verification_status
  )
  ON CONFLICT (user_id) DO UPDATE
    SET display_name = EXCLUDED.display_name,
        phone = EXCLUDED.phone,
        email = EXCLUDED.email,
        verification_status = 'verified'::public.boarding_house_verification_status;

  INSERT INTO public.app_user_roles (user_id, role, granted_by)
  VALUES (
    app.user_id,
    'boarding_house_owner'::public.app_user_role,
    p_reviewer_id
  )
  ON CONFLICT (user_id, role) DO NOTHING;

  UPDATE public.owner_applications
  SET status = 'approved'::public.owner_application_status,
      reviewer_id = p_reviewer_id,
      reviewer_note = p_reviewer_note,
      decided_at = pg_catalog.now()
  WHERE id = p_application_id;
END;
$$;

REVOKE ALL ON FUNCTION public.approve_owner_application(UUID, UUID, TEXT)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.approve_owner_application(UUID, UUID, TEXT)
  TO service_role;

CREATE OR REPLACE FUNCTION public.begin_owner_verification_document_upload_atomic(
  p_application_id UUID,
  p_user_id UUID,
  p_document_id UUID,
  p_storage_path TEXT,
  p_original_filename TEXT,
  p_mime_type TEXT,
  p_size_bytes BIGINT,
  p_delete_after TIMESTAMPTZ
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  app public.owner_applications%ROWTYPE;
BEGIN
  IF p_application_id IS NULL
     OR p_user_id IS NULL
     OR p_document_id IS NULL
     OR p_original_filename IS NULL
     OR pg_catalog.btrim(p_original_filename) = ''
     OR p_mime_type IS NULL
     OR pg_catalog.btrim(p_mime_type) = ''
     OR p_size_bytes IS NULL
     OR p_size_bytes <= 0
     OR p_delete_after IS NULL
  THEN
    RAISE EXCEPTION 'invalid_verification_document_upload' USING ERRCODE = '22023';
  END IF;

  IF NOT public.is_valid_owner_verification_document_binding(
    'boarding-house-verification',
    p_storage_path,
    p_user_id,
    p_application_id
  ) THEN
    RAISE EXCEPTION 'invalid_verification_document_path' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO app
  FROM public.owner_applications
  WHERE id = p_application_id
  FOR UPDATE;

  IF NOT FOUND OR app.user_id <> p_user_id THEN
    RAISE EXCEPTION 'application_not_found' USING ERRCODE = 'P0002';
  END IF;

  IF app.status <> 'pending'::public.owner_application_status THEN
    RAISE EXCEPTION 'application_not_pending' USING ERRCODE = 'P0002';
  END IF;

  INSERT INTO public.owner_verification_documents (
    id,
    application_id,
    user_id,
    storage_bucket,
    storage_path,
    original_filename,
    mime_type,
    size_bytes,
    uploaded_at,
    upload_state,
    upload_started_at,
    delete_after
  )
  VALUES (
    p_document_id,
    p_application_id,
    p_user_id,
    'boarding-house-verification',
    p_storage_path,
    p_original_filename,
    p_mime_type,
    p_size_bytes,
    NULL,
    'uploading',
    pg_catalog.now(),
    p_delete_after
  );
END;
$$;

REVOKE ALL ON FUNCTION public.begin_owner_verification_document_upload_atomic(
  UUID, UUID, UUID, TEXT, TEXT, TEXT, BIGINT, TIMESTAMPTZ
) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.begin_owner_verification_document_upload_atomic(
  UUID, UUID, UUID, TEXT, TEXT, TEXT, BIGINT, TIMESTAMPTZ
) TO service_role;

CREATE OR REPLACE FUNCTION public.confirm_owner_verification_document_atomic(
  p_application_id UUID,
  p_user_id UUID,
  p_document_id UUID
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  app public.owner_applications%ROWTYPE;
  v_updated INTEGER;
BEGIN
  IF p_application_id IS NULL OR p_user_id IS NULL OR p_document_id IS NULL THEN
    RAISE EXCEPTION 'invalid_verification_document_confirmation' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO app
  FROM public.owner_applications
  WHERE id = p_application_id
  FOR UPDATE;

  IF NOT FOUND OR app.user_id <> p_user_id THEN
    RAISE EXCEPTION 'application_not_found' USING ERRCODE = 'P0002';
  END IF;

  IF app.status <> 'pending'::public.owner_application_status THEN
    RAISE EXCEPTION 'application_not_pending' USING ERRCODE = 'P0002';
  END IF;

  UPDATE public.owner_verification_documents
  SET uploaded_at = pg_catalog.now(),
      upload_state = 'confirmed'
  WHERE id = p_document_id
    AND application_id = p_application_id
    AND user_id = p_user_id
    AND upload_state = 'uploading'
    AND deletion_started_at IS NULL
    AND public.is_valid_owner_verification_document_binding(
      storage_bucket,
      storage_path,
      p_user_id,
      p_application_id
    );

  GET DIAGNOSTICS v_updated = ROW_COUNT;
  IF v_updated <> 1 THEN
    RAISE EXCEPTION 'verification_document_not_found' USING ERRCODE = 'P0002';
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.confirm_owner_verification_document_atomic(UUID, UUID, UUID)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.confirm_owner_verification_document_atomic(UUID, UUID, UUID)
  TO service_role;

DROP FUNCTION IF EXISTS public.cancel_pending_owner_application_atomic(UUID, UUID, TEXT);

CREATE OR REPLACE FUNCTION public.cancel_pending_owner_application_atomic(
  p_application_id UUID,
  p_user_id UUID,
  p_reason TEXT DEFAULT NULL
)
RETURNS TABLE (
  id UUID,
  storage_bucket TEXT,
  storage_path TEXT,
  upload_state TEXT,
  can_delete_immediately BOOLEAN
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  app public.owner_applications%ROWTYPE;
BEGIN
  IF p_application_id IS NULL OR p_user_id IS NULL THEN
    RAISE EXCEPTION 'invalid_application_cancellation' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO app
  FROM public.owner_applications
  WHERE public.owner_applications.id = p_application_id
  FOR UPDATE;

  IF NOT FOUND OR app.user_id <> p_user_id THEN
    RAISE EXCEPTION 'application_not_found' USING ERRCODE = 'P0002';
  END IF;

  IF app.status <> 'pending'::public.owner_application_status THEN
    RAISE EXCEPTION 'application_not_pending' USING ERRCODE = 'P0002';
  END IF;

  UPDATE public.owner_applications
  SET status = 'withdrawn'::public.owner_application_status,
      decided_at = pg_catalog.now(),
      reviewer_note = COALESCE(
        NULLIF(pg_catalog.btrim(p_reason), ''),
        'Withdrawn by applicant before verification completed'
      )
  WHERE public.owner_applications.id = p_application_id;

  -- Quarantine any historical or mismatched rows without returning them for deletion.
  UPDATE public.owner_verification_documents AS doc
  SET uploaded_at = NULL,
      upload_state = 'quarantined'
  WHERE doc.application_id = p_application_id
    AND (
      doc.user_id <> p_user_id
      OR NOT public.is_valid_owner_verification_document_binding(
        doc.storage_bucket,
        doc.storage_path,
        p_user_id,
        p_application_id
      )
    );

  RETURN QUERY
  UPDATE public.owner_verification_documents AS doc
  SET uploaded_at = NULL,
      delete_after = LEAST(COALESCE(doc.delete_after, pg_catalog.now()), pg_catalog.now())
  WHERE doc.application_id = p_application_id
    AND doc.user_id = p_user_id
    AND doc.upload_state <> 'quarantined'
    AND public.is_valid_owner_verification_document_binding(
      doc.storage_bucket,
      doc.storage_path,
      p_user_id,
      p_application_id
    )
  RETURNING
    doc.id,
    doc.storage_bucket,
    doc.storage_path,
    doc.upload_state,
    (doc.upload_state IN ('confirmed', 'upload_failed')) AS can_delete_immediately;
END;
$$;

REVOKE ALL ON FUNCTION public.cancel_pending_owner_application_atomic(UUID, UUID, TEXT)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.cancel_pending_owner_application_atomic(UUID, UUID, TEXT)
  TO service_role;

DROP FUNCTION IF EXISTS public.claim_expired_verification_documents(TIMESTAMPTZ, INTEGER, INTEGER);

CREATE OR REPLACE FUNCTION public.claim_expired_verification_documents(
  p_now TIMESTAMPTZ,
  p_limit INTEGER DEFAULT 100,
  p_lease_seconds INTEGER DEFAULT 900
)
RETURNS TABLE (
  id UUID,
  user_id UUID,
  application_id UUID,
  storage_bucket TEXT,
  storage_path TEXT,
  claim_token UUID,
  upload_state TEXT,
  cleanup_absence_checks INTEGER,
  cleanup_last_checked_at TIMESTAMPTZ,
  upload_started_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF p_now IS NULL OR p_limit IS NULL OR p_lease_seconds IS NULL OR
     p_limit < 1 OR p_limit > 100 OR
     p_lease_seconds < 60 OR p_lease_seconds > 3600 THEN
    RAISE EXCEPTION 'invalid verification document claim';
  END IF;

  -- Quarantine expired rows that violate the strict path contract without deleting objects.
  UPDATE public.owner_verification_documents AS document
  SET upload_state = 'quarantined',
      uploaded_at = NULL
  WHERE document.delete_after IS NOT NULL
    AND document.delete_after < p_now
    AND document.upload_state <> 'quarantined'
    AND NOT public.is_valid_owner_verification_document_binding(
      document.storage_bucket,
      document.storage_path,
      document.user_id,
      document.application_id
    );

  RETURN QUERY
  WITH candidates AS (
    SELECT document.id
    FROM public.owner_verification_documents AS document
    WHERE document.delete_after IS NOT NULL
      AND document.delete_after < p_now
      AND document.upload_state <> 'quarantined'
      AND public.is_valid_owner_verification_document_binding(
        document.storage_bucket,
        document.storage_path,
        document.user_id,
        document.application_id
      )
      AND (
        document.upload_state IN ('confirmed', 'upload_failed')
        OR (
          document.upload_state = 'uploading'
          AND COALESCE(document.upload_started_at, document.created_at, document.delete_after)
            < p_now - INTERVAL '10 minutes'
        )
      )
      AND (
        document.deletion_started_at IS NULL OR
        document.deletion_started_at <
          p_now - pg_catalog.make_interval(secs => p_lease_seconds)
      )
    ORDER BY document.delete_after, document.id
    FOR UPDATE SKIP LOCKED
    LIMIT p_limit
  )
  UPDATE public.owner_verification_documents AS document
  SET deletion_started_at = p_now,
      deletion_claim_token = pg_catalog.gen_random_uuid()
  FROM candidates
  WHERE document.id = candidates.id
  RETURNING document.id,
            document.user_id,
            document.application_id,
            document.storage_bucket,
            document.storage_path,
            document.deletion_claim_token,
            document.upload_state,
            document.cleanup_absence_checks,
            document.cleanup_last_checked_at,
            document.upload_started_at,
            document.created_at;
END;
$$;

REVOKE ALL ON FUNCTION public.claim_expired_verification_documents(TIMESTAMPTZ, INTEGER, INTEGER)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.claim_expired_verification_documents(TIMESTAMPTZ, INTEGER, INTEGER)
  TO service_role;

-- Record an absence probe for an unresolved `upload_state = 'uploading'` row:
-- preserve a durable retryable tombstone indefinitely, release the claim,
-- increment the absence counter, and defer delete_after for a spaced recheck
-- until Storage confirms object removal or an explicit admin resolution occurs.
DROP FUNCTION IF EXISTS public.record_verification_document_absence_check(UUID, UUID, TIMESTAMPTZ, INTERVAL);

CREATE OR REPLACE FUNCTION public.record_verification_document_absence_check(
  p_document_id UUID,
  p_claim_token UUID,
  p_now TIMESTAMPTZ DEFAULT pg_catalog.now(),
  p_recheck_delay INTERVAL DEFAULT INTERVAL '24 hours'
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_count INTEGER;
BEGIN
  IF p_document_id IS NULL
     OR p_claim_token IS NULL
     OR p_now IS NULL
     OR p_recheck_delay IS NULL
     OR p_recheck_delay < INTERVAL '5 minutes'
     OR p_recheck_delay > INTERVAL '7 days'
  THEN
    RETURN false;
  END IF;

  UPDATE public.owner_verification_documents
  SET cleanup_absence_checks = cleanup_absence_checks + 1,
      cleanup_last_checked_at = p_now,
      deletion_started_at = NULL,
      deletion_claim_token = NULL,
      delete_after = p_now + p_recheck_delay
  WHERE id = p_document_id
    AND deletion_claim_token = p_claim_token
    AND upload_state = 'uploading';

  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count = 1;
END;
$$;

REVOKE ALL ON FUNCTION public.record_verification_document_absence_check(UUID, UUID, TIMESTAMPTZ, INTERVAL)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.record_verification_document_absence_check(UUID, UUID, TIMESTAMPTZ, INTERVAL)
  TO service_role;

-- Never age out unresolved `upload_state = 'uploading'` rows on absence:
-- an unresolved upload can ONLY complete deletion when Storage explicitly
-- confirms an object was removed (p_object_confirmed_removed = true).
-- Only terminal states ('confirmed', 'upload_failed') may complete on absence.
DROP FUNCTION IF EXISTS public.complete_verification_document_deletion(UUID, UUID);
DROP FUNCTION IF EXISTS public.complete_verification_document_deletion(UUID, UUID, BOOLEAN);
DROP FUNCTION IF EXISTS public.complete_verification_document_deletion(UUID, UUID, BOOLEAN, TIMESTAMPTZ);

CREATE OR REPLACE FUNCTION public.complete_verification_document_deletion(
  p_document_id UUID,
  p_claim_token UUID,
  p_object_confirmed_removed BOOLEAN DEFAULT false
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_doc public.owner_verification_documents%ROWTYPE;
  v_count INTEGER;
BEGIN
  IF p_document_id IS NULL OR p_claim_token IS NULL THEN
    RETURN false;
  END IF;

  SELECT * INTO v_doc
  FROM public.owner_verification_documents
  WHERE id = p_document_id
    AND deletion_claim_token = p_claim_token
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN false;
  END IF;

  IF v_doc.upload_state = 'uploading'
     AND NOT COALESCE(p_object_confirmed_removed, false)
  THEN
    RAISE EXCEPTION 'unresolved_upload_requires_confirmed_object_removal'
      USING ERRCODE = '40001';
  END IF;

  IF v_doc.upload_state NOT IN ('confirmed', 'upload_failed', 'uploading') THEN
    RETURN false;
  END IF;

  DELETE FROM public.owner_verification_documents
  WHERE id = p_document_id
    AND deletion_claim_token = p_claim_token
    AND (
      upload_state IN ('confirmed', 'upload_failed')
      OR (upload_state = 'uploading' AND COALESCE(p_object_confirmed_removed, false))
    );

  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count = 1;
END;
$$;

REVOKE ALL ON FUNCTION public.complete_verification_document_deletion(UUID, UUID, BOOLEAN)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.complete_verification_document_deletion(UUID, UUID, BOOLEAN)
  TO service_role;

-- ============================================================================
-- 3. DB-enforced owner moderation & atomic listing/offering/photo update
-- ============================================================================

-- Direct browser/authenticated writes to boarding-house tables bypass server
-- moderation checks and transactional photo/offering reconciliation. Keep
-- read policies intact and route all mutations through service_role actions/RPCs.
DROP POLICY IF EXISTS "Owners can create boarding house drafts"
  ON public.boarding_house_listings;
DROP POLICY IF EXISTS "Owners can update their own non-suspended boarding houses"
  ON public.boarding_house_listings;

DROP POLICY IF EXISTS "Owners can manage their own boarding house offerings"
  ON public.boarding_house_offerings;
DROP POLICY IF EXISTS "Owners and admins can read their own boarding house offerings"
  ON public.boarding_house_offerings;
CREATE POLICY "Owners and admins can read their own boarding house offerings"
  ON public.boarding_house_offerings
  FOR SELECT
  TO authenticated
  USING (
    listing_id IN (
      SELECT listing.id
      FROM public.boarding_house_listings AS listing
      JOIN public.owner_profiles AS owner_profile
        ON owner_profile.id = listing.owner_id
      WHERE owner_profile.user_id = (SELECT auth.uid())
    )
    OR public.has_app_role('admin'::public.app_user_role)
  );

DROP POLICY IF EXISTS "Owners can manage their own boarding house photos"
  ON public.boarding_house_photos;
DROP POLICY IF EXISTS "Owners and admins can read their own boarding house photos"
  ON public.boarding_house_photos;
CREATE POLICY "Owners and admins can read their own boarding house photos"
  ON public.boarding_house_photos
  FOR SELECT
  TO authenticated
  USING (
    listing_id IN (
      SELECT listing.id
      FROM public.boarding_house_listings AS listing
      JOIN public.owner_profiles AS owner_profile
        ON owner_profile.id = listing.owner_id
      WHERE owner_profile.user_id = (SELECT auth.uid())
    )
    OR public.has_app_role('admin'::public.app_user_role)
  );

REVOKE INSERT, UPDATE, DELETE
  ON TABLE public.boarding_house_listings,
           public.boarding_house_offerings,
           public.boarding_house_photos
  FROM anon, authenticated;

-- Extend owner photo write restrictions to Storage so all listing and room
-- photo writes/deletes flow strictly through server-side service_role actions
-- and the atomic listing update RPC.
DROP POLICY IF EXISTS "Owners can upload boarding house listing photos"
  ON storage.objects;
DROP POLICY IF EXISTS "Owners can manage their boarding house listing photos"
  ON storage.objects;
DROP POLICY IF EXISTS "Owners can delete their boarding house listing photos"
  ON storage.objects;

CREATE TABLE IF NOT EXISTS public.owner_listing_write_operations (
  operation_id UUID PRIMARY KEY,
  listing_id UUID NOT NULL REFERENCES public.boarding_house_listings(id) ON DELETE CASCADE,
  actor_id UUID NOT NULL,
  commit_outcome TEXT NOT NULL DEFAULT 'pending'
    CHECK (commit_outcome IN ('pending', 'committed', 'aborted', 'unknown')),
  cleanup_status TEXT NOT NULL DEFAULT 'pending'
    CHECK (cleanup_status IN ('pending', 'claimed', 'reconciled')),
  cleanup_claim_token UUID,
  cleanup_claimed_at TIMESTAMPTZ,
  staged_paths TEXT[] NOT NULL DEFAULT '{}'::TEXT[],
  retired_paths TEXT[] NOT NULL DEFAULT '{}'::TEXT[],
  created_at TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.now(),
  reconciled_at TIMESTAMPTZ,
  CONSTRAINT owner_listing_write_operations_claim_pair_check CHECK (
    (cleanup_claim_token IS NULL) = (cleanup_claimed_at IS NULL)
  ),
  CONSTRAINT owner_listing_write_operations_claimed_state_check CHECK (
    (cleanup_status = 'claimed') = (cleanup_claim_token IS NOT NULL)
  )
);

ALTER TABLE public.owner_listing_write_operations
  ADD COLUMN IF NOT EXISTS commit_outcome TEXT NOT NULL DEFAULT 'pending',
  ADD COLUMN IF NOT EXISTS cleanup_status TEXT NOT NULL DEFAULT 'pending',
  ADD COLUMN IF NOT EXISTS cleanup_claim_token UUID,
  ADD COLUMN IF NOT EXISTS cleanup_claimed_at TIMESTAMPTZ;

ALTER TABLE public.owner_listing_write_operations
  DROP CONSTRAINT IF EXISTS owner_listing_write_operations_commit_outcome_check,
  DROP CONSTRAINT IF EXISTS owner_listing_write_operations_cleanup_status_check,
  DROP CONSTRAINT IF EXISTS owner_listing_write_operations_claim_pair_check,
  DROP CONSTRAINT IF EXISTS owner_listing_write_operations_claimed_state_check;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'owner_listing_write_operations'
      AND column_name = 'status'
  ) THEN
    -- Preserve historical 'reconciled' rows as 'unknown' rather than guessing
    -- commit success from retired_paths (earlier staging recorded retired_paths
    -- before commit, and pure additions can commit with empty retired_paths).
    EXECUTE $sql$
      UPDATE public.owner_listing_write_operations
      SET commit_outcome = CASE
            WHEN status = 'committed' THEN 'committed'
            WHEN status = 'aborted' THEN 'aborted'
            WHEN status = 'reconciled' THEN 'unknown'
            ELSE 'pending'
          END,
          cleanup_status = CASE
            WHEN status = 'reconciled' THEN 'reconciled'
            ELSE 'pending'
          END
    $sql$;
    EXECUTE 'ALTER TABLE public.owner_listing_write_operations DROP CONSTRAINT IF EXISTS owner_listing_write_operations_status_check';
    EXECUTE 'ALTER TABLE public.owner_listing_write_operations DROP COLUMN IF EXISTS status';
  END IF;
END $$;

ALTER TABLE public.owner_listing_write_operations
  ADD CONSTRAINT owner_listing_write_operations_commit_outcome_check CHECK (
    commit_outcome IN ('pending', 'committed', 'aborted', 'unknown')
  ),
  ADD CONSTRAINT owner_listing_write_operations_cleanup_status_check CHECK (
    cleanup_status IN ('pending', 'claimed', 'reconciled')
  ),
  ADD CONSTRAINT owner_listing_write_operations_claim_pair_check CHECK (
    (cleanup_claim_token IS NULL) = (cleanup_claimed_at IS NULL)
  ),
  ADD CONSTRAINT owner_listing_write_operations_claimed_state_check CHECK (
    (cleanup_status = 'claimed') = (cleanup_claim_token IS NOT NULL)
  );

CREATE INDEX IF NOT EXISTS idx_owner_listing_write_operations_listing
  ON public.owner_listing_write_operations (listing_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_owner_listing_write_operations_cleanup
  ON public.owner_listing_write_operations (cleanup_status, created_at)
  WHERE cleanup_status <> 'reconciled';

ALTER TABLE public.owner_listing_write_operations ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.owner_listing_write_operations
  FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.owner_listing_write_operations
  TO service_role;

DROP FUNCTION IF EXISTS public.update_owner_listing_atomic(
  UUID, UUID, UUID, TEXT, TIMESTAMPTZ, BOOLEAN, JSONB, JSONB, JSONB, TEXT
);
DROP FUNCTION IF EXISTS public.update_owner_listing_atomic(
  UUID, UUID, UUID, TEXT, TIMESTAMPTZ, BOOLEAN, JSONB, JSONB, JSONB, TEXT, UUID, TEXT[], TEXT[]
);

CREATE OR REPLACE FUNCTION public.update_owner_listing_atomic(
  p_listing_id UUID,
  p_owner_id UUID,
  p_actor_id UUID,
  p_expected_status TEXT,
  p_expected_updated_at TIMESTAMPTZ,
  p_requires_review BOOLEAN,
  p_listing_patch JSONB,
  p_offerings JSONB,
  p_photos JSONB,
  p_moderation_event_type TEXT,
  p_operation_id UUID,
  p_staged_paths TEXT[] DEFAULT '{}'::TEXT[],
  p_retired_paths TEXT[] DEFAULT '{}'::TEXT[]
)
RETURNS TABLE (
  listing_id UUID,
  status public.boarding_house_status,
  updated_at TIMESTAMPTZ
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_listing public.boarding_house_listings%ROWTYPE;
  v_op public.owner_listing_write_operations%ROWTYPE;
  v_next_status public.boarding_house_status;
  v_next_price_min INTEGER;
  v_next_price_max INTEGER;
  v_next_updated_at TIMESTAMPTZ;
  v_photo_update JSONB;
  v_photo_insert JSONB;
  v_storage_path TEXT;
BEGIN
  IF p_operation_id IS NULL THEN
    RAISE EXCEPTION 'missing_listing_operation_id' USING ERRCODE = '22023';
  END IF;

  IF p_listing_id IS NULL
     OR p_owner_id IS NULL
     OR p_actor_id IS NULL
     OR p_expected_status IS NULL
     OR p_expected_updated_at IS NULL
     OR p_requires_review IS NULL
     OR p_listing_patch IS NULL
     OR pg_catalog.jsonb_typeof(p_listing_patch) <> 'object'
     OR p_offerings IS NULL
     OR pg_catalog.jsonb_typeof(p_offerings) <> 'array'
     OR pg_catalog.jsonb_array_length(p_offerings) < 1
     OR pg_catalog.jsonb_array_length(p_offerings) > 10
     OR p_photos IS NULL
     OR pg_catalog.jsonb_typeof(p_photos) <> 'object'
     OR p_moderation_event_type IS NULL
     OR p_moderation_event_type NOT IN ('owner_edited', 'owner_resubmitted_for_review')
  THEN
    RAISE EXCEPTION 'invalid_listing_update_parameters' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_listing
  FROM public.boarding_house_listings
  WHERE id = p_listing_id
  FOR UPDATE;

  IF NOT FOUND OR v_listing.owner_id <> p_owner_id THEN
    RAISE EXCEPTION 'listing_not_found' USING ERRCODE = 'P0002';
  END IF;

  IF v_listing.status = 'suspended'::public.boarding_house_status THEN
    RAISE EXCEPTION 'listing_suspended' USING ERRCODE = '42501';
  END IF;

  IF v_listing.status::TEXT <> p_expected_status
     OR v_listing.updated_at <> p_expected_updated_at
  THEN
    RAISE EXCEPTION 'listing_conflict' USING ERRCODE = '40001';
  END IF;

  -- Lock the pre-staged write operation under the exact same row lock used by
  -- cleanup claims so an aborted or cleanup-claimed operation can NEVER publish.
  SELECT * INTO v_op
  FROM public.owner_listing_write_operations AS op
  WHERE op.operation_id = p_operation_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'listing_operation_not_staged' USING ERRCODE = '40001';
  END IF;

  IF v_op.listing_id <> p_listing_id OR v_op.actor_id <> p_actor_id THEN
    RAISE EXCEPTION 'invalid_listing_update_parameters' USING ERRCODE = '22023';
  END IF;

  IF v_op.commit_outcome <> 'pending' OR v_op.cleanup_status <> 'pending' THEN
    RAISE EXCEPTION 'listing_operation_not_staged' USING ERRCODE = '40001';
  END IF;

  v_next_status := CASE
    WHEN p_requires_review THEN 'pending_review'::public.boarding_house_status
    ELSE v_listing.status
  END;

  v_next_price_min := NULLIF(p_listing_patch->>'price_min', '')::INTEGER;
  v_next_price_max := NULLIF(p_listing_patch->>'price_max', '')::INTEGER;

  UPDATE public.boarding_house_listings
  SET
    name = p_listing_patch->>'name',
    description = COALESCE(p_listing_patch->>'description', ''),
    address_line = p_listing_patch->>'address_line',
    latitude = (p_listing_patch->>'latitude')::DOUBLE PRECISION,
    longitude = (p_listing_patch->>'longitude')::DOUBLE PRECISION,
    contact_phone = NULLIF(p_listing_patch->>'contact_phone', ''),
    contact_facebook = NULLIF(p_listing_patch->>'contact_facebook', ''),
    contact_email = NULLIF(p_listing_patch->>'contact_email', ''),
    price_min = v_next_price_min,
    price_max = v_next_price_max,
    price_changed_at = CASE
      WHEN v_next_price_min IS DISTINCT FROM v_listing.price_min
           OR v_next_price_max IS DISTINCT FROM v_listing.price_max
        THEN pg_catalog.now()
      ELSE v_listing.price_changed_at
    END,
    available_slots = NULLIF(p_listing_patch->>'available_slots', '')::INTEGER,
    thumbnail_url = NULLIF(p_listing_patch->>'thumbnail_url', ''),
    room_types = COALESCE(
      (
        SELECT pg_catalog.array_agg(elem::public.boarding_house_room_type)
        FROM pg_catalog.jsonb_array_elements_text(
          COALESCE(p_listing_patch->'room_types', '[]'::JSONB)
        ) AS elem
      ),
      ARRAY[]::public.boarding_house_room_type[]
    ),
    occupancy_policies = COALESCE(
      (
        SELECT pg_catalog.array_agg(elem::public.boarding_house_occupancy_policy)
        FROM pg_catalog.jsonb_array_elements_text(
          COALESCE(p_listing_patch->'occupancy_policies', '[]'::JSONB)
        ) AS elem
      ),
      ARRAY[]::public.boarding_house_occupancy_policy[]
    ),
    wifi = COALESCE((p_listing_patch->>'wifi')::BOOLEAN, false),
    cooking_allowed = COALESCE((p_listing_patch->>'cooking_allowed')::BOOLEAN, false),
    furnished = COALESCE((p_listing_patch->>'furnished')::BOOLEAN, false),
    water_included = COALESCE((p_listing_patch->>'water_included')::BOOLEAN, false),
    electricity_included = COALESCE((p_listing_patch->>'electricity_included')::BOOLEAN, false),
    private_bathroom = COALESCE((p_listing_patch->>'private_bathroom')::BOOLEAN, false),
    advance_months = NULLIF(p_listing_patch->>'advance_months', '')::SMALLINT,
    deposit_months = NULLIF(p_listing_patch->>'deposit_months', '')::SMALLINT,
    air_conditioning = COALESCE((p_listing_patch->>'air_conditioning')::BOOLEAN, false),
    laundry_area = COALESCE((p_listing_patch->>'laundry_area')::BOOLEAN, false),
    drying_area = COALESCE((p_listing_patch->>'drying_area')::BOOLEAN, false),
    parking = COALESCE((p_listing_patch->>'parking')::BOOLEAN, false),
    study_area = COALESCE((p_listing_patch->>'study_area')::BOOLEAN, false),
    safety_features = COALESCE(
      (
        SELECT pg_catalog.array_agg(elem)
        FROM pg_catalog.jsonb_array_elements_text(
          COALESCE(p_listing_patch->'safety_features', '[]'::JSONB)
        ) AS elem
      ),
      ARRAY[]::TEXT[]
    ),
    appliance_fee = NULLIF(p_listing_patch->>'appliance_fee', '')::INTEGER,
    mobile_carriers = COALESCE(
      (
        SELECT pg_catalog.array_agg(elem)
        FROM pg_catalog.jsonb_array_elements_text(
          COALESCE(p_listing_patch->'mobile_carriers', '[]'::JSONB)
        ) AS elem
      ),
      ARRAY[]::TEXT[]
    ),
    has_curfew = COALESCE((p_listing_patch->>'has_curfew')::BOOLEAN, false),
    curfew_time = NULLIF(p_listing_patch->>'curfew_time', '')::TIME,
    allows_visitors = COALESCE((p_listing_patch->>'allows_visitors')::BOOLEAN, false),
    allows_pets = COALESCE((p_listing_patch->>'allows_pets')::BOOLEAN, false),
    smoking_allowed = COALESCE((p_listing_patch->>'smoking_allowed')::BOOLEAN, false),
    walking_minutes_to_campus_gate =
      NULLIF(p_listing_patch->>'walking_minutes_to_campus_gate', '')::INTEGER,
    status = v_next_status,
    submitted_at = CASE
      WHEN p_requires_review THEN pg_catalog.now()
      ELSE v_listing.submitted_at
    END
  WHERE id = p_listing_id
  RETURNING public.boarding_house_listings.updated_at
  INTO v_next_updated_at;

  DELETE FROM public.boarding_house_offerings
  WHERE public.boarding_house_offerings.listing_id = p_listing_id;

  INSERT INTO public.boarding_house_offerings (
    listing_id,
    room_type,
    label,
    monthly_price,
    available_slots,
    occupancy_policy,
    capacity,
    size_sqm,
    has_aircon,
    private_bathroom,
    image_path
  )
  SELECT
    p_listing_id,
    (item->>'room_type')::public.boarding_house_room_type,
    item->>'label',
    (item->>'monthly_price')::INTEGER,
    (item->>'available_slots')::INTEGER,
    (item->>'occupancy_policy')::public.boarding_house_occupancy_policy,
    NULLIF(item->>'capacity', '')::SMALLINT,
    NULLIF(item->>'size_sqm', '')::NUMERIC(5,1),
    COALESCE((item->>'has_aircon')::BOOLEAN, false),
    COALESCE((item->>'private_bathroom')::BOOLEAN, false),
    NULLIF(item->>'image_path', '')
  FROM pg_catalog.jsonb_array_elements(p_offerings) AS item;

  IF p_photos ? 'delete_ids'
     AND pg_catalog.jsonb_typeof(p_photos->'delete_ids') = 'array'
     AND pg_catalog.jsonb_array_length(p_photos->'delete_ids') > 0
  THEN
    DELETE FROM public.boarding_house_photos
    WHERE public.boarding_house_photos.listing_id = p_listing_id
      AND public.boarding_house_photos.id IN (
        SELECT elem::UUID
        FROM pg_catalog.jsonb_array_elements_text(p_photos->'delete_ids') AS elem
      );
  END IF;

  IF p_photos ? 'updates'
     AND pg_catalog.jsonb_typeof(p_photos->'updates') = 'array'
  THEN
    FOR v_photo_update IN
      SELECT value FROM pg_catalog.jsonb_array_elements(p_photos->'updates')
    LOOP
      UPDATE public.boarding_house_photos
      SET sort_order = (v_photo_update->>'sort_order')::INTEGER,
          alt_text = CASE
            WHEN v_photo_update ? 'alt_text'
              THEN COALESCE(v_photo_update->>'alt_text', '')
            ELSE alt_text
          END
      WHERE public.boarding_house_photos.listing_id = p_listing_id
        AND public.boarding_house_photos.id = (v_photo_update->>'id')::UUID;
    END LOOP;
  END IF;

  IF p_photos ? 'inserts'
     AND pg_catalog.jsonb_typeof(p_photos->'inserts') = 'array'
     AND pg_catalog.jsonb_array_length(p_photos->'inserts') > 0
  THEN
    FOR v_photo_insert IN
      SELECT value FROM pg_catalog.jsonb_array_elements(p_photos->'inserts')
    LOOP
      v_storage_path := v_photo_insert->>'storage_path';
      IF v_storage_path IS NULL
         OR v_storage_path !~* ('^' || p_listing_id::TEXT || '/[0-9a-f-]+\.webp$')
      THEN
        RAISE EXCEPTION 'invalid_photo_path' USING ERRCODE = '22023';
      END IF;

      INSERT INTO public.boarding_house_photos (
        listing_id,
        storage_bucket,
        storage_path,
        public_url,
        alt_text,
        sort_order
      )
      VALUES (
        p_listing_id,
        'boarding-house-photos',
        v_storage_path,
        COALESCE(NULLIF(v_photo_insert->>'public_url', ''), v_storage_path),
        COALESCE(v_photo_insert->>'alt_text', ''),
        (v_photo_insert->>'sort_order')::INTEGER
      );
    END LOOP;
  END IF;

  INSERT INTO public.boarding_house_moderation_events (
    listing_id,
    actor_id,
    event_type,
    note
  )
  VALUES (
    p_listing_id,
    p_actor_id,
    p_moderation_event_type,
    NULL
  );

  UPDATE public.owner_listing_write_operations
  SET commit_outcome = 'committed',
      staged_paths = COALESCE(p_staged_paths, ARRAY[]::TEXT[]),
      retired_paths = COALESCE(p_retired_paths, ARRAY[]::TEXT[])
  WHERE operation_id = p_operation_id
    AND commit_outcome = 'pending'
    AND cleanup_status = 'pending';

  IF NOT FOUND THEN
    RAISE EXCEPTION 'listing_operation_not_staged' USING ERRCODE = '40001';
  END IF;

  RETURN QUERY SELECT p_listing_id, v_next_status, v_next_updated_at;
END;
$$;

REVOKE ALL ON FUNCTION public.update_owner_listing_atomic(
  UUID, UUID, UUID, TEXT, TIMESTAMPTZ, BOOLEAN, JSONB, JSONB, JSONB, TEXT, UUID, TEXT[], TEXT[]
) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.update_owner_listing_atomic(
  UUID, UUID, UUID, TEXT, TIMESTAMPTZ, BOOLEAN, JSONB, JSONB, JSONB, TEXT, UUID, TEXT[], TEXT[]
) TO service_role;

DROP FUNCTION IF EXISTS public.claim_owner_listing_write_operation_cleanup(
  TIMESTAMPTZ, INTERVAL, INTERVAL, UUID, INTEGER
);

CREATE OR REPLACE FUNCTION public.claim_owner_listing_write_operation_cleanup(
  p_now TIMESTAMPTZ DEFAULT pg_catalog.now(),
  p_grace_interval INTERVAL DEFAULT INTERVAL '5 minutes',
  p_staged_grace_interval INTERVAL DEFAULT INTERVAL '15 minutes',
  p_claim_token UUID DEFAULT NULL,
  p_limit INTEGER DEFAULT 25
)
RETURNS TABLE (
  operation_id UUID,
  listing_id UUID,
  actor_id UUID,
  commit_outcome TEXT,
  staged_paths TEXT[],
  retired_paths TEXT[],
  created_at TIMESTAMPTZ
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_limit INTEGER;
BEGIN
  IF p_now IS NULL
     OR p_claim_token IS NULL
     OR p_grace_interval IS NULL
     OR p_grace_interval < INTERVAL '0 seconds'
     OR p_staged_grace_interval IS NULL
     OR p_staged_grace_interval < INTERVAL '0 seconds'
  THEN
    RAISE EXCEPTION 'invalid_listing_cleanup_claim_parameters' USING ERRCODE = '22023';
  END IF;

  v_limit := LEAST(GREATEST(COALESCE(p_limit, 25), 1), 100);

  RETURN QUERY
  WITH candidates AS (
    SELECT op.operation_id
    FROM public.owner_listing_write_operations AS op
    WHERE (
      op.cleanup_status = 'pending'
      OR (
        op.cleanup_status = 'claimed'
        AND op.cleanup_claimed_at < p_now - INTERVAL '15 minutes'
      )
    )
    AND (
      (
        op.commit_outcome = 'committed'
        AND op.created_at < p_now - p_grace_interval
      )
      OR (
        op.commit_outcome IN ('pending', 'aborted')
        AND op.created_at < p_now - p_staged_grace_interval
      )
    )
    ORDER BY op.created_at ASC, op.operation_id ASC
    FOR UPDATE SKIP LOCKED
    LIMIT v_limit
  )
  UPDATE public.owner_listing_write_operations AS op
  SET commit_outcome = CASE
        WHEN op.commit_outcome = 'pending' THEN 'aborted'
        ELSE op.commit_outcome
      END,
      cleanup_status = 'claimed',
      cleanup_claim_token = p_claim_token,
      cleanup_claimed_at = p_now
  FROM candidates
  WHERE op.operation_id = candidates.operation_id
  RETURNING
    op.operation_id,
    op.listing_id,
    op.actor_id,
    op.commit_outcome,
    op.staged_paths,
    op.retired_paths,
    op.created_at;
END;
$$;

REVOKE ALL ON FUNCTION public.claim_owner_listing_write_operation_cleanup(
  TIMESTAMPTZ, INTERVAL, INTERVAL, UUID, INTEGER
) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.claim_owner_listing_write_operation_cleanup(
  TIMESTAMPTZ, INTERVAL, INTERVAL, UUID, INTEGER
) TO service_role;

DROP FUNCTION IF EXISTS public.claim_single_owner_listing_operation_cleanup(
  UUID, UUID, BOOLEAN, TIMESTAMPTZ
);

CREATE OR REPLACE FUNCTION public.claim_single_owner_listing_operation_cleanup(
  p_operation_id UUID,
  p_claim_token UUID,
  p_abort_if_pending BOOLEAN DEFAULT false,
  p_now TIMESTAMPTZ DEFAULT pg_catalog.now()
)
RETURNS TABLE (
  operation_id UUID,
  listing_id UUID,
  commit_outcome TEXT,
  staged_paths TEXT[],
  retired_paths TEXT[]
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_op public.owner_listing_write_operations%ROWTYPE;
  v_next_outcome TEXT;
BEGIN
  IF p_operation_id IS NULL OR p_claim_token IS NULL OR p_now IS NULL THEN
    RAISE EXCEPTION 'invalid_listing_cleanup_claim_parameters' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_op
  FROM public.owner_listing_write_operations AS op
  WHERE op.operation_id = p_operation_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN;
  END IF;

  IF v_op.cleanup_status = 'reconciled' THEN
    RETURN;
  END IF;

  IF v_op.cleanup_status = 'claimed'
     AND v_op.cleanup_claimed_at >= p_now - INTERVAL '15 minutes'
  THEN
    RETURN;
  END IF;

  IF COALESCE(p_abort_if_pending, false) THEN
    IF v_op.commit_outcome NOT IN ('pending', 'aborted') THEN
      RETURN;
    END IF;
    v_next_outcome := 'aborted';
  ELSE
    IF v_op.commit_outcome <> 'committed' THEN
      RETURN;
    END IF;
    v_next_outcome := 'committed';
  END IF;

  RETURN QUERY
  UPDATE public.owner_listing_write_operations AS op
  SET commit_outcome = v_next_outcome,
      cleanup_status = 'claimed',
      cleanup_claim_token = p_claim_token,
      cleanup_claimed_at = p_now
  WHERE op.operation_id = p_operation_id
  RETURNING
    op.operation_id,
    op.listing_id,
    op.commit_outcome,
    op.staged_paths,
    op.retired_paths;
END;
$$;

REVOKE ALL ON FUNCTION public.claim_single_owner_listing_operation_cleanup(
  UUID, UUID, BOOLEAN, TIMESTAMPTZ
) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.claim_single_owner_listing_operation_cleanup(
  UUID, UUID, BOOLEAN, TIMESTAMPTZ
) TO service_role;

DROP FUNCTION IF EXISTS public.complete_owner_listing_write_operation_cleanup(
  UUID, UUID, TIMESTAMPTZ
);

CREATE OR REPLACE FUNCTION public.complete_owner_listing_write_operation_cleanup(
  p_operation_id UUID,
  p_claim_token UUID,
  p_now TIMESTAMPTZ DEFAULT pg_catalog.now()
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_count INTEGER;
BEGIN
  IF p_operation_id IS NULL OR p_claim_token IS NULL OR p_now IS NULL THEN
    RETURN false;
  END IF;

  UPDATE public.owner_listing_write_operations
  SET cleanup_status = 'reconciled',
      cleanup_claim_token = NULL,
      cleanup_claimed_at = NULL,
      reconciled_at = p_now
  WHERE operation_id = p_operation_id
    AND cleanup_status = 'claimed'
    AND cleanup_claim_token = p_claim_token;

  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count = 1;
END;
$$;

REVOKE ALL ON FUNCTION public.complete_owner_listing_write_operation_cleanup(
  UUID, UUID, TIMESTAMPTZ
) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.complete_owner_listing_write_operation_cleanup(
  UUID, UUID, TIMESTAMPTZ
) TO service_role;

DROP FUNCTION IF EXISTS public.release_owner_listing_write_operation_cleanup(
  UUID, UUID
);

CREATE OR REPLACE FUNCTION public.release_owner_listing_write_operation_cleanup(
  p_operation_id UUID,
  p_claim_token UUID
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_count INTEGER;
BEGIN
  IF p_operation_id IS NULL OR p_claim_token IS NULL THEN
    RETURN false;
  END IF;

  UPDATE public.owner_listing_write_operations
  SET cleanup_status = 'pending',
      cleanup_claim_token = NULL,
      cleanup_claimed_at = NULL
  WHERE operation_id = p_operation_id
    AND cleanup_status = 'claimed'
    AND cleanup_claim_token = p_claim_token;

  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count = 1;
END;
$$;

REVOKE ALL ON FUNCTION public.release_owner_listing_write_operation_cleanup(
  UUID, UUID
) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.release_owner_listing_write_operation_cleanup(
  UUID, UUID
) TO service_role;

-- ============================================================================
-- 4. Atomic map suggestion approval (ADD/EDIT FACILITY & ADD/EDIT ROOM)
-- ============================================================================

ALTER TABLE public.suggestions
  ADD COLUMN IF NOT EXISTS reviewed_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS reviewed_at TIMESTAMPTZ;

DROP FUNCTION IF EXISTS public.approve_map_suggestion_atomic(
  UUID, UUID, JSONB, JSONB, UUID
);

CREATE OR REPLACE FUNCTION public.approve_map_suggestion_atomic(
  p_suggestion_id UUID,
  p_reviewer_id UUID,
  p_facility_payload JSONB,
  p_room_payload JSONB,
  p_target_room_id UUID,
  p_expected_suggestion_type public.suggestion_type,
  p_expected_suggestion_revision TIMESTAMPTZ,
  p_expected_parent_facility_id UUID,
  p_expected_target_updated_at TIMESTAMPTZ
)
RETURNS TABLE (
  suggestion_id UUID,
  suggestion_type public.suggestion_type,
  target_id UUID,
  created_room_id UUID
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_suggestion public.suggestions%ROWTYPE;
  v_facility public.facilities%ROWTYPE;
  v_room public.rooms%ROWTYPE;
  v_target_id UUID;
  v_created_room_id UUID := NULL;
  v_facility_id UUID;
  v_suggestion_facility_id_text TEXT;
  v_payload_facility_id_text TEXT;
  v_payload_facility_id UUID;
  v_payload_room_id_text TEXT;
  v_payload_room_id UUID;
  v_slug TEXT;
  v_audit_payload JSONB;
BEGIN
  IF p_suggestion_id IS NULL
     OR p_reviewer_id IS NULL
     OR p_expected_suggestion_type IS NULL
     OR p_expected_suggestion_revision IS NULL
  THEN
    RAISE EXCEPTION 'missing_review_binding' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_suggestion
  FROM public.suggestions
  WHERE id = p_suggestion_id
    AND status = 'PENDING'::public.suggestion_status
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'suggestion_already_processed' USING ERRCODE = 'P0002';
  END IF;

  IF v_suggestion.type <> p_expected_suggestion_type
     OR COALESCE(v_suggestion.updated_at, v_suggestion.created_at)
        IS DISTINCT FROM p_expected_suggestion_revision
  THEN
    RAISE EXCEPTION 'suggestion_stale_review' USING ERRCODE = '40001';
  END IF;

  IF v_suggestion.type = 'ADD_FACILITY'::public.suggestion_type THEN
    IF p_expected_parent_facility_id IS NOT NULL
       OR p_target_room_id IS NOT NULL
       OR p_expected_target_updated_at IS NOT NULL
    THEN
      RAISE EXCEPTION 'target_binding_mismatch' USING ERRCODE = '40001';
    END IF;

    IF p_facility_payload IS NULL
       OR pg_catalog.jsonb_typeof(p_facility_payload) <> 'object'
    THEN
      RAISE EXCEPTION 'invalid_facility_payload' USING ERRCODE = '22023';
    END IF;

    v_slug := COALESCE(
      NULLIF(p_facility_payload->>'slug', ''),
      pg_catalog.regexp_replace(
        pg_catalog.lower(p_facility_payload->>'name'),
        '\s+',
        '-',
        'g'
      )
    );

    INSERT INTO public.facilities (
      code,
      name,
      slug,
      description,
      category,
      has_rooms,
      latitude,
      longitude,
      image_url,
      image_credit,
      website,
      facebook,
      phone
    )
    VALUES (
      NULLIF(p_facility_payload->>'code', ''),
      p_facility_payload->>'name',
      v_slug,
      NULLIF(p_facility_payload->>'description', ''),
      (p_facility_payload->>'category')::public.facility_category,
      COALESCE((p_facility_payload->>'has_rooms')::BOOLEAN, false),
      (p_facility_payload->>'latitude')::DOUBLE PRECISION,
      (p_facility_payload->>'longitude')::DOUBLE PRECISION,
      NULLIF(p_facility_payload->>'image_url', ''),
      NULLIF(p_facility_payload->>'image_credit', ''),
      NULLIF(p_facility_payload->>'website', ''),
      NULLIF(p_facility_payload->>'facebook', ''),
      NULLIF(p_facility_payload->>'phone', '')
    )
    RETURNING id INTO v_target_id;

    v_audit_payload := COALESCE(
      p_facility_payload->'audit_payload',
      v_suggestion.payload
    );

  ELSIF v_suggestion.type = 'EDIT_FACILITY'::public.suggestion_type THEN
    IF p_expected_parent_facility_id IS NULL
       OR p_expected_target_updated_at IS NULL
    THEN
      RAISE EXCEPTION 'missing_review_binding' USING ERRCODE = '22023';
    END IF;

    IF p_target_room_id IS NOT NULL THEN
      RAISE EXCEPTION 'target_binding_mismatch' USING ERRCODE = '40001';
    END IF;

    IF v_suggestion.target_id IS NULL
       OR p_facility_payload IS NULL
       OR pg_catalog.jsonb_typeof(p_facility_payload) <> 'object'
    THEN
      RAISE EXCEPTION 'invalid_facility_payload' USING ERRCODE = '22023';
    END IF;

    IF v_suggestion.target_id <> p_expected_parent_facility_id THEN
      RAISE EXCEPTION 'target_facility_mismatch' USING ERRCODE = '40001';
    END IF;

    SELECT * INTO v_facility
    FROM public.facilities
    WHERE id = v_suggestion.target_id
    FOR UPDATE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'target_facility_not_found' USING ERRCODE = 'P0002';
    END IF;

    IF COALESCE(v_facility.updated_at, v_facility.created_at)
       IS DISTINCT FROM p_expected_target_updated_at
    THEN
      RAISE EXCEPTION 'target_modified_since_review' USING ERRCODE = '40001';
    END IF;

    UPDATE public.facilities
    SET
      code = CASE
        WHEN p_facility_payload ? 'code'
          THEN NULLIF(p_facility_payload->>'code', '')
        ELSE code
      END,
      name = CASE
        WHEN p_facility_payload ? 'name'
          THEN p_facility_payload->>'name'
        ELSE name
      END,
      slug = CASE
        WHEN p_facility_payload ? 'slug'
          THEN p_facility_payload->>'slug'
        ELSE slug
      END,
      description = CASE
        WHEN p_facility_payload ? 'description'
          THEN NULLIF(p_facility_payload->>'description', '')
        ELSE description
      END,
      category = CASE
        WHEN p_facility_payload ? 'category'
          THEN (p_facility_payload->>'category')::public.facility_category
        ELSE category
      END,
      has_rooms = CASE
        WHEN p_facility_payload ? 'has_rooms'
          THEN (p_facility_payload->>'has_rooms')::BOOLEAN
        ELSE has_rooms
      END,
      latitude = CASE
        WHEN p_facility_payload ? 'latitude'
          THEN (p_facility_payload->>'latitude')::DOUBLE PRECISION
        ELSE latitude
      END,
      longitude = CASE
        WHEN p_facility_payload ? 'longitude'
          THEN (p_facility_payload->>'longitude')::DOUBLE PRECISION
        ELSE longitude
      END,
      image_url = CASE
        WHEN p_facility_payload ? 'image_url'
          THEN NULLIF(p_facility_payload->>'image_url', '')
        ELSE image_url
      END,
      image_credit = CASE
        WHEN p_facility_payload ? 'image_credit'
          THEN NULLIF(p_facility_payload->>'image_credit', '')
        ELSE image_credit
      END,
      website = CASE
        WHEN p_facility_payload ? 'website'
          THEN NULLIF(p_facility_payload->>'website', '')
        ELSE website
      END,
      facebook = CASE
        WHEN p_facility_payload ? 'facebook'
          THEN NULLIF(p_facility_payload->>'facebook', '')
        ELSE facebook
      END,
      phone = CASE
        WHEN p_facility_payload ? 'phone'
          THEN NULLIF(p_facility_payload->>'phone', '')
        ELSE phone
      END
    WHERE id = v_facility.id;

    v_target_id := v_facility.id;
    v_audit_payload := COALESCE(
      p_facility_payload->'audit_payload',
      v_suggestion.payload
    );

  ELSIF v_suggestion.type = 'ADD_ROOM'::public.suggestion_type THEN
    IF p_expected_parent_facility_id IS NULL
       OR p_expected_target_updated_at IS NULL
    THEN
      RAISE EXCEPTION 'missing_review_binding' USING ERRCODE = '22023';
    END IF;

    IF p_target_room_id IS NOT NULL THEN
      RAISE EXCEPTION 'target_binding_mismatch' USING ERRCODE = '40001';
    END IF;

    IF p_room_payload IS NULL
       OR pg_catalog.jsonb_typeof(p_room_payload) <> 'object'
    THEN
      RAISE EXCEPTION 'invalid_room_payload' USING ERRCODE = '22023';
    END IF;

    -- Resolve canonical target facility strictly from the locked suggestion row
    -- (never from the mutable approved p_room_payload).
    IF v_suggestion.target_id IS NOT NULL THEN
      v_facility_id := v_suggestion.target_id;
    ELSE
      v_suggestion_facility_id_text := NULLIF(
        pg_catalog.btrim(v_suggestion.payload->>'facilityId'),
        ''
      );
      IF v_suggestion_facility_id_text IS NULL
         OR v_suggestion_facility_id_text !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      THEN
        RAISE EXCEPTION 'missing_target_facility' USING ERRCODE = '22023';
      END IF;
      v_facility_id := v_suggestion_facility_id_text::UUID;
    END IF;

    IF v_facility_id <> p_expected_parent_facility_id THEN
      RAISE EXCEPTION 'target_facility_mismatch' USING ERRCODE = '40001';
    END IF;

    v_payload_facility_id_text := NULLIF(
      pg_catalog.btrim(p_room_payload->>'facility_id'),
      ''
    );
    IF v_payload_facility_id_text IS NOT NULL THEN
      IF v_payload_facility_id_text !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
        RAISE EXCEPTION 'target_facility_mismatch' USING ERRCODE = '40001';
      END IF;
      v_payload_facility_id := v_payload_facility_id_text::UUID;
      IF v_payload_facility_id <> v_facility_id THEN
        RAISE EXCEPTION 'target_facility_mismatch' USING ERRCODE = '40001';
      END IF;
    END IF;

    SELECT * INTO v_facility
    FROM public.facilities
    WHERE id = v_facility_id
    FOR UPDATE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'target_facility_not_found' USING ERRCODE = 'P0002';
    END IF;

    IF COALESCE(v_facility.updated_at, v_facility.created_at)
       IS DISTINCT FROM p_expected_target_updated_at
    THEN
      RAISE EXCEPTION 'target_modified_since_review' USING ERRCODE = '40001';
    END IF;

    INSERT INTO public.rooms (
      facility_id,
      room_code,
      name,
      description,
      floor,
      image_url,
      image_credit
    )
    VALUES (
      v_facility.id,
      p_room_payload->>'room_code',
      NULLIF(p_room_payload->>'name', ''),
      NULLIF(p_room_payload->>'description', ''),
      NULLIF(p_room_payload->>'floor', '')::INTEGER,
      NULLIF(p_room_payload->>'image_url', ''),
      NULLIF(p_room_payload->>'image_credit', '')
    )
    RETURNING id INTO v_created_room_id;

    v_target_id := COALESCE(v_suggestion.target_id, v_facility.id);
    v_audit_payload := COALESCE(
      p_room_payload->'audit_payload',
      v_suggestion.payload
    ) || pg_catalog.jsonb_build_object('roomId', v_created_room_id);

  ELSIF v_suggestion.type = 'EDIT_ROOM'::public.suggestion_type THEN
    IF p_target_room_id IS NULL
       OR p_expected_parent_facility_id IS NULL
       OR p_expected_target_updated_at IS NULL
    THEN
      RAISE EXCEPTION 'missing_review_binding' USING ERRCODE = '22023';
    END IF;

    IF p_room_payload IS NULL
       OR pg_catalog.jsonb_typeof(p_room_payload) <> 'object'
    THEN
      RAISE EXCEPTION 'invalid_room_payload' USING ERRCODE = '22023';
    END IF;

    SELECT * INTO v_room
    FROM public.rooms
    WHERE id = p_target_room_id
    FOR UPDATE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'target_room_not_found' USING ERRCODE = 'P0002';
    END IF;

    IF v_room.facility_id <> p_expected_parent_facility_id THEN
      RAISE EXCEPTION 'target_facility_mismatch' USING ERRCODE = '40001';
    END IF;

    -- Bind the stored room pointer under the SQL lock, including historical
    -- rows where suggestions.target_id pointed to the parent facility_id and
    -- suggestions.payload->>'roomId' identified the specific room.
    v_payload_room_id_text := NULLIF(pg_catalog.btrim(v_suggestion.payload->>'roomId'), '');
    IF v_payload_room_id_text IS NOT NULL THEN
      IF v_payload_room_id_text !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
        RAISE EXCEPTION 'target_room_mismatch' USING ERRCODE = '40001';
      END IF;
      v_payload_room_id := v_payload_room_id_text::UUID;
      IF v_payload_room_id <> v_room.id THEN
        RAISE EXCEPTION 'target_room_mismatch' USING ERRCODE = '40001';
      END IF;
      IF v_suggestion.target_id IS NOT NULL
         AND v_suggestion.target_id <> v_room.id
         AND v_suggestion.target_id <> v_room.facility_id
      THEN
        RAISE EXCEPTION 'target_room_mismatch' USING ERRCODE = '40001';
      END IF;
    ELSE
      IF v_suggestion.target_id IS DISTINCT FROM v_room.id THEN
        RAISE EXCEPTION 'target_room_mismatch' USING ERRCODE = '40001';
      END IF;
    END IF;

    IF p_room_payload ? 'facility_id'
       AND NULLIF(p_room_payload->>'facility_id', '')::UUID
           IS DISTINCT FROM v_room.facility_id
    THEN
      RAISE EXCEPTION 'target_facility_mismatch' USING ERRCODE = '40001';
    END IF;

    IF COALESCE(v_room.updated_at, v_room.created_at)
       IS DISTINCT FROM p_expected_target_updated_at
    THEN
      RAISE EXCEPTION 'target_modified_since_review' USING ERRCODE = '40001';
    END IF;

    UPDATE public.rooms
    SET
      room_code = CASE
        WHEN p_room_payload ? 'room_code'
          THEN p_room_payload->>'room_code'
        ELSE room_code
      END,
      name = CASE
        WHEN p_room_payload ? 'name'
          THEN NULLIF(p_room_payload->>'name', '')
        ELSE name
      END,
      description = CASE
        WHEN p_room_payload ? 'description'
          THEN NULLIF(p_room_payload->>'description', '')
        ELSE description
      END,
      floor = CASE
        WHEN p_room_payload ? 'floor'
          THEN NULLIF(p_room_payload->>'floor', '')::INTEGER
        ELSE floor
      END,
      image_url = CASE
        WHEN p_room_payload ? 'image_url'
          THEN NULLIF(p_room_payload->>'image_url', '')
        ELSE image_url
      END,
      image_credit = CASE
        WHEN p_room_payload ? 'image_credit'
          THEN NULLIF(p_room_payload->>'image_credit', '')
        ELSE image_credit
      END
    WHERE id = v_room.id;

    v_target_id := COALESCE(v_suggestion.target_id, v_room.id);
    v_audit_payload := COALESCE(
      p_room_payload->'audit_payload',
      v_suggestion.payload
    ) || pg_catalog.jsonb_build_object('roomId', v_room.id);

  ELSE
    RAISE EXCEPTION 'unsupported_suggestion_type' USING ERRCODE = '22023';
  END IF;

  UPDATE public.suggestions
  SET status = 'APPROVED'::public.suggestion_status,
      target_id = v_target_id,
      payload = v_audit_payload,
      reviewed_by = p_reviewer_id,
      reviewed_at = pg_catalog.now()
  WHERE id = p_suggestion_id
    AND status = 'PENDING'::public.suggestion_status;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'suggestion_already_processed' USING ERRCODE = 'P0002';
  END IF;

  RETURN QUERY SELECT
    p_suggestion_id,
    v_suggestion.type,
    v_target_id,
    v_created_room_id;
END;
$$;

REVOKE ALL ON FUNCTION public.approve_map_suggestion_atomic(
  UUID, UUID, JSONB, JSONB, UUID, public.suggestion_type, TIMESTAMPTZ, UUID, TIMESTAMPTZ
) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.approve_map_suggestion_atomic(
  UUID, UUID, JSONB, JSONB, UUID, public.suggestion_type, TIMESTAMPTZ, UUID, TIMESTAMPTZ
) TO service_role;

-- ============================================================================
-- 5. Bounded rate-limit bucket cleanup
-- ============================================================================

DROP FUNCTION IF EXISTS public.cleanup_security_rate_limit_buckets(INTERVAL);

CREATE OR REPLACE FUNCTION public.cleanup_security_rate_limit_buckets(
  p_older_than INTERVAL DEFAULT INTERVAL '2 days',
  p_limit INTEGER DEFAULT 1000
)
RETURNS BIGINT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_limit INTEGER;
  v_deleted BIGINT;
BEGIN
  IF p_older_than IS NULL
     OR p_older_than < INTERVAL '1 hour'
     OR p_older_than > INTERVAL '30 days'
  THEN
    RAISE EXCEPTION 'invalid cleanup interval' USING ERRCODE = '22023';
  END IF;

  v_limit := LEAST(GREATEST(COALESCE(p_limit, 1000), 1), 5000);

  DELETE FROM public.security_rate_limit_buckets
  WHERE ctid IN (
    SELECT ctid
    FROM public.security_rate_limit_buckets
    WHERE window_start < (pg_catalog.now() - p_older_than)
    LIMIT v_limit
  );

  GET DIAGNOSTICS v_deleted = ROW_COUNT;
  RETURN v_deleted;
END;
$$;

REVOKE ALL ON FUNCTION public.cleanup_security_rate_limit_buckets(INTERVAL, INTEGER)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.cleanup_security_rate_limit_buckets(INTERVAL, INTEGER)
  TO service_role;

-- ============================================================================
-- 6. Revision-bound boarding-house listing moderation
-- ============================================================================

DROP FUNCTION IF EXISTS public.moderate_boarding_house_listing(UUID, TEXT, UUID, TEXT);
DROP FUNCTION IF EXISTS public.moderate_boarding_house_listing(UUID, TEXT, UUID, TEXT, TIMESTAMPTZ);

CREATE OR REPLACE FUNCTION public.moderate_boarding_house_listing(
  p_listing_id UUID,
  p_action TEXT,
  p_actor_id UUID,
  p_note TEXT,
  p_expected_updated_at TIMESTAMPTZ
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  listing public.boarding_house_listings%ROWTYPE;
BEGIN
  IF p_listing_id IS NULL OR p_action IS NULL OR p_actor_id IS NULL THEN
    RAISE EXCEPTION 'Invalid moderation parameters' USING ERRCODE = '22023';
  END IF;

  IF p_expected_updated_at IS NULL THEN
    RAISE EXCEPTION 'Missing listing review revision token; reload and review again.'
      USING ERRCODE = '22023';
  END IF;

  SELECT * INTO listing
  FROM public.boarding_house_listings
  WHERE id = p_listing_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Listing not found';
  END IF;

  IF listing.updated_at IS DISTINCT FROM p_expected_updated_at THEN
    RAISE EXCEPTION 'Listing changed while review was open; reload and review again.'
      USING ERRCODE = '40001';
  END IF;

  IF p_action = 'publish' THEN
    IF listing.status NOT IN (
      'pending_review'::public.boarding_house_status,
      'unpublished'::public.boarding_house_status,
      'suspended'::public.boarding_house_status,
      'draft'::public.boarding_house_status
    ) THEN
      RAISE EXCEPTION 'Cannot publish a listing in status %', listing.status;
    END IF;
    UPDATE public.boarding_house_listings
      SET status = 'published'::public.boarding_house_status,
          verification_status = 'verified'::public.boarding_house_verification_status,
          published_at = pg_catalog.now(),
          suspended_at = NULL,
          rejected_at = NULL,
          moderation_note = NULL
      WHERE id = p_listing_id;
  ELSIF p_action = 'reject' THEN
    UPDATE public.boarding_house_listings
      SET status = 'rejected'::public.boarding_house_status,
          rejected_at = pg_catalog.now(),
          moderation_note = p_note
      WHERE id = p_listing_id;
  ELSIF p_action = 'unpublish' THEN
    UPDATE public.boarding_house_listings
      SET status = 'unpublished'::public.boarding_house_status,
          moderation_note = p_note
      WHERE id = p_listing_id;
  ELSIF p_action = 'suspend' THEN
    UPDATE public.boarding_house_listings
      SET status = 'suspended'::public.boarding_house_status,
          suspended_at = pg_catalog.now(),
          moderation_note = p_note
      WHERE id = p_listing_id;
  ELSE
    RAISE EXCEPTION 'Unknown moderation action %', p_action;
  END IF;

  INSERT INTO public.boarding_house_moderation_events (listing_id, actor_id, event_type, note)
  VALUES (p_listing_id, p_actor_id, 'listing_' || p_action, p_note);
END;
$$;

REVOKE ALL ON FUNCTION public.moderate_boarding_house_listing(UUID, TEXT, UUID, TEXT, TIMESTAMPTZ)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.moderate_boarding_house_listing(UUID, TEXT, UUID, TEXT, TIMESTAMPTZ)
  TO service_role;
