-- Additive, idempotent categorization support for AI knowledge entries.

ALTER TABLE public.ai_knowledge_entries
  ADD COLUMN IF NOT EXISTS category TEXT NOT NULL DEFAULT 'general';

ALTER TABLE public.ai_knowledge_entries
  DROP CONSTRAINT IF EXISTS ai_knowledge_entries_category_check;

ALTER TABLE public.ai_knowledge_entries
  ADD CONSTRAINT ai_knowledge_entries_category_check CHECK (
    category IN (
      'general',
      'academics',
      'admissions',
      'registrar',
      'student_services',
      'facilities',
      'housing',
      'policies',
      'events'
    )
  );

-- Deterministic, non-destructive backfill only for entries currently in 'general'.
-- Manually categorized entries are never modified, and rows that remain 'general'
-- are not touched so updated_at timestamps stay intact.
WITH categorized AS (
  SELECT
    entry.id,
    CASE
      WHEN searchable ~* '(registrar|transcript|\ytor\y|clearance)' THEN 'registrar'
      WHEN searchable ~* '(admission|vsucat|enroll|transferee)' THEN 'admissions'
      WHEN searchable ~* '(scholarship|\yusso\y|guidance|clinic|medical|student\s+id)' THEN 'student_services'
      WHEN searchable ~* '(boarding|commut|habal|multicab|baybay)' THEN 'housing'
      WHEN searchable ~* '(library|canteen|cafeteria|\ydorm(s|itory|itories)?\y|\ygym(nasium)?\y|\yoval\y)' THEN 'facilities'
      WHEN searchable ~* '(polic(y|ies)|curfew|dress\s+code|emergency|security)' THEN 'policies'
      WHEN searchable ~* '(college|department|curriculum|program|degree|grading)' THEN 'academics'
      WHEN searchable ~* '(calendar|holiday|\yexam(s|ination)?\y|foundation|anniversary|\yevent(s)?\y)' THEN 'events'
      ELSE 'general'
    END AS inferred_category
  FROM (
    SELECT
      id,
      lower(
        coalesce(title, '') || ' ' ||
        array_to_string(coalesce(keywords, ARRAY[]::text[]), ' ')
      ) AS searchable
    FROM public.ai_knowledge_entries
    WHERE category = 'general'
  ) AS entry
)
UPDATE public.ai_knowledge_entries AS target
SET category = categorized.inferred_category
FROM categorized
WHERE
  target.id = categorized.id
  AND target.category = 'general'
  AND categorized.inferred_category <> 'general';

CREATE INDEX IF NOT EXISTS idx_ai_knowledge_entries_category_active_priority
  ON public.ai_knowledge_entries (category, is_active, priority DESC, updated_at DESC);

DROP INDEX IF EXISTS public.idx_ai_knowledge_entries_weighted_search;

CREATE INDEX IF NOT EXISTS idx_ai_knowledge_entries_weighted_search
  ON public.ai_knowledge_entries USING GIN (
    (
      setweight(to_tsvector('english'::regconfig, coalesce(title, '')), 'A') ||
      setweight(to_tsvector('english'::regconfig, coalesce(content, '')), 'B') ||
      setweight(to_tsvector('english'::regconfig, replace(coalesce(category, ''), '_', ' ')), 'C') ||
      setweight(to_tsvector('english'::regconfig, coalesce(source, '')), 'D')
    )
  );

-- Drop before recreating because the RETURNS TABLE signature adds category text.
DROP FUNCTION IF EXISTS public.search_ai_knowledge_entries(text, int, int);

CREATE OR REPLACE FUNCTION public.search_ai_knowledge_entries(
  search_query text,
  match_limit int DEFAULT 8,
  fetch_limit int DEFAULT 100
)
RETURNS TABLE (
  id uuid,
  title text,
  category text,
  content text,
  keywords text[],
  source text,
  is_active boolean,
  priority integer,
  created_at timestamptz,
  updated_at timestamptz,
  search_rank real
)
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  WITH query AS (
    SELECT
      pg_catalog.websearch_to_tsquery(
        'english'::pg_catalog.regconfig,
        coalesce(nullif(search_query, ''), ' ')
      ) AS value,
      coalesce(pg_catalog.length(pg_catalog.btrim(search_query)), 0) = 0 AS is_blank
  ),
  searchable AS (
    SELECT
      entry.*,
      (
        pg_catalog.setweight(
          pg_catalog.to_tsvector('english'::pg_catalog.regconfig, coalesce(entry.title, '')),
          'A'
        ) ||
        pg_catalog.setweight(
          pg_catalog.to_tsvector('english'::pg_catalog.regconfig, coalesce(entry.content, '')),
          'B'
        ) ||
        pg_catalog.setweight(
          pg_catalog.to_tsvector(
            'english'::pg_catalog.regconfig,
            pg_catalog.replace(coalesce(entry.category, ''), '_', ' ')
          ),
          'C'
        ) ||
        pg_catalog.setweight(
          pg_catalog.to_tsvector('english'::pg_catalog.regconfig, coalesce(entry.source, '')),
          'D'
        )
      ) AS weighted_search_vector
    FROM public.ai_knowledge_entries AS entry
  ),
  ranked AS (
    SELECT
      entry.id,
      entry.title,
      entry.category,
      entry.content,
      entry.keywords,
      entry.source,
      entry.is_active,
      entry.priority,
      entry.created_at,
      entry.updated_at,
      pg_catalog.ts_rank_cd(entry.weighted_search_vector, query.value) AS search_rank
    FROM searchable AS entry, query
    WHERE
      entry.is_active = true
      AND (
        query.is_blank
        OR entry.weighted_search_vector @@ query.value
        OR entry.keywords && pg_catalog.regexp_split_to_array(
          pg_catalog.lower(coalesce(search_query, '')),
          '[^a-z0-9.]+'
        )
      )
    ORDER BY
      CASE
        WHEN query.is_blank THEN 0
        ELSE pg_catalog.ts_rank_cd(entry.weighted_search_vector, query.value)
      END DESC,
      entry.priority DESC,
      entry.updated_at DESC
    LIMIT least(greatest(fetch_limit, match_limit), 200)
  )
  SELECT *
  FROM ranked
  ORDER BY search_rank DESC, priority DESC, updated_at DESC
  LIMIT least(match_limit, 30);
$$;

REVOKE EXECUTE ON FUNCTION public.search_ai_knowledge_entries(text, integer, integer)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.search_ai_knowledge_entries(text, integer, integer)
  TO PUBLIC, authenticated;
