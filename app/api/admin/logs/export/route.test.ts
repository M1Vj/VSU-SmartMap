import assert from "node:assert/strict";
import test, { mock } from "node:test";

let adminAuthResult: { user: { id: string } } | { error: string } = {
  user: { id: "admin-1" },
};
let csvOutput = "id,title\n1,Sample";
let incidentExport: Record<string, unknown> | null = {
  id: "550e8400-e29b-41d4-a716-446655440000",
  title: "Sample incident",
};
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
      return csvOutput;
    },
    async buildBugIncidentExport(id: string) {
      exportCalls.push(id);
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
  incidentExport = { id: VALID_UUID, title: "Sample incident" };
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
  assert.equal(await response.text(), csvOutput);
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
