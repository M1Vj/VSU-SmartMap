import { notFound } from "next/navigation";
import type { SuggestionReviewBinding } from "@/app/admin/suggestions/actions";
import { AdminBreadcrumbs } from "@/components/admin/admin-breadcrumbs";
import { SuggestionDiffView } from "@/components/admin/suggestions/suggestion-diff-view";
import { SuggestionRoomDiffView } from "@/components/admin/suggestions/suggestion-room-diff-view";
import { requireAdminSession } from "@/lib/auth/server";
import { getFacilityById } from "@/lib/supabase/queries/facilities";
import { getRoomById } from "@/lib/supabase/queries/rooms";
import { getSuggestionById } from "@/lib/supabase/queries/suggestions";
import { baseFacilitySchema } from "@/lib/validation/facility";
import { roomSchema } from "@/lib/validation/room";
import { z } from "zod";

export default async function SuggestionDetailPage(props: { params: Promise<{ id: string }> }) {
  const { serviceClient: client } = await requireAdminSession();
  const params = await props.params;
  const { data: suggestion } = await getSuggestionById(params.id, client);

  if (!suggestion) {
    notFound();
  }

  const isRoomSuggestion = suggestion.type === "ADD_ROOM" || suggestion.type === "EDIT_ROOM";
  const isFacilitySuggestion = suggestion.type === "ADD_FACILITY" || suggestion.type === "EDIT_FACILITY";

  const payloadObj =
    suggestion.payload && typeof suggestion.payload === "object"
      ? (suggestion.payload as Record<string, unknown>)
      : {};
  const payloadRoomId =
    typeof payloadObj.roomId === "string" && payloadObj.roomId.trim()
      ? payloadObj.roomId.trim()
      : null;
  const payloadFacilityId =
    typeof payloadObj.facilityId === "string" && payloadObj.facilityId.trim()
      ? payloadObj.facilityId.trim()
      : null;

  const currentFacility =
    suggestion.targetId && suggestion.type === "EDIT_FACILITY"
      ? (await getFacilityById({ id: suggestion.targetId, client })).data ?? null
      : null;

  let currentRoom = null;
  if (suggestion.type === "EDIT_ROOM") {
    const primaryRoomId = payloadRoomId ?? suggestion.targetId;
    if (primaryRoomId) {
      currentRoom = (await getRoomById({ id: primaryRoomId, client })).data ?? null;
    }
    if (!currentRoom && payloadRoomId && suggestion.targetId && suggestion.targetId !== payloadRoomId) {
      currentRoom = (await getRoomById({ id: suggestion.targetId, client })).data ?? null;
    }
  }

  const resolvedFacilityId =
    suggestion.type === "ADD_ROOM"
      ? (suggestion.targetId ?? payloadFacilityId)
      : suggestion.type === "EDIT_ROOM"
        ? (currentRoom?.facility_id ?? payloadFacilityId ?? (payloadRoomId ? suggestion.targetId : null))
        : null;

  const targetFacility =
    resolvedFacilityId && isRoomSuggestion
      ? (await getFacilityById({ id: resolvedFacilityId, client })).data ?? null
      : null;

  if (isRoomSuggestion) {
    const parsedPayload = roomSchema.partial().safeParse(suggestion.payload);
    const expectedParentFacilityId =
      suggestion.type === "ADD_ROOM"
        ? (targetFacility?.id ?? null)
        : (currentRoom?.facility_id ?? targetFacility?.id ?? resolvedFacilityId ?? null);
    const expectedRoomId =
      suggestion.type === "EDIT_ROOM"
        ? (currentRoom?.id ?? payloadRoomId ?? suggestion.targetId ?? null)
        : null;
    const targetParentRevision = targetFacility
      ? (targetFacility.updatedAt || targetFacility.createdAt || null)
      : null;
    const payload = {
      ...(parsedPayload.success ? parsedPayload.data : {}),
      ...(expectedParentFacilityId ? { facilityId: expectedParentFacilityId } : {}),
    };
    const reviewBinding: SuggestionReviewBinding = {
      expectedSuggestionType: suggestion.type,
      expectedSuggestionRevision: suggestion.updatedAt || suggestion.createdAt,
      expectedParentFacilityId,
      expectedRoomId,
      expectedTargetUpdatedAt:
        suggestion.type === "EDIT_ROOM"
          ? (currentRoom?.updated_at ?? currentRoom?.created_at ?? null)
          : targetParentRevision,
    };

    return (
      <div className="space-y-6">
        <AdminBreadcrumbs />

        <div className="space-y-2">
          <p className="text-sm text-muted-foreground">Suggestion ID: {suggestion.id}</p>
          <h1 className="text-3xl font-bold">Suggestion Review</h1>
          <p className="text-muted-foreground">
            Type: {suggestion.type.replace("_", " ")} · Status: {suggestion.status}
          </p>
        </div>

        <SuggestionRoomDiffView
          suggestion={suggestion}
          payload={payload}
          reviewBinding={reviewBinding}
          currentRoom={currentRoom}
          targetFacility={targetFacility}
        />
      </div>
    );
  }

  if (isFacilitySuggestion) {
    const partialSchema = baseFacilitySchema.extend({ hasRooms: z.boolean().optional() }).partial();
    const parsedPayload = partialSchema.safeParse(suggestion.payload);
    const expectedParentFacilityId =
      suggestion.type === "EDIT_FACILITY"
        ? (currentFacility?.id ?? suggestion.targetId ?? null)
        : null;
    const payload = parsedPayload.success ? parsedPayload.data : {};
    const reviewBinding: SuggestionReviewBinding = {
      expectedSuggestionType: suggestion.type,
      expectedSuggestionRevision: suggestion.updatedAt || suggestion.createdAt,
      expectedParentFacilityId,
      expectedRoomId: null,
      expectedTargetUpdatedAt:
        suggestion.type === "EDIT_FACILITY"
          ? (currentFacility?.updatedAt ?? currentFacility?.createdAt ?? null)
          : null,
    };

    return (
      <div className="space-y-6">
        <AdminBreadcrumbs />

        <div className="space-y-2">
          <p className="text-sm text-muted-foreground">Suggestion ID: {suggestion.id}</p>
          <h1 className="text-3xl font-bold">Suggestion Review</h1>
          <p className="text-muted-foreground">
            Type: {suggestion.type.replace("_", " ")} · Status: {suggestion.status}
          </p>
        </div>

        <SuggestionDiffView
          suggestion={suggestion}
          payload={payload}
          reviewBinding={reviewBinding}
          currentFacility={currentFacility}
        />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <AdminBreadcrumbs />
      <h1 className="text-3xl font-bold">Unknown Suggestion Type</h1>
    </div>
  );
}
