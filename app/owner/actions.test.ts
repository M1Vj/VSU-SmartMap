import assert from "node:assert/strict";
import test, { mock } from "node:test";

const LISTING_UUID = "123e4567-e89b-12d3-a456-426614174000";
const OTHER_LISTING_UUID = "999e4567-e89b-12d3-a456-426614174999";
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
  storage_bucket: string;
  storage_path: string;
  uploaded_at: string | null;
  upload_state: "uploading" | "confirmed" | "upload_failed" | "quarantined";
  upload_started_at: string | null;
  delete_after: string | null;
  deletion_started_at: string | null;
};

type OperationRecord = {
  operation_id: string;
  listing_id?: string;
  actor_id?: string;
  commit_outcome: "pending" | "committed" | "aborted" | "unknown";
  cleanup_status: "pending" | "claimed" | "reconciled";
  cleanup_claim_token?: string | null;
  cleanup_claimed_at?: string | null;
  staged_paths: string[];
  retired_paths: string[];
  reconciled_at?: string | null;
};

type MockState = {
  authorized: boolean;
  listingStatus: string;
  verificationStatus: string;
  listingUpdatedAt: string;
  listingThumbnailUrl: string | null;
  existingPhotos: Array<{ id: string; storage_bucket: string; storage_path: string }>;
  existingOfferings: Array<{
    id: string;
    label: string;
    image_path: string | null;
    has_aircon: boolean;
    private_bathroom: boolean;
  }>;
  existingPendingApplicationId: string | null;
  existingApplicationLookupError: { message: string } | null;
  // Listing RPC controls
  listingRpcError: { code?: string; message: string } | null;
  listingRpcThrows: Error | null;
  onListingRpcCall: ((args: Record<string, unknown>) => void) | null;
  operationLookupError: { message: string } | null;
  operationReserveError: { message: string } | null;
  operations: Map<string, OperationRecord>;
  // Application / verification doc controls
  uploadBehaviorByAttempt: Array<"ok" | "error" | "deterministic-413" | "throw">;
  uploadAttempts: number;
  confirmRpcErrorByAttempt: Array<{ message: string } | null>;
  confirmAttempts: number;
  cancelRpcError: { message: string } | null;
  cancelRpcThrows: Error | null;
  cancelRpcOverrideReturn: Array<Record<string, unknown>> | null;
  storageRemoveError: { message: string } | null;
  storageRemoveThrows: Error | null;
  // Create-listing controls
  photoInsertError: { message: string } | null;
  thumbnailUpdateError: { message: string } | null;
  listingDeleteError: { message: string } | null;
  listingDeleteReturnsNull: boolean;
  listingDeleteThrows: Error | null;
  // State tracking
  docs: DocRecord[];
  events: string[];
  rpcCalls: Array<{ name: string; args: Record<string, unknown> }>;
  uploadedPaths: string[];
  removedPaths: string[];
  deletedDocIds: string[];
  deletedListingIds: string[];
  deletedListingFilters: Array<Record<string, unknown>>;
  redirectCalls: string[];
  notifications: number;
  revalidatedPaths: string[];
};

const state: MockState = {
  authorized: true,
  listingStatus: "published",
  verificationStatus: "verified",
  listingUpdatedAt: LISTING_UPDATED_AT,
  listingThumbnailUrl: APPROVED_PHOTO_1,
  existingPhotos: [
    { id: "photo-approved-1", storage_bucket: "boarding-house-photos", storage_path: APPROVED_PHOTO_1 },
    { id: "photo-approved-2", storage_bucket: "boarding-house-photos", storage_path: APPROVED_PHOTO_2 },
  ],
  existingOfferings: [
    {
      id: "offering-old-1",
      label: "Standard Bedspace",
      image_path: VALID_ROOM_PATH,
      has_aircon: false,
      private_bathroom: false,
    },
  ],
  existingPendingApplicationId: null,
  existingApplicationLookupError: null,
  listingRpcError: null,
  listingRpcThrows: null,
  onListingRpcCall: null,
  operationLookupError: null,
  operationReserveError: null,
  operations: new Map(),
  uploadBehaviorByAttempt: [],
  uploadAttempts: 0,
  confirmRpcErrorByAttempt: [],
  confirmAttempts: 0,
  cancelRpcError: null,
  cancelRpcThrows: null,
  cancelRpcOverrideReturn: null,
  storageRemoveError: null,
  storageRemoveThrows: null,
  photoInsertError: null,
  thumbnailUpdateError: null,
  listingDeleteError: null,
  listingDeleteReturnsNull: false,
  listingDeleteThrows: null,
  docs: [],
  events: [],
  rpcCalls: [],
  uploadedPaths: [],
  removedPaths: [],
  deletedDocIds: [],
  deletedListingIds: [],
  deletedListingFilters: [],
  redirectCalls: [],
  notifications: 0,
  revalidatedPaths: [],
};

function resetState(overrides?: Partial<MockState>) {
  state.authorized = true;
  state.listingStatus = "published";
  state.verificationStatus = "verified";
  state.listingUpdatedAt = LISTING_UPDATED_AT;
  state.listingThumbnailUrl = APPROVED_PHOTO_1;
  state.existingPhotos = [
    { id: "photo-approved-1", storage_bucket: "boarding-house-photos", storage_path: APPROVED_PHOTO_1 },
    { id: "photo-approved-2", storage_bucket: "boarding-house-photos", storage_path: APPROVED_PHOTO_2 },
  ];
  state.existingOfferings = [
    {
      id: "offering-old-1",
      label: "Standard Bedspace",
      image_path: VALID_ROOM_PATH,
      has_aircon: false,
      private_bathroom: false,
    },
  ];
  state.existingPendingApplicationId = null;
  state.existingApplicationLookupError = null;
  state.listingRpcError = null;
  state.listingRpcThrows = null;
  state.onListingRpcCall = null;
  state.operationLookupError = null;
  state.operationReserveError = null;
  state.operations = new Map();
  state.uploadBehaviorByAttempt = [];
  state.uploadAttempts = 0;
  state.confirmRpcErrorByAttempt = [];
  state.confirmAttempts = 0;
  state.cancelRpcError = null;
  state.cancelRpcThrows = null;
  state.cancelRpcOverrideReturn = null;
  state.storageRemoveError = null;
  state.storageRemoveThrows = null;
  state.photoInsertError = null;
  state.thumbnailUpdateError = null;
  state.listingDeleteError = null;
  state.listingDeleteReturnsNull = false;
  state.listingDeleteThrows = null;
  state.docs = [];
  state.events = [];
  state.rpcCalls = [];
  state.uploadedPaths = [];
  state.removedPaths = [];
  state.deletedDocIds = [];
  state.deletedListingIds = [];
  state.deletedListingFilters = [];
  state.redirectCalls = [];
  state.notifications = 0;
  state.revalidatedPaths = [];
  if (overrides) Object.assign(state, overrides);
}

function applyCommittedListingUpdateToMockDb(args: Record<string, unknown>) {
  const photos = args.p_photos as
    | { delete_ids?: string[]; inserts?: Array<{ storage_path: string }> }
    | undefined;
  const deleteIds = new Set(photos?.delete_ids ?? []);
  state.existingPhotos = state.existingPhotos.filter((p) => !deleteIds.has(p.id));
  for (const ins of photos?.inserts ?? []) {
    state.existingPhotos.push({
      id: `inserted-${ins.storage_path}`,
      storage_bucket: "boarding-house-photos",
      storage_path: ins.storage_path,
    });
  }
  const offerings = (args.p_offerings as Array<{ label: string; image_path?: string | null }>) ?? [];
  state.existingOfferings = offerings.map((o, idx) => ({
    id: `offering-next-${idx}`,
    label: o.label,
    image_path: o.image_path ?? null,
    has_aircon: false,
    private_bathroom: false,
  }));
  const patch = args.p_listing_patch as { thumbnail_url?: string | null } | undefined;
  if (patch && "thumbnail_url" in patch) {
    state.listingThumbnailUrl = patch.thumbnail_url ?? null;
  }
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
        if (!opId) {
          return { data: null, error: { code: "22023", message: "missing_listing_operation_id" } };
        }
        const existingOp = state.operations.get(opId);
        if (
          !existingOp
          || existingOp.commit_outcome !== "pending"
          || existingOp.cleanup_status !== "pending"
        ) {
          return { data: null, error: { code: "40001", message: "listing_operation_not_staged" } };
        }
        applyCommittedListingUpdateToMockDb(args);
        existingOp.commit_outcome = "committed";
        existingOp.staged_paths = (args.p_staged_paths as string[]) ?? [];
        existingOp.retired_paths = (args.p_retired_paths as string[]) ?? [];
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

      if (name === "claim_single_owner_listing_operation_cleanup") {
        const opId = String(args.p_operation_id ?? "");
        const claimToken = String(args.p_claim_token ?? "");
        const abortIfPending = args.p_abort_if_pending === true;
        const opRow = state.operations.get(opId);
        if (!opRow || opRow.cleanup_status !== "pending") {
          return { data: [], error: null };
        }
        if (abortIfPending) {
          if (opRow.commit_outcome !== "pending" && opRow.commit_outcome !== "aborted") {
            return { data: [], error: null };
          }
          opRow.commit_outcome = "aborted";
        } else if (opRow.commit_outcome !== "committed") {
          return { data: [], error: null };
        }
        opRow.cleanup_status = "claimed";
        opRow.cleanup_claim_token = claimToken;
        opRow.cleanup_claimed_at = String(args.p_now ?? new Date().toISOString());
        state.events.push(`db:op:claimed:${opId}`);
        return {
          data: [
            {
              operation_id: opRow.operation_id,
              listing_id: opRow.listing_id ?? LISTING_UUID,
              commit_outcome: opRow.commit_outcome,
              staged_paths: opRow.staged_paths,
              retired_paths: opRow.retired_paths,
            },
          ],
          error: null,
        };
      }

      if (name === "complete_owner_listing_write_operation_cleanup") {
        const opId = String(args.p_operation_id ?? "");
        const claimToken = String(args.p_claim_token ?? "");
        const opRow = state.operations.get(opId);
        if (
          !opRow
          || opRow.cleanup_status !== "claimed"
          || opRow.cleanup_claim_token !== claimToken
        ) {
          return { data: false, error: null };
        }
        opRow.cleanup_status = "reconciled";
        opRow.cleanup_claim_token = null;
        opRow.cleanup_claimed_at = null;
        opRow.reconciled_at = String(args.p_now ?? new Date().toISOString());
        state.events.push(`db:op:reconciled:${opId}`);
        return { data: true, error: null };
      }

      if (name === "release_owner_listing_write_operation_cleanup") {
        const opId = String(args.p_operation_id ?? "");
        const claimToken = String(args.p_claim_token ?? "");
        const opRow = state.operations.get(opId);
        if (
          !opRow
          || opRow.cleanup_status !== "claimed"
          || opRow.cleanup_claim_token !== claimToken
        ) {
          return { data: false, error: null };
        }
        opRow.cleanup_status = "pending";
        opRow.cleanup_claim_token = null;
        opRow.cleanup_claimed_at = null;
        state.events.push(`db:op:released:${opId}`);
        return { data: true, error: null };
      }

      if (name === "begin_owner_verification_document_upload_atomic") {
        state.events.push(`db:doc:begin:${String(args.p_storage_path)}`);
        state.docs.push({
          id: String(args.p_document_id),
          application_id: String(args.p_application_id),
          user_id: String(args.p_user_id),
          storage_bucket: "boarding-house-verification",
          storage_path: String(args.p_storage_path),
          uploaded_at: null,
          upload_state: "uploading",
          upload_started_at: new Date().toISOString(),
          delete_after: String(args.p_delete_after),
          deletion_started_at: null,
        });
        return { data: null, error: null };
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
            d.user_id === args.p_user_id &&
            d.upload_state === "uploading",
        );
        if (!doc) return { data: null, error: { message: "verification_document_not_found" } };
        doc.uploaded_at = new Date().toISOString();
        doc.upload_state = "confirmed";
        return { data: null, error: null };
      }

      if (name === "cancel_pending_owner_application_atomic") {
        if (state.cancelRpcThrows) throw state.cancelRpcThrows;
        if (state.cancelRpcError) return { data: null, error: state.cancelRpcError };
        if (state.cancelRpcOverrideReturn) {
          return { data: state.cancelRpcOverrideReturn, error: null };
        }
        const matching = state.docs.filter(
          (d) => d.application_id === args.p_application_id && d.user_id === args.p_user_id,
        );
        const nowIso = new Date().toISOString();
        for (const doc of matching) {
          doc.uploaded_at = null;
          doc.delete_after = nowIso;
        }
        return {
          data: matching
            .filter((d) => d.upload_state !== "quarantined")
            .map((d) => ({
              id: d.id,
              storage_bucket: d.storage_bucket,
              storage_path: d.storage_path,
              upload_state: d.upload_state,
              can_delete_immediately:
                d.upload_state === "confirmed" || d.upload_state === "upload_failed",
            })),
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
            if (behavior === "deterministic-413") {
              state.events.push(`storage:upload-413:${path}`);
              return { error: { message: "Payload too large", statusCode: 413 } };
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
            if (state.existingApplicationLookupError) {
              return { data: null, error: state.existingApplicationLookupError };
            }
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
          if (op === "update" && payload) {
            state.events.push(`db:doc:update:${String(eqFilters.id ?? (inFilters.id ?? []).join(","))}`);
            const targetIds = inFilters.id ? (inFilters.id as string[]) : eqFilters.id ? [String(eqFilters.id)] : [];
            for (const doc of state.docs) {
              if (targetIds.length > 0 && !targetIds.includes(doc.id)) continue;
              if ("delete_after" in payload) {
                doc.delete_after = (payload.delete_after as string | null) ?? null;
              }
              if ("upload_state" in payload) {
                doc.upload_state = payload.upload_state as DocRecord["upload_state"];
              }
              if ("uploaded_at" in payload) {
                doc.uploaded_at = (payload.uploaded_at as string | null) ?? null;
              }
            }
            return { data: null, error: null };
          }
          if (op === "delete") {
            const ids = (inFilters.id ?? []) as string[];
            const allowedStates = (inFilters.upload_state ?? []) as string[];
            state.events.push(`db:doc:delete:${ids.join(",")}`);
            const remaining: DocRecord[] = [];
            for (const doc of state.docs) {
              const matchesId = ids.length === 0 || ids.includes(doc.id);
              const matchesApp = !eqFilters.application_id || doc.application_id === eqFilters.application_id;
              const matchesUser = !eqFilters.user_id || doc.user_id === eqFilters.user_id;
              const matchesState =
                allowedStates.length === 0 || allowedStates.includes(doc.upload_state);
              const matchesUploaded =
                !("uploaded_at" in isFilters) || doc.uploaded_at === isFilters.uploaded_at;
              const matchesDeleting =
                !("deletion_started_at" in isFilters) ||
                doc.deletion_started_at === isFilters.deletion_started_at;
              if (matchesId && matchesApp && matchesUser && matchesState && matchesUploaded && matchesDeleting) {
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
          if (op === "insert" && payload) {
            if (state.operationReserveError) {
              return { data: null, error: state.operationReserveError };
            }
            const opId = String(payload.operation_id ?? "");
            state.operations.set(opId, {
              operation_id: opId,
              listing_id: String(payload.listing_id ?? ""),
              actor_id: String(payload.actor_id ?? ""),
              commit_outcome:
                (payload.commit_outcome as OperationRecord["commit_outcome"]) ?? "pending",
              cleanup_status:
                (payload.cleanup_status as OperationRecord["cleanup_status"]) ?? "pending",
              cleanup_claim_token: null,
              cleanup_claimed_at: null,
              staged_paths: (payload.staged_paths as string[]) ?? [],
              retired_paths: (payload.retired_paths as string[]) ?? [],
              reconciled_at: null,
            });
            state.events.push(`db:op:reserve:${opId}`);
            return { data: null, error: null };
          }
          if (op === "select") {
            if (state.operationLookupError) {
              return { data: null, error: state.operationLookupError };
            }
            const opId = String(eqFilters.operation_id ?? "");
            return { data: state.operations.get(opId) ?? null, error: null };
          }
          return { data: null, error: null };
        }
        if (table === "boarding_house_listings") {
          if (op === "insert") {
            return { data: { id: LISTING_UUID }, error: null };
          }
          if (op === "delete") {
            const targetId = String(eqFilters.id ?? "");
            state.deletedListingFilters.push({ ...eqFilters });
            if (state.listingDeleteThrows) {
              state.events.push(`db:listings:delete-throw:${targetId}`);
              throw state.listingDeleteThrows;
            }
            if (state.listingDeleteError) {
              state.events.push(`db:listings:delete-error:${targetId}`);
              return { data: null, error: state.listingDeleteError };
            }
            if (state.listingDeleteReturnsNull) {
              state.events.push(`db:listings:delete-miss:${targetId}`);
              return { data: null, error: null };
            }
            state.deletedListingIds.push(targetId);
            state.events.push(`db:listings:delete:${targetId}`);
            return { data: { id: targetId }, error: null };
          }
          if (op === "update") {
            if (state.thumbnailUpdateError && payload && "thumbnail_url" in payload) {
              return { data: null, error: state.thumbnailUpdateError };
            }
            return { data: { id: LISTING_UUID }, error: null };
          }
          if (inFilters.thumbnail_url) {
            const candidates = inFilters.thumbnail_url as string[];
            return {
              data:
                state.listingThumbnailUrl && candidates.includes(state.listingThumbnailUrl)
                  ? [{ thumbnail_url: state.listingThumbnailUrl }]
                  : [],
              error: null,
            };
          }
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
          if (op === "insert") {
            return { data: null, error: null };
          }
          if (inFilters.image_path) {
            const candidates = inFilters.image_path as string[];
            return {
              data: state.existingOfferings
                .filter((o) => o.image_path && candidates.includes(o.image_path))
                .map((o) => ({ image_path: o.image_path })),
              error: null,
            };
          }
          return {
            data: state.existingOfferings,
            error: null,
          };
        }
        if (table === "boarding_house_photos") {
          if (op === "insert") {
            if (state.photoInsertError) {
              return { data: null, error: state.photoInsertError };
            }
            return { data: null, error: null };
          }
          if (inFilters.storage_path) {
            const candidates = inFilters.storage_path as string[];
            return {
              data: state.existingPhotos
                .filter((p) => candidates.includes(p.storage_path))
                .map((p) => ({ storage_path: p.storage_path })),
              error: null,
            };
          }
          return {
            data: state.existingPhotos,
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
    redirect(url: string) {
      state.redirectCalls.push(url);
    },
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

test("submitOwnerApplication registers durable upload fence via begin_owner_verification_document_upload_atomic and confirms via locked RPC", async () => {
  resetState();
  const { submitOwnerApplication } = await ownerActions;

  const result = await submitOwnerApplication(makeApplicationFormData());
  assert.equal(result.error, undefined);
  assert.equal(state.docs.length, 2);
  for (const doc of state.docs) {
    assert.ok(typeof doc.uploaded_at === "string");
    assert.equal(doc.upload_state, "confirmed");
  }

  const beginCalls = state.rpcCalls.filter(
    (c) => c.name === "begin_owner_verification_document_upload_atomic",
  );
  assert.equal(beginCalls.length, 2);
  const confirmCalls = state.rpcCalls.filter(
    (c) => c.name === "confirm_owner_verification_document_atomic",
  );
  assert.equal(confirmCalls.length, 2);
  assert.equal(confirmCalls[0]?.args.p_application_id, APPLICATION_ID);
  assert.equal(confirmCalls[0]?.args.p_user_id, OWNER_USER_ID);
  assert.equal(confirmCalls[0]?.args.p_document_id, state.docs[0]?.id);
  assert.equal(confirmCalls[1]?.args.p_document_id, state.docs[1]?.id);

  // Ordering: fenced begin RPC -> storage upload -> locked confirm RPC for each document.
  const firstBegin = state.events.findIndex((e) => e.startsWith("db:doc:begin:"));
  const firstUpload = state.events.findIndex((e) => e.startsWith("storage:upload:"));
  const firstConfirm = state.events.indexOf("rpc:confirm_owner_verification_document_atomic");
  assert.ok(firstBegin >= 0 && firstUpload > firstBegin && firstConfirm > firstUpload);
});

test("submitOwnerApplication retains unresolved thrown upload metadata (upload_state='uploading') while cleaning up terminal confirmed doc on cancellation", async () => {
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

  // Confirmed identity doc is cleaned up immediately; thrown/unresolved authority doc stays retained in 'uploading' state for grace-delayed retention purge!
  assert.equal(state.removedPaths.length, 1);
  assert.match(state.removedPaths[0] ?? "", /\/identity-/);
  assert.equal(state.docs.length, 1);
  assert.equal(state.docs[0]?.upload_state, "uploading");
  assert.equal(state.docs[0]?.uploaded_at, null);
  assert.ok(state.docs[0]?.delete_after !== null);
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

test("withdrawPendingOwnerApplication cancels under lock first, cleans terminal bound storage, and quarantines unmatched historical paths without deleting objects", async () => {
  resetState({
    existingPendingApplicationId: APPLICATION_ID,
    docs: [
      {
        id: "doc-1",
        application_id: APPLICATION_ID,
        user_id: OWNER_USER_ID,
        storage_bucket: "boarding-house-verification",
        storage_path: `${OWNER_USER_ID}/${APPLICATION_ID}/identity-1-id.pdf`,
        uploaded_at: "2026-12-01T00:00:00Z",
        upload_state: "confirmed",
        upload_started_at: "2026-12-01T00:00:00Z",
        delete_after: "2027-01-01T00:00:00Z",
        deletion_started_at: null,
      },
      {
        id: "doc-historical-foreign",
        application_id: APPLICATION_ID,
        user_id: OWNER_USER_ID,
        storage_bucket: "boarding-house-verification",
        storage_path: "foreign-user/other-app/identity-1-evil.pdf",
        uploaded_at: null,
        upload_state: "confirmed",
        upload_started_at: "2026-12-01T00:00:00Z",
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
  const quarantined = state.docs.find((d) => d.id === "doc-historical-foreign");
  assert.equal(quarantined?.upload_state, "quarantined");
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
        storage_bucket: "boarding-house-verification",
        storage_path: `${OWNER_USER_ID}/${APPLICATION_ID}/identity-1-id.pdf`,
        uploaded_at: "2026-12-01T00:00:00Z",
        upload_state: "confirmed",
        upload_started_at: "2026-12-01T00:00:00Z",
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
      applyCommittedListingUpdateToMockDb(args);
      const opId = String(args.p_operation_id);
      state.operations.set(opId, {
        operation_id: opId,
        listing_id: LISTING_UUID,
        commit_outcome: "committed",
        cleanup_status: "pending",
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
  assert.equal(state.operations.get(opId)?.commit_outcome, "committed");
  assert.equal(state.operations.get(opId)?.cleanup_status, "reconciled");
});

test("updateOwnerListing NEVER treats a reconciled aborted operation as proof of commit", async () => {
  resetState({
    listingRpcError: { code: "40001", message: "listing_operation_not_staged" },
    onListingRpcCall: (args) => {
      // Simulate background recovery worker having ALREADY fenced & reconciled this abandoned op as aborted!
      const opId = String(args.p_operation_id);
      state.operations.set(opId, {
        operation_id: opId,
        listing_id: LISTING_UUID,
        commit_outcome: "aborted",
        cleanup_status: "reconciled",
        staged_paths: (args.p_staged_paths as string[]) ?? [],
        retired_paths: (args.p_retired_paths as string[]) ?? [],
        reconciled_at: "2026-12-04T07:05:00.000Z",
      });
    },
  });
  const { updateOwnerListing } = await ownerActions;

  const result = await updateOwnerListing(LISTING_UUID, makeListingUpdateFormData());
  assert.ok(result.error, "reconciled aborted op MUST return an error, never success");
  assert.match(result.error ?? "", /expired|superseded/i);
  assert.equal(result.message, undefined);
  assert.deepEqual(state.removedPaths, [], "must not re-run cleanup on already reconciled op");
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
  const opId = String(state.rpcCalls[0]?.args.p_operation_id);
  const claimIdx = state.events.indexOf(`db:op:claimed:${opId}`);
  const removeIdx = state.events.findIndex((e) => e.startsWith("storage:remove:"));
  const reconcileIdx = state.events.indexOf(`db:op:reconciled:${opId}`);
  assert.ok(claimIdx >= 0 && removeIdx > claimIdx && reconcileIdx > removeIdx);
  assert.equal(state.operations.get(opId)?.commit_outcome, "aborted");
  assert.equal(state.operations.get(opId)?.cleanup_status, "reconciled");
});

test("updateOwnerListing passes operation_id, staged_paths, retired_paths and reconciles receipt after clean commit", async () => {
  resetState();
  const { updateOwnerListing } = await ownerActions;

  const result = await updateOwnerListing(LISTING_UUID, makeListingUpdateFormData());
  assert.equal(result.error, undefined);
  const updateRpc = state.rpcCalls.find((c) => c.name === "update_owner_listing_atomic");
  assert.ok(updateRpc);

  const rpcArgs = updateRpc.args;
  const opId = String(rpcArgs.p_operation_id);
  assert.match(opId, /^[0-9a-f-]{36}$/i);
  assert.deepEqual(rpcArgs.p_staged_paths, state.uploadedPaths);
  assert.deepEqual(
    [...(rpcArgs.p_retired_paths as string[])].sort(),
    [APPROVED_PHOTO_2, VALID_ROOM_PATH].sort(),
  );

  // Retired media deleted strictly after RPC commit + cleanup claim, then completed.
  const rpcIdx = state.events.indexOf("rpc:update_owner_listing_atomic");
  const claimIdx = state.events.indexOf(`db:op:claimed:${opId}`);
  const removeIdx = state.events.findIndex((e) => e.startsWith("storage:remove:"));
  const reconcileIdx = state.events.indexOf(`db:op:reconciled:${opId}`);
  assert.ok(rpcIdx >= 0 && claimIdx > rpcIdx && removeIdx > claimIdx && reconcileIdx > removeIdx);
  assert.equal(state.operations.get(opId)?.commit_outcome, "committed");
  assert.equal(state.operations.get(opId)?.cleanup_status, "reconciled");
});

test("updateOwnerListing releases cleanup claim (leaving commit_outcome='committed', cleanup_status='pending') when retired storage cleanup fails", async () => {
  resetState({
    storageRemoveError: { message: "transient storage failure" },
  });
  const { updateOwnerListing } = await ownerActions;

  const result = await updateOwnerListing(LISTING_UUID, makeListingUpdateFormData());
  assert.equal(result.error, undefined);
  const opId = String(state.rpcCalls[0]?.args.p_operation_id);
  assert.equal(
    state.operations.get(opId)?.commit_outcome,
    "committed",
    "receipt must remain committed when retired cleanup failed",
  );
  assert.equal(
    state.operations.get(opId)?.cleanup_status,
    "pending",
    "cleanup claim must be released back to pending so worker can retry",
  );
  assert.ok(state.events.includes(`db:op:released:${opId}`));
});

test("updateOwnerListing quarantines out-of-namespace historical listing photo paths without deleting them", async () => {
  const foreignPhotoPath = `${OTHER_LISTING_UUID}/foreign-secret.webp`;
  resetState({
    existingPhotos: [
      { id: "photo-approved-1", storage_bucket: "boarding-house-photos", storage_path: APPROVED_PHOTO_1 },
      { id: "photo-approved-2", storage_bucket: "boarding-house-photos", storage_path: foreignPhotoPath },
    ],
  });
  const { updateOwnerListing } = await ownerActions;

  const result = await updateOwnerListing(LISTING_UUID, makeListingUpdateFormData());
  assert.equal(result.error, undefined);
  assert.equal(
    state.removedPaths.includes(foreignPhotoPath),
    false,
    "cross-listing historical photo path must NEVER be deleted",
  );
  assert.deepEqual(state.removedPaths, [VALID_ROOM_PATH]);
});

test("submitOwnerApplication returns retryable error on application-list read error instead of treating as no active application", async () => {
  resetState({
    existingApplicationLookupError: { message: "transient connection reset" },
  });
  const { submitOwnerApplication } = await ownerActions;

  const result = await submitOwnerApplication(makeApplicationFormData());
  assert.match(result.error ?? "", /could not verify your application status.*try again/i);
  assert.equal(state.docs.length, 0);
  assert.equal(state.uploadedPaths.length, 0);
});

test("submitOwnerApplication keeps unknown provider error shapes non-terminal ('uploading') and only marks explicit deterministic 4xx as 'upload_failed'", async () => {
  const { submitOwnerApplication } = await ownerActions;

  // Unknown provider error (no HTTP statusCode) -> stays 'uploading', NOT deleted immediately on cancel!
  resetState({ uploadBehaviorByAttempt: ["ok", "error"] });
  const unknownRes = await submitOwnerApplication(makeApplicationFormData());
  assert.ok(unknownRes.error);
  assert.equal(state.docs.length, 1);
  assert.equal(state.docs[0]?.upload_state, "uploading");

  // Deterministic client rejection (413) -> marked terminal 'upload_failed' and cleaned up on cancel!
  resetState({ uploadBehaviorByAttempt: ["ok", "deterministic-413"] });
  const detRes = await submitOwnerApplication(makeApplicationFormData());
  assert.ok(detRes.error);
  assert.equal(state.docs.length, 0);
  assert.equal(state.deletedDocIds.length, 2);
});

test("updateOwnerListing reserves staged operation BEFORE any Storage upload and aborts with zero uploads if reservation fails", async () => {
  const { updateOwnerListing } = await ownerActions;

  // Reservation fails -> ZERO Storage uploads occur!
  resetState({ operationReserveError: { message: "db unavailable" } });
  const failRes = await updateOwnerListing(LISTING_UUID, makeListingUpdateFormData());
  assert.ok(failRes.error);
  assert.equal(state.uploadedPaths.length, 0, "must abort before uploading any bytes when reservation fails");
  assert.equal(state.rpcCalls.length, 0);

  // Normal path -> reservation strictly precedes first Storage upload and RPC transitions staged -> committed -> reconciled.
  resetState();
  const okRes = await updateOwnerListing(LISTING_UUID, makeListingUpdateFormData());
  assert.equal(okRes.error, undefined);
  const reserveIdx = state.events.findIndex((e) => e.startsWith("db:op:reserve:"));
  const firstUploadIdx = state.events.findIndex((e) => e.startsWith("storage:upload:"));
  assert.ok(reserveIdx >= 0 && firstUploadIdx > reserveIdx, `Expected reservation before upload, got: ${state.events.join(" -> ")}`);

  // Definitive DB rollback -> claims & fences pending -> aborted, cleans staged paths, completes cleanup!
  resetState({ listingRpcError: { code: "40001", message: "listing_conflict" } });
  const rollbackRes = await updateOwnerListing(LISTING_UUID, makeListingUpdateFormData());
  assert.match(rollbackRes.error ?? "", /updated elsewhere/i);
  const opId = String(state.rpcCalls[0]?.args.p_operation_id);
  assert.equal(state.operations.get(opId)?.commit_outcome, "aborted");
  assert.equal(state.operations.get(opId)?.cleanup_status, "reconciled");

  // Uncertain RPC throw -> leaves reservation in 'pending' and deletes ZERO files!
  resetState({ listingRpcThrows: new Error("socket hang up") });
  const uncertainRes = await updateOwnerListing(LISTING_UUID, makeListingUpdateFormData());
  assert.match(uncertainRes.error ?? "", /could not confirm/i);
  const uncertainOpId = String(state.rpcCalls[0]?.args.p_operation_id);
  assert.equal(state.operations.get(uncertainOpId)?.commit_outcome, "pending");
  assert.equal(state.operations.get(uncertainOpId)?.cleanup_status, "pending");
  assert.deepEqual(state.removedPaths, []);
});

// ============================================================================
// Dot 4 UX: createOwnerListing failed gallery save must NOT redirect as saved
// ============================================================================

function makeCreateListingFormData(): FormData {
  const fd = new FormData();
  fd.set("name", "Sunset Dormitory");
  fd.set("description", "Cozy student rooms near upper campus.");
  fd.set("addressLine", "Pangasugan Highway");
  fd.set("latitude", "10.7445");
  fd.set("longitude", "124.7921");
  fd.set("contactPhone", "09171234567");
  fd.append("occupancyPolicies", "any_gender");
  fd.append("safetyFeatures", "cctv");
  fd.set(
    "offerings",
    JSON.stringify([
      {
        label: "Single Room",
        roomType: "private_room",
        monthlyPrice: 3000,
        availableSlots: 2,
        hasAircon: false,
        privateBathroom: true,
        image: { t: "new" },
        imagePath: null,
      },
    ]),
  );
  fd.append(
    "offeringImages",
    new File([new Uint8Array([1, 2, 3, 4])], "room-1.png", { type: "image/png" }),
  );
  fd.set("photoManifest", JSON.stringify([{ t: "n" }]));
  fd.append(
    "photos",
    new File([new Uint8Array([5, 6, 7, 8])], "gallery-1.png", { type: "image/png" }),
  );
  return fd;
}

test("updateOwnerListing NEVER treats a historical 'unknown' commit_outcome receipt as committed", async () => {
  resetState({
    listingRpcError: { code: "40001", message: "listing_operation_not_staged" },
    onListingRpcCall: (args) => {
      const opId = String(args.p_operation_id);
      state.operations.set(opId, {
        operation_id: opId,
        listing_id: LISTING_UUID,
        commit_outcome: "unknown",
        cleanup_status: "reconciled",
        staged_paths: (args.p_staged_paths as string[]) ?? [],
        retired_paths: (args.p_retired_paths as string[]) ?? [],
        reconciled_at: "2026-12-04T07:05:00.000Z",
      });
    },
  });
  const { updateOwnerListing } = await ownerActions;

  const result = await updateOwnerListing(LISTING_UUID, makeListingUpdateFormData());
  assert.match(result.error ?? "", /could not confirm.*refresh/i);
  assert.equal(result.message, undefined);
  assert.deepEqual(state.removedPaths, [], "must not delete any media when commit_outcome is unknown");
});

test("createOwnerListing returns { error }, deletes draft strictly BEFORE storage.remove, and does NOT redirect when gallery upload fails", async () => {
  // Attempt 0 = offering image succeeds; attempt 1 = gallery photo upload fails.
  resetState({
    existingPhotos: [],
    uploadBehaviorByAttempt: ["ok", "error"],
  });
  const { createOwnerListing } = await ownerActions;

  const result = await createOwnerListing(makeCreateListingFormData());
  assert.match(result.error ?? "", /could not upload your photos/i);
  assert.deepEqual(state.redirectCalls, [], "must NOT redirect when gallery upload fails");
  assert.deepEqual(state.deletedListingIds, [LISTING_UUID], "must roll back draft listing on gallery failure");
  assert.deepEqual(state.deletedListingFilters, [
    { id: LISTING_UUID, owner_id: "owner-profile-1", status: "draft" },
  ]);
  assert.equal(state.uploadedPaths.length, 1);
  assert.deepEqual(state.removedPaths, state.uploadedPaths, "must clean up uploaded offering image");

  const deleteIdx = state.events.indexOf(`db:listings:delete:${LISTING_UUID}`);
  const removeIdx = state.events.findIndex((e) => e.startsWith("storage:remove:"));
  assert.ok(
    deleteIdx >= 0 && removeIdx > deleteIdx,
    `Expected draft DB delete strictly BEFORE storage.remove, got: ${state.events.join(" -> ")}`,
  );
});

test("createOwnerListing returns { error }, deletes draft strictly BEFORE storage.remove, and does NOT redirect when gallery photo DB commit fails", async () => {
  resetState({
    existingPhotos: [],
    photoInsertError: { message: "db constraint failure" },
  });
  const { createOwnerListing } = await ownerActions;

  const result = await createOwnerListing(makeCreateListingFormData());
  assert.ok(result.error, "must return an error when gallery photo DB insert fails");
  assert.deepEqual(state.redirectCalls, [], "must NOT redirect when gallery photo DB insert fails");
  assert.deepEqual(state.deletedListingIds, [LISTING_UUID], "must roll back draft listing");
  assert.equal(state.uploadedPaths.length, 2);
  assert.deepEqual([...state.removedPaths].sort(), [...state.uploadedPaths].sort());

  const deleteIdx = state.events.indexOf(`db:listings:delete:${LISTING_UUID}`);
  const removeIdx = state.events.findIndex((e) => e.startsWith("storage:remove:"));
  assert.ok(
    deleteIdx >= 0 && removeIdx > deleteIdx,
    `Expected draft DB delete strictly BEFORE storage.remove, got: ${state.events.join(" -> ")}`,
  );
});

test("createOwnerListing keeps uploaded photos, revalidates /owner, and returns draft recovery instructions when draft deletion errors", async () => {
  resetState({
    existingPhotos: [],
    uploadBehaviorByAttempt: ["ok", "error"],
    listingDeleteError: { message: "transient delete failure" },
  });
  const { createOwnerListing } = await ownerActions;

  const result = await createOwnerListing(makeCreateListingFormData());
  assert.deepEqual(state.redirectCalls, [], "must NOT redirect when rollback fails");
  assert.deepEqual(state.deletedListingIds, [], "draft was not deleted");
  assert.equal(state.uploadedPaths.length, 1);
  assert.deepEqual(state.removedPaths, [], "must NOT delete Storage photos when draft deletion fails");
  assert.equal(
    state.events.some((e) => e.startsWith("storage:remove:")),
    false,
    "must make ZERO storage.remove calls when draft deletion fails",
  );
  assert.ok(
    state.revalidatedPaths.includes("/owner"),
    "must revalidate /owner so owner immediately sees the kept draft",
  );
  assert.ok(result.error?.includes("Sunset Dormitory"), "error must identify the kept draft name");
  assert.ok(result.error?.includes(LISTING_UUID), "error must identify the kept draft ID");
  assert.ok(result.error?.includes("/owner"), "error must direct owner to /owner for recovery");
});

test("createOwnerListing keeps all uploaded photos, revalidates /owner, and returns draft recovery instructions when draft deletion returns null or throws", async () => {
  const { createOwnerListing } = await ownerActions;

  // Case 1: thumbnail sync fails and draft deletion confirms 0 rows (null).
  resetState({
    existingPhotos: [],
    thumbnailUpdateError: { message: "thumbnail update timeout" },
    listingDeleteReturnsNull: true,
  });
  const nullResult = await createOwnerListing(makeCreateListingFormData());
  assert.deepEqual(state.redirectCalls, []);
  assert.deepEqual(state.deletedListingIds, []);
  assert.equal(state.uploadedPaths.length, 2);
  assert.deepEqual(state.removedPaths, []);
  assert.equal(state.events.some((e) => e.startsWith("storage:remove:")), false);
  assert.ok(state.revalidatedPaths.includes("/owner"));
  assert.ok(nullResult.error?.includes("Sunset Dormitory"));
  assert.ok(nullResult.error?.includes(LISTING_UUID));
  assert.ok(nullResult.error?.includes("/owner"));

  // Case 2: gallery photo DB insert fails and draft deletion throws.
  resetState({
    existingPhotos: [],
    photoInsertError: { message: "db connection reset" },
    listingDeleteThrows: new Error("ECONNRESET during draft delete"),
  });
  const throwResult = await createOwnerListing(makeCreateListingFormData());
  assert.deepEqual(state.redirectCalls, []);
  assert.deepEqual(state.deletedListingIds, []);
  assert.equal(state.uploadedPaths.length, 2);
  assert.deepEqual(state.removedPaths, []);
  assert.equal(state.events.some((e) => e.startsWith("storage:remove:")), false);
  assert.ok(state.revalidatedPaths.includes("/owner"));
  assert.ok(throwResult.error?.includes("Sunset Dormitory"));
  assert.ok(throwResult.error?.includes(LISTING_UUID));
  assert.ok(throwResult.error?.includes("/owner"));
});

test("createOwnerListing redirects to /owner when listing, offerings, and gallery photos all succeed", async () => {
  resetState({ existingPhotos: [] });
  const { createOwnerListing } = await ownerActions;

  await createOwnerListing(makeCreateListingFormData());
  assert.deepEqual(state.redirectCalls, ["/owner"]);
  assert.deepEqual(state.deletedListingIds, []);
  assert.equal(state.uploadedPaths.length, 2);
});
