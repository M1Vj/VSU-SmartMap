import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import { AI_KNOWLEDGE_CATEGORY_VALUES } from "../../lib/types/ai-knowledge.ts";

const migrationUrl = new URL(
  "../../supabase/migrations/20261204000100_ai_knowledge_categories.sql",
  import.meta.url,
);

async function migrationSql() {
  return (await readFile(migrationUrl, "utf8"))
    .replaceAll(/\s+/g, " ")
    .trim();
}

test("ai_knowledge_categories migration adds category column and canonical CHECK constraint idempotently", async () => {
  const sql = await migrationSql();

  assert.match(
    sql,
    /ALTER TABLE public\.ai_knowledge_entries ADD COLUMN IF NOT EXISTS category TEXT NOT NULL DEFAULT 'general'/,
  );
  assert.match(
    sql,
    /ALTER TABLE public\.ai_knowledge_entries DROP CONSTRAINT IF EXISTS ai_knowledge_entries_category_check/,
  );

  const checkMatch = sql.match(
    /ADD CONSTRAINT ai_knowledge_entries_category_check CHECK \( category IN \(([^)]+)\) \)/,
  );
  assert.ok(checkMatch, "ai_knowledge_entries_category_check constraint must be defined");

  const sqlCategories = Array.from(checkMatch[1].matchAll(/'([a-z_]+)'/g), (m) => m[1]);
  assert.deepEqual(sqlCategories, [...AI_KNOWLEDGE_CATEGORY_VALUES]);
});

test("ai_knowledge_categories migration runs a deterministic non-destructive backfill only for general rows", async () => {
  const sql = await migrationSql();

  assert.match(sql, /FROM public\.ai_knowledge_entries WHERE category = 'general'/);
  assert.match(
    sql,
    /AND target\.category = 'general' AND categorized\.inferred_category <> 'general'/,
  );

  for (const category of AI_KNOWLEDGE_CATEGORY_VALUES) {
    assert.match(sql, new RegExp(`'${category}'`), `backfill should account for ${category}`);
  }

  assert.doesNotMatch(sql, /TRUNCATE/i);
  assert.doesNotMatch(sql, /DELETE FROM public\.ai_knowledge_entries/i);
});

test("ai_knowledge_categories migration creates category index and weighted search index with category weight C", async () => {
  const sql = await migrationSql();

  assert.match(
    sql,
    /CREATE INDEX IF NOT EXISTS idx_ai_knowledge_entries_category_active_priority ON public\.ai_knowledge_entries \(category, is_active, priority DESC, updated_at DESC\)/,
  );
  assert.match(
    sql,
    /DROP INDEX IF EXISTS public\.idx_ai_knowledge_entries_weighted_search/,
  );
  assert.match(
    sql,
    /CREATE INDEX IF NOT EXISTS idx_ai_knowledge_entries_weighted_search ON public\.ai_knowledge_entries USING GIN[\s\S]*setweight\(to_tsvector\('english'::regconfig, replace\(coalesce\(category, ''\), '_', ' '\)\), 'C'\)/,
  );
});

test("ai_knowledge_categories migration recreates search_ai_knowledge_entries with category, empty search_path, and preserved grants", async () => {
  const sql = await migrationSql();

  assert.match(
    sql,
    /DROP FUNCTION IF EXISTS public\.search_ai_knowledge_entries\(text, int, int\)/,
  );
  assert.match(
    sql,
    /CREATE OR REPLACE FUNCTION public\.search_ai_knowledge_entries\( search_query text, match_limit int DEFAULT 8, fetch_limit int DEFAULT 100 \) RETURNS TABLE \([\s\S]*category text,[\s\S]*\) LANGUAGE sql STABLE SET search_path = ''/,
  );
  assert.doesNotMatch(sql, /SECURITY DEFINER/i);
  assert.match(sql, /FROM public\.ai_knowledge_entries AS entry/);
  assert.match(
    sql,
    /pg_catalog\.setweight\( pg_catalog\.to_tsvector\( 'english'::pg_catalog\.regconfig, pg_catalog\.replace\(coalesce\(entry\.category, ''\), '_', ' '\) \), 'C' \)/,
  );
  assert.match(
    sql,
    /REVOKE EXECUTE ON FUNCTION public\.search_ai_knowledge_entries\(text, integer, integer\) FROM PUBLIC, anon, authenticated, service_role/,
  );
  assert.match(
    sql,
    /GRANT EXECUTE ON FUNCTION public\.search_ai_knowledge_entries\(text, integer, integer\) TO PUBLIC, authenticated/,
  );
});
