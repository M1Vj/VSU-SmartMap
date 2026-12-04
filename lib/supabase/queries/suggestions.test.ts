import assert from "node:assert/strict";
import test from "node:test";
import type { SupabaseClient } from "@supabase/supabase-js";
import { pruneHistory } from "./suggestions";

type MockRow = {
  id: string;
  target_id: string;
  type: string;
  status: "PENDING" | "APPROVED" | "REJECTED";
  created_at: string;
};

function createMockClient(initialRows: MockRow[]) {
  const rows = initialRows.map((row) => ({ ...row }));
  const operations: Array<{
    action: "select" | "delete";
    filters: Array<{ op: string; column: string; value: unknown }>;
  }> = [];

  const client = {
    from(table: string) {
      assert.equal(table, "suggestions");
      return {
        select(_columns: string) {
          const filters: Array<{ op: string; column: string; value: unknown }> = [];
          let orderAsc = true;
          let limitCount: number | null = null;
          const record = { action: "select" as const, filters };
          operations.push(record);

          const builder = {
            eq(column: string, value: unknown) {
              filters.push({ op: "eq", column, value });
              return builder;
            },
            in(column: string, value: unknown[]) {
              filters.push({ op: "in", column, value });
              return builder;
            },
            order(_column: string, opts?: { ascending?: boolean }) {
              orderAsc = opts?.ascending ?? true;
              return builder;
            },
            limit(n: number) {
              limitCount = n;
              return builder;
            },
            then<TResult1 = unknown, TResult2 = never>(
              onfulfilled?: ((value: { data: Array<{ id: string }>; error: null }) => TResult1 | PromiseLike<TResult1>) | null,
              onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
            ) {
              let matched = rows.filter((row) =>
                filters.every((filter) => {
                  const field = row[filter.column as keyof MockRow];
                  if (filter.op === "eq") return field === filter.value;
                  if (filter.op === "in") return (filter.value as unknown[]).includes(field);
                  return true;
                }),
              );
              matched = matched.sort((a, b) =>
                orderAsc
                  ? a.created_at.localeCompare(b.created_at)
                  : b.created_at.localeCompare(a.created_at),
              );
              if (limitCount !== null) {
                matched = matched.slice(0, limitCount);
              }
              return Promise.resolve({
                data: matched.map((row) => ({ id: row.id })),
                error: null,
              }).then(onfulfilled, onrejected);
            },
          };
          return builder;
        },
        delete() {
          const filters: Array<{ op: string; column: string; value: unknown }> = [];
          const record = { action: "delete" as const, filters };
          operations.push(record);

          const builder = {
            eq(column: string, value: unknown) {
              filters.push({ op: "eq", column, value });
              return builder;
            },
            in(column: string, value: unknown[]) {
              filters.push({ op: "in", column, value });
              return builder;
            },
            then<TResult1 = unknown, TResult2 = never>(
              onfulfilled?: ((value: { error: null }) => TResult1 | PromiseLike<TResult1>) | null,
              onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
            ) {
              for (let i = rows.length - 1; i >= 0; i -= 1) {
                const row = rows[i];
                const matches = filters.every((filter) => {
                  const field = row[filter.column as keyof MockRow];
                  if (filter.op === "eq") return field === filter.value;
                  if (filter.op === "in") return (filter.value as unknown[]).includes(field);
                  return true;
                });
                if (matches) {
                  rows.splice(i, 1);
                }
              }
              return Promise.resolve({ error: null }).then(onfulfilled, onrejected);
            },
          };
          return builder;
        },
      };
    },
  };

  return {
    client: client as unknown as SupabaseClient,
    rows,
    operations,
  };
}

test("pruneHistory filters by APPROVED status and never deletes PENDING or REJECTED suggestions", async () => {
  const { client, rows, operations } = createMockClient([
    { id: "pending-old", target_id: "fac-1", type: "EDIT_FACILITY", status: "PENDING", created_at: "2026-01-01T00:00:00Z" },
    { id: "rejected-old", target_id: "fac-1", type: "EDIT_FACILITY", status: "REJECTED", created_at: "2026-01-02T00:00:00Z" },
    { id: "approved-1", target_id: "fac-1", type: "EDIT_FACILITY", status: "APPROVED", created_at: "2026-01-03T00:00:00Z" },
    { id: "approved-2", target_id: "fac-1", type: "EDIT_FACILITY", status: "APPROVED", created_at: "2026-01-04T00:00:00Z" },
    { id: "approved-3", target_id: "fac-1", type: "EDIT_FACILITY", status: "APPROVED", created_at: "2026-01-05T00:00:00Z" },
    { id: "approved-4", target_id: "fac-1", type: "EDIT_FACILITY", status: "APPROVED", created_at: "2026-01-06T00:00:00Z" },
  ]);

  await pruneHistory({
    targetId: "fac-1",
    type: "EDIT_FACILITY",
    limit: 2,
    client,
  });

  const remainingIds = rows.map((row) => row.id);
  assert.deepEqual(remainingIds, [
    "pending-old",
    "rejected-old",
    "approved-3",
    "approved-4",
  ]);

  for (const op of operations) {
    assert.ok(
      op.filters.some((filter) => filter.op === "eq" && filter.column === "status" && filter.value === "APPROVED"),
      `Expected ${op.action} operation to filter status = APPROVED`,
    );
  }
});

test("pruneHistory does not delete anything when APPROVED rows are below limit even with PENDING rows", async () => {
  const { client, rows, operations } = createMockClient([
    { id: "pending-1", target_id: "fac-1", type: "EDIT_FACILITY", status: "PENDING", created_at: "2026-01-01T00:00:00Z" },
    { id: "pending-2", target_id: "fac-1", type: "EDIT_FACILITY", status: "PENDING", created_at: "2026-01-02T00:00:00Z" },
    { id: "approved-1", target_id: "fac-1", type: "EDIT_FACILITY", status: "APPROVED", created_at: "2026-01-03T00:00:00Z" },
    { id: "approved-2", target_id: "fac-1", type: "EDIT_FACILITY", status: "APPROVED", created_at: "2026-01-04T00:00:00Z" },
  ]);

  await pruneHistory({
    targetId: "fac-1",
    type: "EDIT_FACILITY",
    limit: 5,
    client,
  });

  assert.equal(rows.length, 4);
  assert.equal(operations.some((op) => op.action === "delete"), false);
});

test("pruneHistory returns early when limit <= 0", async () => {
  const { client, rows, operations } = createMockClient([
    { id: "approved-1", target_id: "fac-1", type: "EDIT_FACILITY", status: "APPROVED", created_at: "2026-01-01T00:00:00Z" },
  ]);

  await pruneHistory({
    targetId: "fac-1",
    type: "EDIT_FACILITY",
    limit: 0,
    client,
  });

  assert.equal(rows.length, 1);
  assert.equal(operations.length, 0);
});
