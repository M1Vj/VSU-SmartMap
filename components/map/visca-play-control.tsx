"use client";

import dynamic from "next/dynamic";
import type { Facility } from "@/lib/types/facility";
import { divIcon, marker } from "leaflet";
import { Loader2 } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { toast } from "sonner";
import { useMap } from "@/components/map/leaflet-react";
import { loadViscaBundle } from "./campus-3d-loader";
import { usePlayerPin } from "./player-pin";
import { registerPinLaunch } from "./play-from-pin";
import { Button } from "@/components/ui/button";

type ViscaGame = HTMLElement & { exit?: () => void; resume?: () => void };
type ReturnPoint = { lat: number; lng: number; heading?: number; portrait?: string };

function loadGame() {
  return loadViscaBundle("visca-game");
}

// Keep lazy loading inside this panel. Suspending the whole map would dispose the running game.
const CampusPhotos = dynamic(() => import("@/components/facility/campus-photos").then(m => m.CampusPhotos), {
  ssr: false,
  loading: () => <p role="status">Loading photos…</p>,
});

type PhotoTarget = { lat: number; lng: number; name?: string; code?: string; unmatched?: boolean };

function isNativeSelect(node: EventTarget, doc: Document) {
  const SelectCtor = doc.defaultView?.HTMLSelectElement;
  if (SelectCtor && node instanceof SelectCtor) return true;
  return typeof HTMLSelectElement !== "undefined" && node instanceof HTMLSelectElement;
}

function requestDialogClose(dialog: HTMLDialogElement) {
  if (typeof dialog.requestClose === "function") {
    dialog.requestClose();
    return;
  }
  if (!dialog.open) return;
  const EventCtor = dialog.ownerDocument.defaultView?.Event ?? Event;
  if (dialog.dispatchEvent(new EventCtor("cancel", { cancelable: true }))) {
    dialog.close();
  }
}

function PinGallery({ target, facilities, close }: {
  target: PhotoTarget;
  facilities: readonly Facility[];
  close: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const dismissedRef = useRef(false);
  const unmountingRef = useRef(false);
  const [pin, setPin] = useState("");
  const normalize = (value?: string | null) => value?.trim().toLowerCase().replace(/\s+/g, " ");
  const targetCode = normalize(target.code);
  const targetName = normalize(target.name);
  const ranked = facilities.map(({ id, name, code, coordinates }) => {
    const distance = Math.hypot((coordinates.lat - target.lat) * 110574,
      (coordinates.lng - target.lng) * 109368);
    const exact = distance < 85 && (targetCode ? normalize(code) === targetCode
      : !!targetName && normalize(name) === targetName);
    return { id, name, metres: Math.round(distance), exact };
  }).sort((a, b) => Number(b.exact) - Number(a.exact) || a.metres - b.metres);
  // Distance orders suggestions. Only a unique local match can open an upload automatically.
  const needsConfirmation = target.unmatched || !ranked[0]?.exact || ranked[1]?.exact;
  const current = pin ? ranked.find(p => p.id === pin) : needsConfirmation ? undefined : ranked[0];
  const dismiss = () => {
    if (dismissedRef.current) return;
    dismissedRef.current = true;
    close();
  };
  useLayoutEffect(() => {
    const dialog = ref.current!;
    unmountingRef.current = false;
    dismissedRef.current = false;
    dialog.showModal();
    // After a form button is replaced, focus can briefly fall back to the document.
    // Keep that keystroke out of the world controls, including in building tours.
    const capture = (event: KeyboardEvent) => {
      const path = event.composedPath();
      const dialogIndex = path.indexOf(dialog);
      const inDialog = dialogIndex !== -1;
      if (event.key === "Escape") {
        if (!inDialog) {
          event.stopImmediatePropagation();
          if (event.defaultPrevented || event.isComposing) return;
        } else if (
          event.defaultPrevented ||
          event.isComposing ||
          path.slice(0, dialogIndex).some(node => isNativeSelect(node, dialog.ownerDocument))
        ) {
          return;
        }
        event.preventDefault();
        event.stopImmediatePropagation();
        requestDialogClose(dialog);
      } else if (!inDialog) event.stopImmediatePropagation();
    };
    window.addEventListener("keydown", capture, true);
    return () => {
      unmountingRef.current = true;
      window.removeEventListener("keydown", capture, true);
      dialog.close();
    };
  }, []);
  return (
    <dialog ref={ref} aria-label="SmartMap photo missions"
      className="m-auto max-h-[90dvh] w-[min(94vw,28rem)] space-y-4 overflow-y-auto rounded-3xl bg-background p-5 text-foreground shadow-xl backdrop:bg-black/60"
      onKeyDown={event => event.stopPropagation()}
      onCancel={event => {
        if (event.target !== event.currentTarget) return;
        event.preventDefault();
        event.stopPropagation();
        dismiss();
      }}
      onClose={event => {
        event.stopPropagation();
        if (event.target === event.currentTarget && !event.currentTarget.open && !unmountingRef.current) {
          dismiss();
        }
      }}>
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-xl font-bold">Photo missions</h2>
        <Button variant="outline" size="sm" onClick={dismiss}>Back to game</Button>
      </div>
      {ranked.length ? <>
        <label className="block space-y-1 text-sm font-semibold">
          Confirm the SmartMap pin
          <select className="block w-full rounded-lg border bg-background p-2" value={current?.id ?? ""}
            onChange={event => setPin(event.target.value)}>
            {needsConfirmation && <option value="">Choose a confirmed pin</option>}
            {ranked.map(p => <option key={p.id} value={p.id}>{p.name} · {p.metres} m</option>)}
          </select>
        </label>
        <p className="text-xs text-muted-foreground">{target.name ? "Distances are from the tour landmark." : "Distances are from your game location."} Choose the pin that matches your real photo.</p>
        {needsConfirmation && <p className="text-sm">
          {target.name?.startsWith("Blue Hall") ? "Blue Hall and the DPBG office are separate buildings. " : ""}
          This view has no confirmed SmartMap pin. Only submit a photo if the selected pin matches.
        </p>}
        {current && <CampusPhotos key={current.id} facility={current} source="game" uploadRequest={1} />}
      </> : <p>SmartMap pins haven’t loaded. Check the map connection and try again.</p>}
    </dialog>
  );
}

export function ViscaPlayControl({
  facilities,
  onPlayingChange,
}: {
  facilities: readonly Facility[];
  onPlayingChange?: (playing: boolean) => void;
}) {
  const [target, setTarget] = useState<PhotoTarget | null>(null);
  const map = useMap();
  const showPin = usePlayerPin();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [playing, setPlaying] = useState(false);
  const launchPin = useRef<Facility | null>(null);
  const [lastWalk, setLastWalk] = useState<ReturnPoint | null>(null);
  const resumeAt = useRef<ReturnPoint | null>(null);
  const onPlayingChangeRef = useRef(onPlayingChange);

  useLayoutEffect(() => {
    onPlayingChangeRef.current = onPlayingChange;
  }, [onPlayingChange]);

  useLayoutEffect(() => {
    onPlayingChangeRef.current?.(playing);
    return () => {
      if (playing) onPlayingChangeRef.current?.(false);
    };
  }, [playing]);

  useLayoutEffect(() => registerPinLaunch(facility => {
    launchPin.current = facility ?? null;
    resumeAt.current = null;
    setTarget(null);
    setPlaying(true);
  }), []);

  // Session-only, opt-in game position. Keep it separate from GPS, search
  // results and directions, and remove it whenever navigation takes over.
  useLayoutEffect(() => {
    if (!showPin || playing || !lastWalk?.portrait?.startsWith("data:image/png;base64,")) return;
    const portrait = document.createElement("img");
    portrait.src = lastWalk.portrait;
    portrait.alt = "";
    portrait.className = "size-10 rounded-full border-2 border-emerald-900 bg-amber-100 shadow-md";
    const avatar = marker([lastWalk.lat, lastWalk.lng], {
      icon: divIcon({ html: portrait, className: "visca-player", iconSize: [40, 40], iconAnchor: [20, 42] }),
      title: "Resume your campus walk", alt: "Resume your campus walk", riseOnHover: true,
      zIndexOffset: -100,
    }).on("click", () => {
      launchPin.current = null;
      resumeAt.current = lastWalk;
      setTarget(null);
      setPlaying(true);
    }).addTo(map);
    avatar.getElement()?.setAttribute("aria-label", "Resume your campus walk");
    return () => { avatar.remove(); };
  }, [lastWalk, map, playing, showPin]);

  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    if (!playing || !dialog) return;

    const controller = new AbortController();
    const { signal } = controller;
    const keyboardEnabled = map.keyboard.enabled();
    let game: ViscaGame | undefined;

    function fail() {
      if (signal.aborted) return;
      setPlaying(false);
      toast.error("Play mode is unavailable. Please try again.", { closeButton: true });
    }

    // Leave window key handlers available to the game while the map is inert.
    dialog.showModal();
    if (keyboardEnabled) map.keyboard.disable();
    dialog.addEventListener("cancel", (event) => {
      if (event.target !== dialog) return;
      event.preventDefault();
      if (!game?.exit) return setPlaying(false);
      try {
        game.exit();
      } catch {
        fail();
      }
    }, { signal });

    loadGame().then(() => {
      if (signal.aborted) return;
      const pin = launchPin.current;
      const center = pin?.coordinates ?? resumeAt.current ?? map.getCenter();
      game = document.createElement("visca-game");
      if (resumeAt.current?.heading !== undefined) game.dataset.heading = String(resumeAt.current.heading);
      if (pin) {
        game.dataset.pinName = pin.name;
        game.dataset.pinCode = pin.code ?? "";
      }
      game.dataset.lat = String(center.lat);
      game.dataset.lng = String(center.lng);
      game.className = "block h-full w-full";
      game.tabIndex = -1;
      game.addEventListener("visca-error", fail, { signal });
      game.addEventListener("visca-photos", event => {
        const point = (event as CustomEvent<PhotoTarget>).detail;
        if (Number.isFinite(point?.lat) && Number.isFinite(point?.lng)) setTarget(point);
        else game?.resume?.();
      }, { signal });
      game.addEventListener("visca-exit", (event) => {
        setPlaying(false);
        const point = (event as CustomEvent<ReturnPoint>).detail;
        if (
          Number.isFinite(point?.lat) && Math.abs(point.lat) <= 90 &&
          Number.isFinite(point?.lng) && Math.abs(point.lng) <= 180
        ) {
          setLastWalk(point);
          map.panTo([point.lat, point.lng]);
        }
      }, { signal });
      dialog.append(game);
      // The loading button disappears. Respect any focus the game set on connect.
      if (!game.matches(":focus-within")) game.focus({ preventScroll: true });
    }).catch(fail);

    return () => {
      controller.abort();
      game?.remove();
      dialog.close();
      if (keyboardEnabled) map.keyboard.enable();
    };
  }, [map, playing]);

  return (
    <>
      {playing && createPortal(
        <dialog
          ref={dialogRef}
          aria-label="Visca Play mode"
          className="fixed inset-0 m-0 h-dvh max-h-none w-full max-w-none overflow-hidden border-0 bg-background p-0 text-foreground backdrop:bg-black"
          onKeyDown={(event) => {
            if (event.key === "Escape") event.stopPropagation();
          }}
          onClose={event => {
            if (event.target === event.currentTarget && !event.currentTarget.open) setPlaying(false);
          }}
        >
          {target && <PinGallery target={target} facilities={facilities} close={() => {
            setTarget(null);
            (dialogRef.current?.querySelector("visca-game") as ViscaGame | null)?.resume?.();
          }} />}
          <div className="hidden h-full flex-col items-center justify-center gap-4 only:flex">
            <Loader2 aria-hidden="true" className="size-6 animate-spin text-primary" />
            <span role="status">Loading Play mode…</span>
            <Button variant="outline" onClick={() => setPlaying(false)}>Cancel</Button>
          </div>
        </dialog>,
        document.body,
      )}
    </>
  );
}
