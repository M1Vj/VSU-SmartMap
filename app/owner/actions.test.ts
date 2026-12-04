import assert from "node:assert/strict";
import test, { mock } from "node:test";

const LISTING_UUID = "123e4567-e89b-12d3-a456-426614174000";
const VALID_ROOM_PATH = `${LISTING_UUID}/rooms/abcdef01-2345-4678-9abc-def012345678.webp`;
const APPROVED_PHOTO_1 = `${LISTING_UUID}/approved-old-1.webp`;
const APPROVED_PHOTO_2 = `${LISTING_UUID}/approved-old-2.webp`;
const LISTING_UPDATED_AT = "2026-12-04T07:00:00.123456+00:00";
const APPLICATION_ID = "777e4567-e89b-12d3-a456-426614174777";
const OWNER_USER_ID = "888e4567-e89b-12d3-a456-426614174888";

type DocRecord = {
  id: string;
  application_id: string;
  user_id: string;
  storage_path: string;
  uploaded_at: string | null;
  delete_after: string | null;
  deletion_started_at: string | null;
};

type OperationRecord = {
  operation_id: string;
  status: "committed" | "reconciled";
  staged_paths: string[];
  retired_paths: string[];
  reconciled_at?: string | null;
};

type MockState = {
  authorized: boolean;
  listingStatus: string;
  verificationStatus: string;
  listingUpdatedAt: string;
  existingPendingApplicationId: string | null;
  // Listing RPC controls
  listingRpcError: { code?: string; message: string } | null;
  listingRpcThrows: Error | null;
  onListingRpcCall: ((args: Record<string, unknown>) => void) | null;
  operationLookupError: { message: string } | null;
  operations: Map<string, OperationRecord>;
  // Application / verification doc controls
  uploadBehaviorByAttempt: Array<"ok" | "error" | "throw">;
  uploadAttempts: number;
  confirmRpcErrorByAttempt: Array<{ message: string } | null>;
  confirmAttempts: number;
  cancelRpcError: { message: string } | null;
  cancelRpcThrows: Error | null;
  storageRemoveError: { message: string } | null;
  storageRemoveThrows: Error | null;
  // State tracking
  docs: DocRecord[];
  events: string[];
  rpcCalls: Array<{ name: string; args: Record<string, unknown> }>;
  uploadedPaths: string[];
  removedPaths: string[];
  deletedDocIds: string[];
  notifications: number;
  revalidatedPaths: string[];
};

const state: MockState = {
  authorized: true,
  listingStatus: "published",
  verificationStatus: "verified",
  listingUpdatedAt: LISTING_UPDATED_AT,
  existingPendingApplicationId: null,
  listingRpcError: null,
  listingRpcThrows: null,
  onListingRpcCall: null,
  operationLookupError: null,
  operations: new Map(),
  uploadBehaviorByAttempt: [],
  uploadAttempts: 0,
  confirmRpcErrorByAttempt: [],
  confirmAttempts: 0,
  cancelRpcError: null,
  cancelRpcThrows: null,
  storageRemoveError: null,
  storageRemoveThrows: null,
  docs: [],
  events: [],
  rpcCalls: [],
  uploadedPaths: [],
  removedPaths: [],
  deletedDocIds: [],
  notifications: 0,
  revalidatedPaths: [],
};

function resetState(overrides?: Partial<MockState>) {
  state.authorized = true;
  state.listingStatus = "published";
  state.verificationStatus = "verified";
  state.listingUpdatedAt = LISTING_UPDATED_AT;
  state.existingPendingApplicationId = null;
  state.listingRpcError = null;
  state.listingRpcThrows = null;
  state.onListingRpcCall = null;
  state.operationLookupError = null;
  state.operations = new Map();
  state.uploadBehaviorByAttempt = [];
  state.uploadAttempts = 0;
  state.confirmRpcErrorByAttempt = [];
  state.confirmAttempts = 0;
  state.cancelRpcError = null;
  state.cancelRpcThrows = null;
  state.storageRemoveError = null;
  state.storageRemoveThrows = null;
  state.docs = [];
  state.events = [];
  state.rpcCalls = [];
  state.uploadedPaths = [];
  state.removedPaths = [];
  state.deletedDocIds = [];
  state.notifications = 0;
  state.revalidatedPaths = [];
  if (overrides) Object.assign(state, overrides);
}

function createMockServiceClient() {
  return {
    async rpc(name: string, args: Record<string, unknown>) {
      state.events.push(`rpc:${name}`);
      state.rpcCalls.push({ name, args });

      if (name === "update_owner_listing_atomic") {
        if (state.onListingRpcCall) state.onListingRpcCall(args);
        if (state.listingRpcThrows) throw state.listingRpcThrows;
        if (state.listingRpcError) return { data: null, error: state.listingRpcError };
        const opId = typeof args.p_operation_id === "string" ? args.p_operation_id : "";
        if (opId) {
          state.operations.set(opId, {
            operation_id: opId,
            status: "committed",
            staged_paths: (args.p_staged_paths as string[]) ?? [],
            retired_paths: (args.p_retired_paths as string[]) ?? [],
          });
        }
        return {
          data: [
            {
              listing_id: LISTING_UUID,
              status: args.p_requires_review ? "pending_review" : state.listingStatus,
              updated_at: "2026-12-04T07:05:00.000000+00:00",
            },
          ],
          error: null,
        };
      }

      if (name === "confirm_owner_verification_document_atomic") {
        const idx = state.confirmAttempts;
        state.confirmAttempts += 1;
        const err = state.confirmRpcErrorByAttempt[idx] ?? null;
        if (err) return { data: null, error: err };
        const doc = state.docs.find(
          (d) =>
            d.id === args.p_document_id &&
            d.application_id === args.p_application_id &&
            d.user_id === args.p_user_id,
        );
        if (!doc) return { data: null, error: { message: "verification_document_not_found" } };
        doc.uploaded_at = new Date().toISOString();
        return { data: null, error: null };
      }

      if (name === "cancel_pending_owner_application_atomic") {
        if (state.cancelRpcThrows) throw state.cancelRpcThrows;
        if (state.cancelRpcError) return { data: null, error: state.cancelRpcError };
        const matching = state.docs.filter(
          (d) => d.application_id === args.p_application_id && d.user_id === args.p_user_id,
        );
        const nowIso = new Date().toISOString();
        for (const doc of matching) {
          doc.uploaded_at = null;
          doc.delete_after = nowIso;
        }
        return {
          data: matching.map((d) => ({ id: d.id, storage_path: d.storage_path })),
          error: null,
        };
      }

      throw new Error(`Unexpected RPC: ${name}`);
    },
    storage: {
      from(_bucket: string) {
        return {
          async upload(path: string) {
            const idx = state.uploadAttempts;
            state.uploadAttempts += 1;
            const behavior = state.uploadBehaviorByAttempt[idx] ?? "ok";
            if (behavior === "throw") {
              state.events.push(`storage:upload-throw:${path}`);
              throw new Error("socket hang up after bytes uploaded");
            }
            if (behavior === "error") {
              state.events.push(`storage:upload-error:${path}`);
              return { error: { message: "storage upload failed" } };
            }
            state.events.push(`storage:upload:${path}`);
            state.uploadedPaths.push(path);
            return { error: null };
          },
          async remove(paths: string[]) {
            state.events.push(`storage:remove:${paths.join(",")}`);
            if (state.storageRemoveThrows) throw state.storageRemoveThrows;
            if (state.storageRemoveError) return { error: state.storageRemoveError };
            state.removedPaths.push(...paths);
            return { error: null };
          },
        };
      },
    },
    from(table: string) {
      let op: "select" | "insert" | "update" | "delete" = "select";
      let payload: Record<string, unknown> | null = null;
      const eqFilters: Record<string, unknown> = {};
      const inFilters: Record<string, unknown[]> = {};
      const isFilters: Record<string, unknown> = {};

      const execute = () => {
        if (table === "owner_profiles") {
          return { data: { id: "owner-profile-1" }, error: null };
        }
        if (table === "owner_applications") {
          if (op === "select") {
            if (eqFilters.status === "pending" && state.existingPendingApplicationId) {
              return { data: { id: state.existingPendingApplicationId }, error: null };
            }
            if (inFilters.status && state.existingPendingApplicationId) {
              return { data: { id: state.existingPendingApplicationId }, error: null };
            }
            return { data: null, error: null };
          }
          if (op === "insert") {
            return { data: { id: APPLICATION_ID }, error: null };
          }
        }
        if (table === "owner_verification_documents") {
          if (op === "insert" && payload) {
            state.events.push(`db:doc:insert:${String(payload.storage_path)}`);
            state.docs.push({
              id: String(payload.id),
              application_id: String(payload.application_id),
              user_id: String(payload.user_id),
              storage_path: String(payload.storage_path),
              uploaded_at: (payload.uploaded_at as string | null) ?? null,
              delete_after: (payload.delete_after as string | null) ?? null,
              deletion_started_at: null,
            });
            return { data: null, error: null };
          }
          if (op === "update" && payload) {
            state.events.push(`db:doc:update:${String(eqFilters.id)}`);
            const doc = state.docs.find((d) => d.id === eqFilters.id);
            if (doc && "delete_after" in payload) {
              doc.delete_after = (payload.delete_after as string | null) ?? null;
            }
            return { data: null, error: null };
          }
          if (op === "delete") {
            const ids = (inFilters.id ?? []) as string[];
            state.events.push(`db:doc:delete:${ids.join(",")}`);
            const remaining: DocRecord[] = [];
            for (const doc of state.docs) {
              const matchesId = ids.length === 0 || ids.includes(doc.id);
              const matchesApp = !eqFilters.application_id || doc.application_id === eqFilters.application_id;
              const matchesUser = !eqFilters.user_id || doc.user_id === eqFilters.user_id;
              const matchesUploaded =
                !("uploaded_at" in isFilters) || doc.uploaded_at === isFilters.uploaded_at;
              const matchesDeleting =
                !("deletion_started_at" in isFilters) ||
                doc.deletion_started_at === isFilters.deletion_started_at;
              if (matchesId && matchesApp && matchesUser && matchesUploaded && matchesDeleting) {
                state.deletedDocIds.push(doc.id);
              } else {
                remaining.push(doc);
              }
            }
            state.docs = remaining;
            return { data: null, error: null };
          }
        }
        if (table === "owner_listing_write_operations") {
          if (op === "select") {
            if (state.operationLookupError) {
              return { data: null, error: state.operationLookupError };
            }
            const opId = String(eqFilters.operation_id ?? "");
            return { data: state.operations.get(opId) ?? null, error: null };
          }
          if (op === "update" && payload) {
            const opId = String(eqFilters.operation_id ?? "");
            const existing = state.operations.get(opId);
            if (existing) {
              existing.status = payload.status as "committed" | "reconciled";
              existing.reconciled_at = (payload.reconciled_at as string | null) ?? null;
              state.events.push(`db:op:reconciled:${opId}`);
            }
            return { data: null, error: null };
          }
        }
        if (table === "boarding_house_listings") {
          return {
            data: {
              id: LISTING_UUID,
              slug: "green-gate-residence",
              name: "Green Gate Residence",
              description: "Clean student rooms.",
              address_line: "Pangasugan Road",
              latitude: 10.7445,
              longitude: 124.7921,
              status: state.listingStatus,
              verification_status: state.verificationStatus,
              price_min: 1500,
              price_max: 1500,
              safety_features: ["cctv"],
              air_conditioning: false,
              private_bathroom: false,
              owner_id: "owner-profile-1",
              updated_at: state.listingUpdatedAt,
            },
            error: null,
          };
        }
        if (table === "boarding_house_offerings") {
          return {
            data: [
              {
                id: "offering-old-1",
                label: "Standard Bedspace",
                image_path: VALID_ROOM_PATH,
                has_aircon: false,
                private_bathroom: false,
              },
            ],
            error: null,
          };
        }
        if (table === "boarding_house_photos") {
          return {
            data: [
              {
                id: "photo-approved-1",
                storage_bucket: "boarding-house-photos",
                storage_path: APPROVED_PHOTO_1,
              },
              {
                id: "photo-approved-2",
                storage_bucket: "boarding-house-photos",
                storage_path: APPROVED_PHOTO_2,
              },
            ],
            error: null,
          };
        }
        return { data: null, error: null };
      };

      const builder = {
        select() {
          return builder;
        },
        insert(value: Record<string, unknown>) {
          op = "insert";
          payload = value;
          return builder;
        },
        update(value: Record<string, unknown>) {
          op = "update";
          payload = value;
          return builder;
        },
        delete() {
          op = "delete";
          return builder;
        },
        eq(col: string, val: unknown) {
          eqFilters[col] = val;
          return builder;
        },
        in(col: string, vals: unknown[]) {
          inFilters[col] = vals;
          return builder;
        },
        is(col: string, val: unknown) {
          isFilters[col] = val;
          return builder;
        },
        order() {
          return builder;
        },
        limit() {
          return builder;
        },
        maybeSingle() {
          return Promise.resolve(execute());
        },
        then<TResult1 = unknown, TResult2 = never>(
          onFulfilled?: ((value: unknown) => TResult1 | PromiseLike<TResult1>) | null,
          onRejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
        ) {
          return Promise.resolve(execute()).then(onFulfilled, onRejected);
        },
      };
      return builder;
    },
  };
}

mock.module("next/cache", {
  namedExports: {
    revalidatePath(path: string) {
      state.revalidatedPaths.push(path);
    },
  },
});

mock.module("next/navigation", {
  namedExports: {
    redirect() {},
  },
});

mock.module("@/lib/auth/server", {
  namedExports: {
    async assertOwnerAction() {
      if (!state.authorized) return { error: "Unauthorized" };
      return { user: { id: OWNER_USER_ID } };
    },
    async getAuthorizedSession() {
      if (!state.authorized) return null;
      return { user: { id: OWNER_USER_ID } };
    },
  },
});

mock.module("@/lib/notifications/service", {
  namedExports: {
    async notifyAdmins() {
      state.notifications += 1;
    },
  },
});

mock.module("@/lib/supabase/server-client", {
  namedExports: {
    getSupabaseServiceRoleClient() {
      return createMockServiceClient();
    },
  },
});

mock.module("@/lib/supabase/queries/boarding-houses.server", {
  namedExports: {
    async revalidateBoardingHousesCache() {},
  },
});

mock.module("@/lib/uploads/policy", {
  namedExports: {
    UploadPolicyError: class UploadPolicyError extends Error {},
    async inspectSuggestionImage() {
      return { bytes: Buffer.from("RIFFxxxxWEBPVP8 ", "ascii") };
    },
  },
});

const ownerActions = import("./actions.ts");

function makeApplicationFormData(): FormData {
  const pdfBytes = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34]);
  const fd = new FormData();
  fd.set("displayName", "Green Gate Owner");
  fd.set("phone", "09171234567");
  fd.set("email", "owner@example.com");
  fd.set("authorityNotes", "Property owner with valid municipal business permit.");
  fd.set("identityDocument", new File([pdfBytes], "id.pdf", { type: "application/pdf" }));
  fd.set("authorityDocument", new File([pdfBytes], "permit.pdf", { type: "application/pdf" }));
  return fd;
}

function makeListingUpdateFormData(): FormData {
  const fd = new FormData();
  fd.set("name", "Green Gate Residence");
  fd.set("description", "Clean student rooms.");
  fd.set("addressLine", "Pangasugan Road");
  fd.set("latitude", "10.7445");
  fd.set("longitude", "124.7921");
  fd.set("contactPhone", "09171234567");
  fd.append("occupancyPolicies", "any_gender");
  fd.append("safetyFeatures", "cctv");
  fd.set(
    "offerings",
    JSON.stringify([
      {
        label: "Standard Bedspace",
        roomType: "bedspace",
        monthlyPrice: 1500,
        availableSlots: 4,
        hasAircon: false,
        privateBathroom: false,
        image: { t: "new" },
        imagePath: null,
      },
    ]),
  );
  fd.append(
    "offeringImages",
    new File([new Uint8Array([1, 2, 3, 4])], "room-new.png", { type: "image/png" }),
  );
  fd.set(
    "photoManifest",
    JSON.stringify([{ t: "e", id: "photo-approved-1" }, { t: "n" }]),
  );
  fd.append(
    "photos",
    new File([new Uint8Array([5, 6, 7, 8])], "gallery-new.png", { type: "image/png" }),
  );
  return fd;
}

// ============================================================================
// Blocker #1 & #3: Serialized application confirmation, rollback, and withdrawal
// ============================================================================

test("submitOwnerApplication pre-registers docs with uploaded_at: null and confirms via locked confirm_owner_verification_document_atomic RPC", async () => {
  resetState();
  const { submitOwnerApplication } = await ownerActions;

  const result = await submitOwnerApplication(makeApplicationFormData());
  assert.equal(result.error, undefined);
  assert.equal(state.docs.length, 2);
  for (const doc of state.docs) {
    assert.ok(typeof doc.uploaded_at === "string");
  }

  const confirmCalls = state.rpcCalls.filter(
    (c) => c.name === "confirm_owner_verification_document_atomic",
  );
  assert.equal(confirmCalls.length, 2);
  assert.equal(confirmCalls[0]?.args.p_application_id, APPLICATION_ID);
  assert.equal(confirmCalls[0]?.args.p_user_id, OWNER_USER_ID);
  assert.equal(confirmCalls[0]?.args.p_document_id, state.docs[0]?.id);
  assert.equal(confirmCalls[1]?.args.p_document_id, state.docs[1]?.id);

  // Ordering: doc insert -> storage upload -> locked confirm RPC for each document.
  const firstInsert = state.events.findIndex((e) => e.startsWith("db:doc:insert:"));
  const firstUpload = state.events.findIndex((e) => e.startsWith("storage:upload:"));
  const firstConfirm = state.events.indexOf("rpc:confirm_owner_verification_document_atomic");
  assert.ok(firstInsert >= 0 && firstUpload > firstInsert && firstConfirm > firstUpload);
});

test("submitOwnerApplication locks & cancels application BEFORE removing files on lost upload response and includes pre-registered path", async () => {
  resetState({ uploadBehaviorByAttempt: ["ok", "throw"] });
  const { submitOwnerApplication } = await ownerActions;

  const result = await submitOwnerApplication(makeApplicationFormData());
  assert.ok(result.error);

  const cancelIdx = state.events.indexOf("rpc:cancel_pending_owner_application_atomic");
  const removeIdx = state.events.findIndex((e) => e.startsWith("storage:remove:"));
  const deleteMetaIdx = state.events.findIndex((e) => e.startsWith("db:doc:delete:"));
  assert.ok(cancelIdx >= 0, "cancel RPC must run");
  assert.ok(removeIdx > cancelIdx, "storage.remove must run strictly AFTER locked cancel RPC");
  assert.ok(deleteMetaIdx > removeIdx, "DB metadata delete must run strictly AFTER storage.remove succeeds");

  // BOTH the uploaded identity doc AND the thrown/uncertain authority doc path must be removed!
  assert.equal(state.removedPaths.length, 2);
  assert.equal(state.docs.length, 0);
});

test("submitOwnerApplication aborts storage deletion if cancel_pending_owner_application_atomic fails (e.g. already approved)", async () => {
  resetState({
    confirmRpcErrorByAttempt: [null, { message: "confirmation timeout" }],
    cancelRpcError: { message: "application_not_pending" },
  });
  const { submitOwnerApplication } = await ownerActions;

  const result = await submitOwnerApplication(makeApplicationFormData());
  assert.ok(result.error);

  assert.equal(state.removedPaths.length, 0, "must NEVER delete storage files when lock/cancel fails");
  assert.equal(state.deletedDocIds.length, 0, "must NEVER delete document metadata when cancel fails");
});

test("submitOwnerApplication retains owner_verification_documents metadata with expedited delete_after when storage.remove fails", async () => {
  resetState({
    uploadBehaviorByAttempt: ["ok", "error"],
    storageRemoveError: { message: "storage service temporarily unavailable" },
  });
  const { submitOwnerApplication } = await ownerActions;

  const result = await submitOwnerApplication(makeApplicationFormData());
  assert.ok(result.error);

  assert.equal(state.deletedDocIds.length, 0, "must retain DB metadata when storage.remove fails");
  assert.equal(state.docs.length, 2, "both rows stay tracked for scheduled retention purger");
  for (const doc of state.docs) {
    assert.equal(doc.uploaded_at, null, "cancelled docs must not remain marked uploaded");
    assert.ok(doc.delete_after !== null, "expiry metadata must be retained");
  }
});

test("withdrawPendingOwnerApplication cancels under lock first, cleans storage, then removes metadata", async () => {
  resetState({
    existingPendingApplicationId: APPLICATION_ID,
    docs: [
      {
        id: "doc-1",
        application_id: APPLICATION_ID,
        user_id: OWNER_USER_ID,
        storage_path: `${OWNER_USER_ID}/${APPLICATION_ID}/identity-1-id.pdf`,
        uploaded_at: null,
        delete_after: "2027-01-01T00:00:00Z",
        deletion_started_at: null,
      },
    ],
  });
  const { withdrawPendingOwnerApplication } = await ownerActions;

  const fd = new FormData();
  fd.set("applicationId", APPLICATION_ID);
  const result = await withdrawPendingOwnerApplication(fd);
  assert.equal(result.error, undefined);
  assert.match(result.message ?? "", /cancelled/i);

  const cancelIdx = state.events.indexOf("rpc:cancel_pending_owner_application_atomic");
  const removeIdx = state.events.findIndex((e) => e.startsWith("storage:remove:"));
  const deleteMetaIdx = state.events.findIndex((e) => e.startsWith("db:doc:delete:"));
  assert.ok(cancelIdx >= 0 && removeIdx > cancelIdx && deleteMetaIdx > removeIdx);
  assert.deepEqual(state.removedPaths, [
    `${OWNER_USER_ID}/${APPLICATION_ID}/identity-1-id.pdf`,
  ]);
  assert.deepEqual(state.deletedDocIds, ["doc-1"]);
  assert.ok(state.revalidatedPaths.includes("/owner/apply"));
});

test("withdrawPendingOwnerApplication fails cleanly without touching storage if application is no longer pending", async () => {
  resetState({
    cancelRpcError: { message: "application_not_pending" },
    docs: [
      {
        id: "doc-1",
        application_id: APPLICATION_ID,
        user_id: OWNER_USER_ID,
        storage_path: `${OWNER_USER_ID}/${APPLICATION_ID}/identity-1-id.pdf`,
        uploaded_at: "2026-12-01T00:00:00Z",
        delete_after: "2027-01-01T00:00:00Z",
        deletion_started_at: null,
      },
    ],
  });
  const { withdrawPendingOwnerApplication } = await ownerActions;

  const fd = new FormData();
  fd.set("applicationId", APPLICATION_ID);
  const result = await withdrawPendingOwnerApplication(fd);
  assert.match(result.error ?? "", /no longer pending/i);
  assert.equal(state.removedPaths.length, 0);
  assert.equal(state.deletedDocIds.length, 0);
});

// ============================================================================
// Blocker #2: Durable operation outcome for listing saves
// ============================================================================

test("updateOwnerListing keeps ALL staged and retired media when RPC times out with no durable receipt (unresolved write)", async () => {
  resetState({
    listingRpcThrows: new Error("ETIMEDOUT waiting for upstream response"),
  });
  const { updateOwnerListing } = await ownerActions;

  const result = await updateOwnerListing(LISTING_UUID, makeListingUpdateFormData());
  assert.match(result.error ?? "", /could not confirm.*refresh/i);
  assert.equal(state.uploadedPaths.length, 2);
  assert.deepEqual(
    state.removedPaths,
    [],
    "unresolved uncertain write MUST NOT delete staged or retired media",
  );
});

test("updateOwnerListing keeps ALL media when RPC returns non-SQLSTATE gateway timeout and no receipt exists", async () => {
  resetState({
    listingRpcError: { message: "504 gateway timeout" },
  });
  const { updateOwnerListing } = await ownerActions;

  const result = await updateOwnerListing(LISTING_UUID, makeListingUpdateFormData());
  assert.match(result.error ?? "", /could not confirm.*refresh/i);
  assert.deepEqual(state.removedPaths, []);
});

test("updateOwnerListing reconciles committed write via durable operation receipt after dropped response", async () => {
  resetState({
    listingRpcThrows: new Error("ECONNRESET after commit"),
    onListingRpcCall: (args) => {
      // Simulate Postgres committing the transaction + durable operation receipt before socket dropped.
      const opId = String(args.p_operation_id);
      state.operations.set(opId, {
        operation_id: opId,
        status: "committed",
        staged_paths: (args.p_staged_paths as string[]) ?? [],
        retired_paths: (args.p_retired_paths as string[]) ?? [],
      });
    },
  });
  const { updateOwnerListing } = await ownerActions;

  const result = await updateOwnerListing(LISTING_UUID, makeListingUpdateFormData());
  assert.equal(result.error, undefined);
  assert.match(result.message ?? "", /saved/i);

  // Staged media MUST be preserved; ONLY retired media is deleted.
  assert.equal(state.uploadedPaths.length, 2);
  for (const staged of state.uploadedPaths) {
    assert.equal(state.removedPaths.includes(staged), false, `staged path ${staged} must not be removed`);
  }
  assert.deepEqual(
    [...state.removedPaths].sort(),
    [APPROVED_PHOTO_2, VALID_ROOM_PATH].sort(),
  );

  const opId = String(state.rpcCalls[0]?.args.p_operation_id);
  assert.equal(state.operations.get(opId)?.status, "reconciled");
});

test("updateOwnerListing cleans up ONLY staged media on definitive DB rollback rejection (SQLSTATE 40001 / listing_conflict)", async () => {
  resetState({
    listingRpcError: { code: "40001", message: "listing_conflict" },
  });
  const { updateOwnerListing } = await ownerActions;

  const result = await updateOwnerListing(LISTING_UUID, makeListingUpdateFormData());
  assert.match(result.error ?? "", /updated elsewhere/i);
  assert.equal(state.uploadedPaths.length, 2);
  assert.deepEqual([...state.removedPaths].sort(), [...state.uploadedPaths].sort());
  assert.equal(state.removedPaths.includes(APPROVED_PHOTO_2), false);
  assert.equal(state.removedPaths.includes(VALID_ROOM_PATH), false);
});

test("updateOwnerListing passes operation_id, staged_paths, retired_paths and reconciles receipt after clean commit", async () => {
  resetState();
  const { updateOwnerListing } = await ownerActions;

  const result = await updateOwnerListing(LISTING_UUID, makeListingUpdateFormData());
  assert.equal(result.error, undefined);
  assert.equal(state.rpcCalls.length, 1);

  const rpcArgs = state.rpcCalls[0]!.args;
  const opId = String(rpcArgs.p_operation_id);
  assert.match(opId, /^[0-9a-f-]{36}$/i);
  assert.deepEqual(rpcArgs.p_staged_paths, state.uploadedPaths);
  assert.deepEqual(
    [...(rpcArgs.p_retired_paths as string[])].sort(),
    [APPROVED_PHOTO_2, VALID_ROOM_PATH].sort(),
  );

  // Retired media deleted strictly after RPC commit and operation marked reconciled.
  const rpcIdx = state.events.indexOf("rpc:update_owner_listing_atomic");
  const removeIdx = state.events.findIndex((e) => e.startsWith("storage:remove:"));
  const reconcileIdx = state.events.indexOf(`db:op:reconciled:${opId}`);
  assert.ok(rpcIdx >= 0 && removeIdx > rpcIdx && reconcileIdx > removeIdx);
  assert.equal(state.operations.get(opId)?.status, "reconciled");
});

test("updateOwnerListing leaves receipt in committed status when retired storage cleanup fails", async () => {
  resetState({
    storageRemoveError: { message: "transient storage failure" },
  });
  const { updateOwnerListing } = await ownerActions;

  const result = await updateOwnerListing(LISTING_UUID, makeListingUpdateFormData());
  assert.equal(result.error, undefined);
  const opId = String(state.rpcCalls[0]?.args.p_operation_id);
  assert.equal(
    state.operations.get(opId)?.status,
    "committed",
    "receipt must remain committed when retired cleanup failed",
  );
});
