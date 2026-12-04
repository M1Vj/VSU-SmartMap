'use client';

import { useEffect, useMemo, useState, useTransition } from 'react';
import type { Facility } from '@/lib/types/facility';
import { getRoomsByFacility } from '@/lib/supabase/queries/rooms';
import { Button } from '@/components/ui/button';
import { Dialog, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import {
  DialogScaffoldBody,
  DialogScaffoldContent,
  DialogScaffoldHeader,
} from '@/components/ui/dialog-scaffold';
import { RoomForm, type RoomFormSubmitValues } from './room-form';
import { RoomList, type RoomRecord } from './room-list';
import {
  createRoomAction,
  deleteRoomAction,
  updateRoomAction,
} from '@/app/admin/facilities/actions';
import { uploadRoomImageClient } from '@/lib/supabase/storage-client';
import { useRouter } from 'next/navigation';
import { ConfirmDialog } from './confirm-dialog';
import { toast } from 'sonner';

interface RoomManagerDialogProps {
  open: boolean;
  facility?: Facility;
  onOpenChange: (open: boolean) => void;
}

type ManagedRoomRecord = RoomRecord & {
  imageCredit?: string;
};

type RoomRowLike = {
  id: string;
  room_code: string;
  name?: string | null;
  description?: string | null;
  floor?: number | null;
  updated_at?: string | null;
  image_url?: string | null;
  image_credit?: string | null;
};

const toRoomRecord = (row: RoomRowLike): ManagedRoomRecord => ({
  id: row.id,
  roomCode: row.room_code,
  name: row.name ?? undefined,
  description: row.description ?? undefined,
  floor: row.floor ?? undefined,
  updatedAt: row.updated_at ?? undefined,
  imageUrl: row.image_url ?? undefined,
  imageCredit: row.image_credit ?? undefined,
});

export function RoomManagerDialog({ open, facility, onOpenChange }: RoomManagerDialogProps) {
  const [rooms, setRooms] = useState<ManagedRoomRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [mode, setMode] = useState<'create' | 'edit'>('create');
  const [selectedRoom, setSelectedRoom] = useState<ManagedRoomRecord | null>(null);
  const [isPending, startTransition] = useTransition();
  const [roomToDelete, setRoomToDelete] = useState<ManagedRoomRecord | null>(null);
  const [deleteLoading, setDeleteLoading] = useState(false);
  const router = useRouter();

  const title = useMemo(() => facility?.name ?? 'Rooms', [facility]);

  useEffect(() => {
    if (!open || !facility) return;

    const load = async () => {
      setLoading(true);
      setError(null);
      const { data, error: roomsError } = await getRoomsByFacility({
        facilityId: facility.id,
      });

      if (roomsError) {
        setError(roomsError.message);
      } else if (data) {
        setRooms(data.map(toRoomRecord));
      } else {
        setRooms([]);
      }
      setLoading(false);
    };

    load();
  }, [facility, open]);

  const handleCreate = () => {
    setMode('create');
    setSelectedRoom(null);
    setFormOpen(true);
  };

  const handleEdit = (room: RoomRecord) => {
    const fullRoom = rooms.find((item) => item.id === room.id) ?? room;
    setMode('edit');
    setSelectedRoom(fullRoom);
    setFormOpen(true);
  };

  const syncRoomImage = async (
    room: ManagedRoomRecord,
    file?: File | null,
    clearImage?: boolean,
  ): Promise<ManagedRoomRecord> => {
    if (clearImage && !file) {
      const result = await updateRoomAction(room.id, { imageUrl: null, imageCredit: null });
      if (result.error) throw new Error(result.error);
      return result.data
        ? toRoomRecord(result.data as RoomRowLike)
        : { ...room, imageUrl: undefined, imageCredit: undefined };
    }

    if (!file) return room;

    const upload = await uploadRoomImageClient(facility!.id, room.id, file);
    if (upload.error) throw new Error(upload.error.message);

    const publicUrl = upload.data?.publicUrl ?? undefined;
    const updateResult = await updateRoomAction(room.id, {
      imageUrl: publicUrl,
      ...(room.imageCredit !== undefined ? { imageCredit: room.imageCredit } : {}),
    });
    if (updateResult.error) throw new Error(updateResult.error);

    return updateResult.data
      ? toRoomRecord(updateResult.data as RoomRowLike)
      : { ...room, imageUrl: publicUrl };
  };

  const handleRoomSubmit = async (
    values: RoomFormSubmitValues,
    options?: { file?: File | null; clearImage?: boolean }
  ) => {
    if (!facility || saving) return;
    setError(null);
    setSaving(true);
    const file = options?.file ?? null;
    const clearImage = options?.clearImage ?? false;

    try {
      if (mode === 'create') {
        const result = await createRoomAction({
          ...values,
          facilityId: facility.id,
          imageUrl: undefined,
        });
        if (result.error) {
          setError(result.error);
          toast.error('Failed to create room');
          return;
        }
        if (result.data) {
          const createdRecord = toRoomRecord(result.data as RoomRowLike);
          setRooms((prev) => [...prev, createdRecord]);

          try {
            const withImage = await syncRoomImage(createdRecord, file, clearImage);
            setRooms((prev) =>
              prev.map((room) => (room.id === withImage.id ? withImage : room)),
            );
            toast.success('Room created successfully');
          } catch (uploadErr) {
            // Room is already persisted in DB — switch to edit mode so retrying
            // updates this room instead of creating a duplicate.
            setMode('edit');
            setSelectedRoom(createdRecord);
            const message =
              uploadErr instanceof Error ? uploadErr.message : 'Image upload failed.';
            setError(
              `Room was created, but image upload failed: ${message}. Save again to update this room.`,
            );
            toast.error('Room created, but image upload failed', {
              description: message,
            });
            startTransition(() => router.refresh());
            return;
          }
        }
      } else if (selectedRoom) {
        const updatePayload =
          clearImage && !file
            ? { ...values, facilityId: facility.id, imageUrl: null, imageCredit: null }
            : { ...values, facilityId: facility.id };

        const result = await updateRoomAction(selectedRoom.id, updatePayload);
        if (result.error) {
          setError(result.error);
          toast.error('Failed to update room');
          return;
        }

        let updated = result.data ? toRoomRecord(result.data as RoomRowLike) : selectedRoom;
        updated = await syncRoomImage(updated, file, false);

        setRooms((prev) => prev.map((room) => (room.id === updated.id ? updated : room)));
        toast.success('Room updated successfully');
      }

      setFormOpen(false);
      startTransition(() => router.refresh());
    } catch (err) {
      const message = err instanceof Error ? err.message : 'An unexpected error occurred.';
      setError(message);
      toast.error('Failed to save room');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = (room: RoomRecord) => {
    setError(null);
    setRoomToDelete(room);
  };

  const confirmDelete = async () => {
    if (!roomToDelete) {
      return;
    }

    setDeleteLoading(true);
    const result = await deleteRoomAction(roomToDelete.id);
    if (result.error) {
      setError(result.error);
      toast.error('Failed to delete room');
      setDeleteLoading(false);
      setRoomToDelete(null);
      return;
    }

    startTransition(() => {
      setRooms((prev) => prev.filter((item) => item.id !== roomToDelete.id));
      router.refresh();
    });

    toast.success('Room deleted successfully');
    setDeleteLoading(false);
    setRoomToDelete(null);
  };

  const cancelDelete = () => {
    if (deleteLoading) return;
    setRoomToDelete(null);
  };

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogScaffoldContent className="max-w-4xl">
          <DialogScaffoldHeader>
            <DialogTitle>Manage rooms</DialogTitle>
            <DialogDescription>
              {title}
            </DialogDescription>
          </DialogScaffoldHeader>

          <DialogScaffoldBody className="py-4">
            {!facility && (
              <p className="text-sm text-muted-foreground">Select a facility to manage rooms.</p>
            )}

            {facility && (
              <div className="space-y-4">
                <div className="flex items-center justify-between gap-3">
                  <div className="text-sm text-muted-foreground">
                    Rooms linked to {facility.name}
                  </div>
                   <Button size="sm" onClick={handleCreate} disabled={saving || isPending} loading={isPending}>
                     Add room
                   </Button>
                </div>

                {formOpen && (
                  <RoomForm
                    facilityId={facility.id}
                    facilityCode={facility.code}
                    initialValues={selectedRoom ?? undefined}
                    submitting={saving || isPending}
                    onSubmit={handleRoomSubmit}
                    onCancel={() => setFormOpen(false)}
                  />
                )}

                {error && <p className="text-sm text-destructive">{error}</p>}

                {loading ? (
                  <p className="text-sm text-muted-foreground">Loading rooms...</p>
                ) : (
                  <RoomList rooms={rooms} onEdit={handleEdit} onDelete={handleDelete} disabled={saving || isPending} />
                )}
              </div>
            )}
          </DialogScaffoldBody>
        </DialogScaffoldContent>
      </Dialog>
      <ConfirmDialog
        open={Boolean(roomToDelete)}
        title="Delete room"
        description={
          roomToDelete
            ? `Delete room ${roomToDelete.roomCode}? This cannot be undone.`
            : undefined
        }
        confirmLabel={deleteLoading ? 'Deleting...' : 'Delete'}
        loading={deleteLoading}
        onConfirm={confirmDelete}
        onCancel={cancelDelete}
        contentClassName="z-[3100]"
        overlayClassName="z-[3099]"
      />
    </>
  );
}
