"use client";

import { useState } from "react";
import Image from "next/image";
import { Expand } from "lucide-react";
import { DialogTitle } from "@/components/ui/dialog";
import { getCategoryMeta } from "@/lib/constants/facilities";
import type { Facility } from "@/lib/types/facility";
import { ImageZoomDialog } from "@/components/ui/image-zoom-dialog";

export function FacilityHeader({ facility }: { facility: Facility }) {
  const { name, imageUrl, imageCredit, code, description } = facility;
  const { label, color } = getCategoryMeta(facility.category);
  const [zoomOpen, setZoomOpen] = useState(false);
  const [failed, setFailed] = useState(false);
  const showPhoto = imageUrl && !failed;

  return (
    <header>
      {showPhoto && (
        <>
          <button
            type="button"
            className="group relative block aspect-[2/1] max-h-[29dvh] w-full cursor-zoom-in overflow-hidden bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
            onClick={() => setZoomOpen(true)}
            aria-label={`Enlarge photo of ${name}`}
          >
            <Image
              src={imageUrl}
              alt={name}
              fill
              sizes="(max-width: 480px) 100vw, 448px"
              className="object-cover motion-safe:transition-transform motion-safe:group-hover:scale-[1.025]"
              onError={() => setFailed(true)}
            />
            <span className="absolute bottom-3 right-3 rounded-full bg-black/60 p-2 text-white">
              <Expand className="size-4" aria-hidden />
            </span>
            {imageCredit && (
              <span className="absolute bottom-3 left-3 max-w-[70%] truncate rounded bg-black/60 px-2 py-1 text-xs text-white">
                Photo by {imageCredit}
              </span>
            )}
          </button>
          <ImageZoomDialog open={zoomOpen} onOpenChange={setZoomOpen} src={imageUrl} alt={name} credit={imageCredit} />
        </>
      )}
      <div className="space-y-1.5 px-4 pt-5 sm:px-5">
        <div className="flex flex-wrap items-center gap-2 pr-12 text-xs font-medium text-muted-foreground">
          <span className="size-2.5 shrink-0 rounded-full" style={{ backgroundColor: color }} aria-hidden />
          {label}
          {code && <span className="border-l pl-2 [overflow-wrap:anywhere]">{code}</span>}
        </div>
        <DialogTitle className="text-2xl font-bold leading-tight tracking-tight [overflow-wrap:anywhere]">{name}</DialogTitle>
        {description && <p className="text-sm leading-relaxed text-muted-foreground [overflow-wrap:anywhere]">{description}</p>}
      </div>
    </header>
  );
}
