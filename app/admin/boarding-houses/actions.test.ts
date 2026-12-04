import assert from "node:assert/strict";
import test, { mock } from "node:test";

let authorized = true;
let revalidatedPaths: string[] = [];
let revalidatedBoardingCache = 0;
let listings = new Map<string, { id: string; slug: string }>();
let applications = new Map<string, { id: string; status: string }>();
let reports = new Map<string, { id: string; status: string }>();
let rpcCalls: Array<{ fn: string; args: Record<string, unknown> }> = [];
let rpcError: { code?: string; message: string } | null = null;
let lastReportUpdate: Record<string, unknown> | null = null;

function makeServiceClient() {
  return {
    async rpc(fn: string, args: Record<string, unknown>) {
      rpcCalls.push({ fn, args });
      return { data: null, error: rpcError };
    },
    from(table: string) {
      if (table === "boarding_house_listings") {
        return {
          select(_cols: string) {
            return {
              eq(_col: string, id: string) {
                return {
                  async maybeSingle() {
                    return { data: listings.get(id) ?? null, error: null };
                  },
                };
              },
            };
          },
        };
      }
      if (table === "owner_applications") {
        return {
          update(patch: Record<string, unknown>) {
            const filters: Record<string, unknown> = {};
            const builder = {
              eq(col: string, val: unknown) {
                filters[col] = val;
                return builder;
              },
              select(_cols: string) {
                return {
                  async maybeSingle() {
                    const existing = applications.get(String(filters.id));
                    if (!existing || existing.status !== filters.status) {
                      return { data: null, error: null };
                    }
                    applications.set(existing.id, {
                      ...existing,
                      status: String(patch.status),
                    });
                    return { data: { id: existing.id }, error: null };
                  },
                };
              },
            };
            return builder;
          },
        };
      }
      if (table === "boarding_house_reports") {
        return {
          update(patch: Record<string, unknown>) {
            return {
              eq(_col: string, id: string) {
                return {
                  select(_cols: string) {
                    return {
                      async maybeSingle() {
                        const existing = reports.get(id);
                        if (!existing) {
                          return { data: null, error: null };
                        }
                        lastReportUpdate = patch;
                        reports.set(id, { ...existing, status: String(patch.status) });
                        return { data: { id: existing.id }, error: null };
                      },
                    };
                  },
                };
              },
            };
          },
        };
      }
      throw new Error(`Unexpected table: ${table}`);
    },
  };
}

mock.module("next/cache", {
  namedExports: {
    revalidatePath(path: string) {
      revalidatedPaths.push(path);
    },
  },
});

mock.module("@/lib/auth/server", {
  namedExports: {
    async assertAdminAction() {
      if (!authorized) return { error: "Unauthorized" };
      return {
        user: { id: "admin-1", email: "admin@vsu.edu.ph" },
        roles: ["admin"],
        serviceClient: makeServiceClient(),
      };
    },
  },
});

mock.module("@/lib/notifications/service", {
  namedExports: {
    async notifyOwnerApplicationApproved() {},
  },
});

mock.module("@/lib/supabase/queries/boarding-houses.server", {
  namedExports: {
    async revalidateBoardingHousesCache() {
      revalidatedBoardingCache += 1;
    },
  },
});

const actions = import("./actions.ts");

function makeForm(entries: Record<string, string>) {
  const fd = new FormData();
  for (const [k, v] of Object.entries(entries)) {
    fd.set(k, v);
  }
  return fd;
}

test.beforeEach(() => {
  authorized = true;
  revalidatedPaths = [];
  revalidatedBoardingCache = 0;
  listings = new Map();
  applications = new Map();
  reports = new Map();
  rpcCalls = [];
  rpcError = null;
  lastReportUpdate = null;
});

const LISTING_REVISION = "2026-12-04T07:00:00.123456+00:00";

test("publishBoardingHouseListingResult revalidates cache, /owner, and /boarding-houses/[slug]", async () => {
  const { publishBoardingHouseListingResult } = await actions;
  listings.set("bh-1", { id: "bh-1", slug: "sunshine-dorm" });

  const result = await publishBoardingHouseListingResult(
    makeForm({ id: "bh-1", expectedUpdatedAt: LISTING_REVISION }),
  );
  assert.deepEqual(result, { message: "Listing published." });
  assert.equal(revalidatedBoardingCache, 1);
  assert.ok(revalidatedPaths.includes("/admin/boarding-houses"));
  assert.ok(revalidatedPaths.includes("/boarding-houses"));
  assert.ok(revalidatedPaths.includes("/boarding-houses/sunshine-dorm"));
  assert.ok(revalidatedPaths.includes("/owner"));
  assert.ok(revalidatedPaths.includes("/"));
});

test("moderate listing rejects missing or blank expectedUpdatedAt before touching DB or RPC", async () => {
  const { publishBoardingHouseListingResult, suspendBoardingHouseListingResult } = await actions;
  listings.set("bh-1", { id: "bh-1", slug: "sunshine-dorm" });

  const missing = await publishBoardingHouseListingResult(makeForm({ id: "bh-1" }));
  assert.match(missing.error ?? "", /missing listing revision token.*reload/i);
  assert.equal(rpcCalls.length, 0);
  assert.equal(revalidatedBoardingCache, 0);

  const blank = await suspendBoardingHouseListingResult(
    makeForm({ id: "bh-1", expectedUpdatedAt: "   " }),
  );
  assert.match(blank.error ?? "", /missing listing revision token.*reload/i);
  assert.equal(rpcCalls.length, 0);
});

test("moderate listing returns error when listing ID does not exist", async () => {
  const { suspendBoardingHouseListingResult } = await actions;
  const result = await suspendBoardingHouseListingResult(
    makeForm({ id: "missing-bh", expectedUpdatedAt: LISTING_REVISION }),
  );
  assert.deepEqual(result, { error: "Listing not found." });
  assert.equal(rpcCalls.length, 0);
  assert.equal(revalidatedBoardingCache, 0);
});

test("rejectOwnerApplicationResult fails when application is missing or not pending", async () => {
  const { rejectOwnerApplicationResult } = await actions;

  const missing = await rejectOwnerApplicationResult(makeForm({ id: "missing-app" }));
  assert.deepEqual(missing, { error: "Owner application not found or already processed." });

  applications.set("app-1", { id: "app-1", status: "approved" });
  const alreadyProcessed = await rejectOwnerApplicationResult(makeForm({ id: "app-1" }));
  assert.deepEqual(alreadyProcessed, { error: "Owner application not found or already processed." });

  applications.set("app-2", { id: "app-2", status: "pending" });
  const ok = await rejectOwnerApplicationResult(makeForm({ id: "app-2", reviewerNote: "Incomplete ID" }));
  assert.deepEqual(ok, { message: "Owner application rejected." });
  assert.ok(revalidatedPaths.includes("/owner"));
});

test("updateBoardingHouseReportResult rejects invalid status values and missing IDs", async () => {
  const { updateBoardingHouseReportResult } = await actions;
  reports.set("rep-1", { id: "rep-1", status: "open" });

  const invalid = await updateBoardingHouseReportResult(
    makeForm({ id: "rep-1", status: "archived" }),
  );
  assert.deepEqual(invalid, { error: "Invalid report status." });
  assert.equal(lastReportUpdate, null);

  const missingStatus = await updateBoardingHouseReportResult(makeForm({ id: "rep-1" }));
  assert.deepEqual(missingStatus, { error: "Invalid report status." });

  const missingReport = await updateBoardingHouseReportResult(
    makeForm({ id: "rep-missing", status: "resolved" }),
  );
  assert.deepEqual(missingReport, { error: "Report not found." });

  const ok = await updateBoardingHouseReportResult(
    makeForm({ id: "rep-1", status: "dismissed", reviewerNote: "Verified accurate" }),
  );
  assert.deepEqual(ok, { message: "Report updated." });
  const reportPatch = lastReportUpdate as Record<string, unknown> | null;
  assert.equal(reportPatch?.status, "dismissed");
  assert.ok(typeof reportPatch?.resolved_at === "string");
});

test("publishBoardingHouseListingResult forwards expectedUpdatedAt revision token and surfaces stale-review conflict", async () => {
  const { publishBoardingHouseListingResult } = await actions;
  const revision = "2026-12-04T07:00:00.123456+00:00";
  listings.set("bh-1", { id: "bh-1", slug: "sunshine-dorm" });

  const ok = await publishBoardingHouseListingResult(
    makeForm({ id: "bh-1", expectedUpdatedAt: revision }),
  );
  assert.deepEqual(ok, { message: "Listing published." });
  assert.equal(rpcCalls.length, 1);
  assert.equal(rpcCalls[0]?.fn, "moderate_boarding_house_listing");
  assert.equal(rpcCalls[0]?.args.p_expected_updated_at, revision);

  // Invalid revision timestamp is rejected before calling RPC.
  rpcCalls = [];
  const bad = await publishBoardingHouseListingResult(
    makeForm({ id: "bh-1", expectedUpdatedAt: "not-a-timestamp" }),
  );
  assert.match(bad.error ?? "", /invalid listing revision timestamp.*reload/i);
  assert.equal(rpcCalls.length, 0);

  // Conflict raised by moderate_boarding_house_listing aborts revalidation and provides reload guidance.
  revalidatedBoardingCache = 0;
  rpcError = {
    code: "40001",
    message: "Listing changed while review was open; reload and review again.",
  };
  const conflict = await publishBoardingHouseListingResult(
    makeForm({ id: "bh-1", expectedUpdatedAt: revision }),
  );
  assert.match(conflict.error ?? "", /changed while your review was open.*reload/i);
  assert.equal(revalidatedBoardingCache, 0);
});

test("boarding house admin actions fail closed when unauthorized", async () => {
  const {
    publishBoardingHouseListingResult,
    rejectOwnerApplicationResult,
    updateBoardingHouseReportResult,
  } = await actions;
  authorized = false;

  assert.deepEqual(await publishBoardingHouseListingResult(makeForm({ id: "bh-1" })), { error: "Unauthorized" });
  assert.deepEqual(await rejectOwnerApplicationResult(makeForm({ id: "app-1" })), { error: "Unauthorized" });
  assert.deepEqual(await updateBoardingHouseReportResult(makeForm({ id: "rep-1", status: "resolved" })), { error: "Unauthorized" });
});
