"use client";

import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Button } from "@/components/ui/button";
import type { Facility } from "@/lib/types/facility";
import { Share2, Navigation, Check } from "lucide-react";
import { useApp } from "@/lib/context/app-context";
import { buildFacilityShareUrl } from "./facility-helpers";

interface ActionButtonsProps {
    facility: Facility;
    room?: string | null;
    navigateOnShare?: boolean;
    className?: string;
}

export function ActionButtons({
    facility,
    room,
    navigateOnShare,
    className,
}: ActionButtonsProps) {
    const { startFacilityNavigation } = useApp();
    const searchParams = useSearchParams();
    const [copied, setCopied] = useState(false);
    const [isNavigating, setIsNavigating] = useState(false);
    const copiedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const navTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

    useEffect(() => {
        return () => {
            if (copiedTimerRef.current) clearTimeout(copiedTimerRef.current);
            if (navTimerRef.current) clearTimeout(navTimerRef.current);
        };
    }, []);

    const handleShare = async () => {
        const urlFacilityId = searchParams.get("facility");
        const urlRoom = urlFacilityId === facility.id ? searchParams.get("room") : null;
        const resolvedRoom = room ?? urlRoom;
        const resolvedNavigate =
            navigateOnShare ?? (urlFacilityId === facility.id && searchParams.get("navigate") === "1");

        const url = buildFacilityShareUrl({
            origin: window.location.origin,
            facilityId: facility.id,
            room: resolvedRoom,
            navigate: resolvedNavigate,
        });

        if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
            try {
                await navigator.share({
                    title: facility.name,
                    text: resolvedRoom
                        ? `${facility.name} (${resolvedRoom}) on VSU SmartMap`
                        : `${facility.name} on VSU SmartMap`,
                    url,
                });
                return;
            } catch (err) {
                if (err instanceof Error && err.name === "AbortError") {
                    return;
                }
            }
        }

        try {
            await navigator.clipboard.writeText(url);
            setCopied(true);
            if (copiedTimerRef.current) clearTimeout(copiedTimerRef.current);
            copiedTimerRef.current = setTimeout(() => setCopied(false), 2000);
        } catch (err) {
            console.error("Failed to copy:", err);
        }
    };

    const handleDirections = () => {
        setIsNavigating(true);
        startFacilityNavigation(facility);
        if (navTimerRef.current) clearTimeout(navTimerRef.current);
        navTimerRef.current = setTimeout(() => setIsNavigating(false), 300);
    };

    return (
        <div className={className}>
            <div className="grid grid-cols-2 gap-3">
                <Button
                    variant="outline"
                    size="sm"
                    className="w-full gap-2"
                    onClick={handleShare}
                >
                    {copied ? (
                        <Check className="h-4 w-4" />
                    ) : (
                        <Share2 className="h-4 w-4" />
                    )}
                    {copied ? "Copied" : "Share"}
                </Button>
                <Button size="sm" className="w-full gap-2" onClick={handleDirections} loading={isNavigating}>
                    <Navigation className="h-4 w-4" />
                    Navigate
                </Button>
            </div>
        </div>
    );
}
