"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import Image from "next/image";
import { AlertCircle, Pencil, Plus, Search, X } from "lucide-react";
import { getRoomsByFacility } from "@/lib/supabase/queries/rooms";
import { getCachedRooms } from "@/lib/cache/rooms-cache";
import { boundSearchQuery, roomMatchesSearch } from "@/lib/map/search-suggestions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { ImageZoomDialog } from "@/components/ui/image-zoom-dialog";
import { SuggestRoomModal } from "@/components/suggestions/suggest-room-modal";
import { cn } from "@/lib/utils";
import { matchesRoomQueryParam } from "./facility-helpers";

interface RoomRow {
    id: string;
    facility_id: string;
    room_code: string;
    name: string | null;
    description: string | null;
    floor: number | null;
    image_url: string | null;
    image_credit: string | null;
}

interface RoomListProps {
    facilityId: string;
    facilityName: string;
    facilityCode?: string;
    highlightedRoom?: string | null;
}

async function getCachedRoomsByFacility(facilityId: string): Promise<RoomRow[] | null> {
    const cached = await getCachedRooms();
    if (!cached) return null;

    return cached
        .filter((room) => {
            const roomFacilityId =
                room.facility_id ?? ("facility" in room ? room.facility?.id : null);
            return roomFacilityId === facilityId;
        })
        .sort((a, b) => a.room_code.localeCompare(b.room_code));
}

export function matchesRoomFilter(
    room: Pick<RoomRow, "room_code" | "name" | "description" | "floor">,
    query: string,
): boolean {
    const term = boundSearchQuery(query).toLowerCase();
    if (!term) return true;
    if (roomMatchesSearch(room, term)) return true;
    if (room.floor !== null) {
        const floorText = `floor ${room.floor}`;
        return floorText.includes(term) || `f${room.floor}` === term;
    }
    return false;
}

export function RoomList({
    facilityId,
    facilityName,
    facilityCode,
    highlightedRoom,
}: RoomListProps) {
    const searchParams = useSearchParams();
    const [rooms, setRooms] = useState<RoomRow[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [searchQuery, setSearchQuery] = useState("");
    const [suggestOpen, setSuggestOpen] = useState(false);
    const [selectedRoom, setSelectedRoom] = useState<RoomRow | null>(null);
    const [zoomImage, setZoomImage] = useState<{ src: string; alt: string; credit?: string } | null>(null);
    const roomRefs = useRef<Map<string, HTMLElement>>(new Map());

    const activeRoomQuery = highlightedRoom ?? searchParams.get("room");

    useEffect(() => {
        setSearchQuery("");
    }, [facilityId]);

    useEffect(() => {
        let mounted = true;

        async function fetchRooms() {
            setLoading(true);
            setError(null);
            try {
                const { data, error: fetchError } = await getRoomsByFacility({ facilityId });
                if (fetchError) {
                    throw new Error(fetchError.message);
                }
                if (mounted) {
                    setRooms((data as RoomRow[]) || []);
                }
            } catch (err) {
                const cachedRooms = await getCachedRoomsByFacility(facilityId);
                if (!mounted) return;

                if (cachedRooms !== null) {
                    setRooms(cachedRooms);
                    setError(null);
                } else {
                    setError(err instanceof Error ? err.message : "Failed to load rooms");
                }
            } finally {
                if (mounted) {
                    setLoading(false);
                }
            }
        }

        fetchRooms();

        return () => {
            mounted = false;
        };
    }, [facilityId]);

    const highlightedRoomId = useMemo(() => {
        if (!activeRoomQuery || rooms.length === 0) return null;
        const matched = rooms.find((room) => matchesRoomQueryParam(room, activeRoomQuery));
        return matched?.id ?? null;
    }, [activeRoomQuery, rooms]);

    const trimmedQuery = searchQuery.trim();
    const filteredRooms = useMemo(() => {
        if (!trimmedQuery) return rooms;
        return rooms.filter((room) => matchesRoomFilter(room, trimmedQuery));
    }, [rooms, trimmedQuery]);

    useEffect(() => {
        if (loading || !highlightedRoomId) return;
        const element = roomRefs.current.get(highlightedRoomId);
        if (element && typeof element.scrollIntoView === "function") {
            element.scrollIntoView({ behavior: "smooth", block: "center" });
        }
    }, [highlightedRoomId, loading]);

    if (loading) {
        return (
            <section aria-label="Rooms" className="min-w-0 space-y-3">
                <div className="flex items-center justify-between gap-2">
                    <h3 className="text-sm font-semibold text-foreground">Rooms</h3>
                </div>
                <div className="space-y-2">
                    <Skeleton className="h-12 w-full" />
                    <Skeleton className="h-12 w-full" />
                    <Skeleton className="h-12 w-full" />
                </div>
            </section>
        );
    }

    if (error) {
        return (
            <section aria-label="Rooms" className="min-w-0 space-y-2">
                <h3 className="text-sm font-semibold text-foreground">Rooms</h3>
                <div
                    role="alert"
                    className="flex min-w-0 items-start gap-2 rounded-md bg-destructive/10 p-3 text-sm text-destructive"
                >
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                    <p className="min-w-0 break-words">{error}</p>
                </div>
            </section>
        );
    }

    const handleOpenNewSuggest = () => {
        setSelectedRoom(null);
        setSuggestOpen(true);
    };

    const handleSuggestEdit = (room: RoomRow) => {
        setSelectedRoom(room);
        setSuggestOpen(true);
    };

    const handleOpenSuggest = (open: boolean) => {
        setSuggestOpen(open);
        if (!open) setSelectedRoom(null);
    };

    const countLabel =
        rooms.length > 0
            ? trimmedQuery
                ? `${filteredRooms.length} of ${rooms.length}`
                : `${rooms.length}`
            : null;

    const renderHeader = () => (
        <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
            <div className="flex min-w-0 items-baseline gap-1.5">
                <h3 className="text-sm font-semibold text-foreground">Rooms</h3>
                {countLabel && (
                    <span className="text-xs text-muted-foreground">({countLabel})</span>
                )}
            </div>
            <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-7 shrink-0 gap-1 px-2 text-xs text-muted-foreground hover:text-foreground"
                onClick={handleOpenNewSuggest}
            >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                Suggest room
            </Button>
        </div>
    );

    if (rooms.length === 0) {
        return (
            <>
                <section aria-label="Rooms" className="min-w-0 space-y-2">
                    {renderHeader()}
                    <p className="text-sm text-muted-foreground">
                        No rooms listed yet. Know a room in this building?
                    </p>
                </section>
                <SuggestRoomModal
                    open={suggestOpen}
                    onOpenChange={handleOpenSuggest}
                    facilityId={facilityId}
                    facilityName={facilityName}
                    facilityCode={facilityCode}
                />
            </>
        );
    }

    return (
        <>
            <section aria-label="Rooms" className="min-w-0 space-y-2.5">
                {renderHeader()}

                {rooms.length > 1 && (
                    <div className="relative">
                        <Search
                            className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground"
                            aria-hidden="true"
                        />
                        <Input
                            type="search"
                            value={searchQuery}
                            onChange={(event) => setSearchQuery(event.target.value)}
                            placeholder="Search rooms..."
                            aria-label={`Search rooms in ${facilityName}`}
                            className="h-8 pl-8 pr-8 [&::-webkit-search-cancel-button]:hidden"
                        />
                        {searchQuery && (
                            <button
                                type="button"
                                onClick={() => setSearchQuery("")}
                                aria-label="Clear room search"
                                className="absolute right-1.5 top-1/2 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-sm text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                            >
                                <X className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                        )}
                    </div>
                )}

                {filteredRooms.length === 0 ? (
                    <div className="flex min-w-0 flex-wrap items-center justify-between gap-2 py-2 text-sm text-muted-foreground">
                        <p className="min-w-0 break-words [overflow-wrap:anywhere]">
                            No rooms matching &ldquo;{trimmedQuery}&rdquo;.
                        </p>
                        <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            className="h-7 shrink-0 px-2 text-xs"
                            onClick={() => setSearchQuery("")}
                        >
                            Clear search
                        </Button>
                    </div>
                ) : (
                    <ul className="min-w-0 divide-y divide-border/70">
                        {filteredRooms.map((room) => {
                            const isHighlighted = room.id === highlightedRoomId;
                            const roomTitle = room.name || room.room_code;
                            return (
                                <li
                                    key={room.id}
                                    ref={(node) => {
                                        if (node) {
                                            roomRefs.current.set(room.id, node);
                                        } else {
                                            roomRefs.current.delete(room.id);
                                        }
                                    }}
                                    data-highlighted={isHighlighted ? "true" : undefined}
                                    className={cn(
                                        "flex min-w-0 items-start gap-2.5 py-2.5 first:pt-1 last:pb-1",
                                        isHighlighted &&
                                            "my-1 rounded-md bg-primary/5 px-2.5 ring-1 ring-inset ring-primary/40",
                                    )}
                                >
                                    {room.image_url && (
                                        <div className="relative h-12 w-12 shrink-0 overflow-hidden rounded-md border bg-muted">
                                            <button
                                                type="button"
                                                aria-label={`View photo of ${roomTitle}`}
                                                className="relative h-full w-full cursor-zoom-in focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                                onClick={() =>
                                                    setZoomImage({
                                                        src: room.image_url!,
                                                        alt: roomTitle,
                                                        credit: room.image_credit ?? undefined,
                                                    })
                                                }
                                            >
                                                <Image
                                                    src={room.image_url}
                                                    alt={roomTitle}
                                                    fill
                                                    className="object-cover transition-transform hover:scale-105"
                                                    sizes="48px"
                                                />
                                            </button>
                                        </div>
                                    )}
                                    <div className="min-w-0 flex-1">
                                        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                                            <span className="break-words [overflow-wrap:anywhere] text-sm font-medium text-foreground">
                                                {room.room_code}
                                            </span>
                                            {room.floor !== null && (
                                                <span className="shrink-0 rounded bg-muted px-1.5 py-0.5 text-[11px] leading-none text-muted-foreground">
                                                    Floor {room.floor}
                                                </span>
                                            )}
                                            {isHighlighted && (
                                                <Badge
                                                    variant="secondary"
                                                    className="h-5 shrink-0 px-1.5 text-[10px] font-medium text-primary"
                                                >
                                                    Selected room
                                                </Badge>
                                            )}
                                        </div>
                                        {room.name && (
                                            <p className="mt-0.5 break-words [overflow-wrap:anywhere] text-sm text-muted-foreground">
                                                {room.name}
                                            </p>
                                        )}
                                        {room.description && (
                                            <p className="mt-0.5 break-words [overflow-wrap:anywhere] text-xs text-muted-foreground line-clamp-2">
                                                {room.description}
                                            </p>
                                        )}
                                    </div>
                                    <Button
                                        type="button"
                                        variant="ghost"
                                        size="icon"
                                        className="h-7 w-7 shrink-0 text-muted-foreground hover:text-foreground"
                                        onClick={() => handleSuggestEdit(room)}
                                    >
                                        <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                                        <span className="sr-only">Suggest edit for {room.room_code}</span>
                                    </Button>
                                </li>
                            );
                        })}
                    </ul>
                )}
            </section>
            <SuggestRoomModal
                open={suggestOpen}
                onOpenChange={handleOpenSuggest}
                facilityId={facilityId}
                facilityName={facilityName}
                facilityCode={facilityCode}
                initialData={selectedRoom ? {
                    facilityId,
                    roomCode: selectedRoom.room_code,
                    name: selectedRoom.name ?? "",
                    description: selectedRoom.description ?? "",
                    floor: selectedRoom.floor ?? undefined,
                    imageUrl: selectedRoom.image_url ?? undefined,
                    imageCredit: selectedRoom.image_credit ?? ""
                } : undefined}
                roomId={selectedRoom?.id}
            />
            {zoomImage && (
                <ImageZoomDialog
                    open={!!zoomImage}
                    onOpenChange={(open) => !open && setZoomImage(null)}
                    src={zoomImage.src}
                    alt={zoomImage.alt}
                    credit={zoomImage.credit}
                />
            )}
        </>
    );
}
