import assert from "node:assert/strict";
import test, { mock } from "node:test";

let adminAuthResult: { user: { id: string } } | { error: string } = {
  user: { id: "admin-1" },
};
let csvOutput = "id,title\n1,Sample";
let csvTruncated = false;
let csvError: Error | null = null;
let incidentExport: Record<string, unknown> | null = {
  id: "550e8400-e29b-41d4-a716-446655440000",
  title: "Sample incident",
};
let incidentError: Error | null = null;
let exportCalls: string[] = [];

mock.module("@/lib/auth/server", {
  namedExports: {
    async assertAdminAction() {
      return adminAuthResult;
    },
  },
});

mock.module("@/lib/observability/server", {
  namedExports: {
    async exportBugIncidentsCsv() {
      if (csvError) throw csvError;
      return { csv: csvOutput, truncated: csvTruncated };
    },
    async buildBugIncidentExport(id: string) {
      exportCalls.push(id);
      if (incidentError) throw incidentError;
      return incidentExport;
    },
  },
});

const routeModule = import("./route.ts");
const VALID_UUID = "550e8400-e29b-41d4-a716-446655440000";

function makeNextRequest(url: string) {
  const parsed = new URL(url);
  return {
    nextUrl: parsed,
  } as never;
}

test.beforeEach(() => {
  adminAuthResult = { user: { id: "admin-1" } };
  csvOutput = "id,title\n1,Sample";
  csvTruncated = false;
  csvError = null;
  incidentExport = { id: VALID_UUID, title: "Sample incident" };
  incidentError = null;
  exportCalls = [];
});

test("rejects unauthenticated requests with 401 and private, no-store cache-control", async () => {
  adminAuthResult = { error: "Unauthorized" };
  const { GET } = await routeModule;

  const response = await GET(makeNextRequest("https://example.test/api/admin/logs/export?format=csv"));
  assert.equal(response.status, 401);
  assert.equal(response.headers.get("cache-control"), "private, no-store");
  assert.deepEqual(await response.json(), { error: "Unauthorized" });
});

test("exports CSV with private, no-store cache-control", async () => {
  const { GET } = await routeModule;

  const response = await GET(makeNextRequest("https://example.test/api/admin/logs/export?format=csv"));
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "private, no-store");
  assert.equal(response.headers.get("content-type"), "text/csv; charset=utf-8");
  assert.equal(response.headers.get("x-export-truncated"), null);
  assert.equal(await response.text(), csvOutput);
});

test("emits X-Export-Truncated: true header when CSV export hits the row cap", async () => {
  csvTruncated = true;
  const { GET } = await routeModule;

  const response = await GET(makeNextRequest("https://example.test/api/admin/logs/export?format=csv"));
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "private, no-store");
  assert.equal(response.headers.get("x-export-truncated"), "true");
  assert.equal(await response.text(), csvOutput);
});

test("returns HTTP 500 JSON instead of silent empty CSV when DB read fails", async () => {
  csvError = new Error("postgres connection reset internal");
  const { GET } = await routeModule;

  const response = await GET(makeNextRequest("https://example.test/api/admin/logs/export?format=csv"));
  assert.equal(response.status, 500);
  assert.equal(response.headers.get("cache-control"), "private, no-store");
  assert.match(response.headers.get("content-type") ?? "", /application\/json/i);
  const body = await response.json();
  assert.deepEqual(body, { error: "Failed to export incident logs." });
  assert.doesNotMatch(JSON.stringify(body), /postgres|connection reset/i);
});

test("returns HTTP 500 JSON when incident JSON export DB read fails", async () => {
  incidentError = new Error("pg internal error");
  const { GET } = await routeModule;

  const response = await GET(
    makeNextRequest(`https://example.test/api/admin/logs/export?format=json&incidentId=${VALID_UUID}`),
  );
  assert.equal(response.status, 500);
  assert.equal(response.headers.get("cache-control"), "private, no-store");
  assert.deepEqual(await response.json(), { error: "Failed to export incident." });
});

test("rejects missing or non-UUID incidentId/id with 400 and private, no-store without querying", async () => {
  const { GET } = await routeModule;

  const missing = await GET(makeNextRequest("https://example.test/api/admin/logs/export?format=json"));
  assert.equal(missing.status, 400);
  assert.equal(missing.headers.get("cache-control"), "private, no-store");

  for (const badId of [
    "not-a-uuid",
    "../../etc/passwd",
    "abc\"\\r\\nX-Injected: 1",
    "550e8400-e29b-41d4-a716-44665544000z",
  ]) {
    const response = await GET(
      makeNextRequest(
        `https://example.test/api/admin/logs/export?format=json&incidentId=${encodeURIComponent(badId)}`,
      ),
    );
    assert.equal(response.status, 400, `Expected ${badId} to fail with 400`);
    assert.equal(response.headers.get("cache-control"), "private, no-store");
  }

  const badShortParam = await GET(
    makeNextRequest("https://example.test/api/admin/logs/export?format=json&id=invalid-id"),
  );
  assert.equal(badShortParam.status, 400);
  assert.equal(badShortParam.headers.get("cache-control"), "private, no-store");
  assert.equal(exportCalls.length, 0);
});

test("returns 404 with private, no-store when a valid UUID incident is missing", async () => {
  incidentExport = null;
  const { GET } = await routeModule;

  const response = await GET(
    makeNextRequest(`https://example.test/api/admin/logs/export?format=json&incidentId=${VALID_UUID}`),
  );
  assert.equal(response.status, 404);
  assert.equal(response.headers.get("cache-control"), "private, no-store");
  assert.deepEqual(exportCalls, [VALID_UUID]);
});

test("returns 200 JSON export with private, no-store and safe attachment filename for valid UUID", async () => {
  const { GET } = await routeModule;

  const response = await GET(
    makeNextRequest(`https://example.test/api/admin/logs/export?format=json&incidentId=${VALID_UUID}`),
  );
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "private, no-store");
  assert.equal(
    response.headers.get("content-disposition"),
    `attachment; filename="smartmap-incident-${VALID_UUID}.json"`,
  );
  assert.deepEqual(await response.json(), incidentExport);
  assert.deepEqual(exportCalls, [VALID_UUID]);
});
