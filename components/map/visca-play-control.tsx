"use client";

import dynamic from "next/dynamic";
import type { Facility } from "@/lib/types/facility";
import { DomEvent, divIcon, marker } from "leaflet";
import { Gamepad2, Loader2 } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { toast } from "sonner";
import { useMap } from "@/components/map/leaflet-react";
import { registerPinLaunch } from "./play-from-pin";
import { Button } from "@/components/ui/button";

type ViscaGame = HTMLElement & { exit?: () => void; resume?: () => void };
type ReturnPoint = { lat: number; lng: number; heading?: number; portrait?: string };
let pendingScript: Promise<void> | undefined;

function loadGame() {
  if (customElements.get("visca-game")) return Promise.resolve();
  if (!pendingScript) {
    pendingScript = new Promise<void>((resolve, reject) => {
      const script = document.createElement("script");
      script.src = "/visca-play/game.js";
      script.onload = () => {
        script.remove();
        if (customElements.get("visca-game")) resolve();
        else reject(new Error("Play mode did not register."));
      };
      script.onerror = () => {
        script.remove();
        reject(new Error("Play mode failed to load."));
      };
      document.head.append(script);
    }).finally(() => {
      pendingScript = undefined;
    });
  }
  return pendingScript;
}

// Keep lazy loading inside this panel. Suspending the whole map would dispose the running game.
const CampusPhotos = dynamic(() => import("@/components/facility/campus-photos").then(m => m.CampusPhotos), {
  ssr: false,
  loading: () => <p role="status">Loading photos…</p>,
});

type PhotoTarget = { lat: number; lng: number; name?: string; code?: string; unmatched?: boolean };

function PinGallery({ target, facilities, close }: {
  target: PhotoTarget;
  facilities: readonly Facility[];
  close: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [pin, setPin] = useState("");
  const ranked = facilities.map(({ id, name, code, coordinates }) => {
    const metres = Math.round(Math.hypot((coordinates.lat - target.lat) * 110574,
      (coordinates.lng - target.lng) * 109368));
    const exact = metres < 85 && ((!!code && code === target.code) || name.trim() === target.name);
    return { id, name, metres, exact };
  }).sort((a, b) => Number(b.exact) - Number(a.exact) || a.metres - b.metres);
  const current = ranked.find(p => p.id === pin) ?? (target.unmatched ? undefined : ranked[0]);
  useLayoutEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    // After a form button is replaced, focus can briefly fall back to the document.
    // Keep that keystroke out of the world controls, including in building tours.
    const capture = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopImmediatePropagation();
        dialog.requestClose();
      } else if (!event.composedPath().includes(dialog)) event.stopImmediatePropagation();
    };
    window.addEventListener("keydown", capture, true);
    return () => {
      window.removeEventListener("keydown", capture, true);
      dialog.close();
    };
  }, []);
  return (
    <dialog ref={ref} aria-label="SmartMap photo missions"
      className="m-auto max-h-[90dvh] w-[min(94vw,28rem)] space-y-4 overflow-y-auto rounded-3xl bg-background p-5 text-foreground shadow-xl backdrop:bg-black/60"
      onKeyDown={event => event.stopPropagation()}
      onCancel={event => { event.preventDefault(); event.stopPropagation(); close(); }}
      onClose={event => event.stopPropagation()}>
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-xl font-bold">Photo missions</h2>
        <Button variant="outline" size="sm" onClick={close}>Back to game</Button>
      </div>
      {ranked.length ? <>
        <label className="block space-y-1 text-sm font-semibold">
          Confirm the SmartMap pin
          <select className="block w-full rounded-lg border bg-background p-2" value={current?.id ?? ""}
            onChange={event => setPin(event.target.value)}>
            {target.unmatched && <option value="">Choose a confirmed pin</option>}
            {ranked.map(p => <option key={p.id} value={p.id}>{p.name} · {p.metres} m</option>)}
          </select>
        </label>
        <p className="text-xs text-muted-foreground">{target.name ? "Distances are from the tour landmark." : "Distances are from your game location."} Choose the pin that matches your real photo.</p>
        {target.unmatched && <p className="text-sm">
          {target.name?.startsWith("Blue Hall") ? "Blue Hall and the DPBG office are separate buildings. " : ""}
          This view has no confirmed SmartMap pin. Only submit a photo if the selected pin matches.
        </p>}
        {current && <CampusPhotos facility={current} source="game" uploadRequest={1} />}
      </> : <p>SmartMap pins haven’t loaded. Check the map connection and try again.</p>}
    </dialog>
  );
}

export function ViscaPlayControl({ facilities }: { facilities: readonly Facility[] }) {
  const [target, setTarget] = useState<PhotoTarget | null>(null);
  const map = useMap();
  const buttonRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [playing, setPlaying] = useState(false);
  const launchPin = useRef<Facility | null>(null);
  const [lastWalk, setLastWalk] = useState<ReturnPoint | null>(null);
  const resumeAt = useRef<ReturnPoint | null>(null);

  useLayoutEffect(() => registerPinLaunch(facility => {
    launchPin.current = facility;
    resumeAt.current = null;
    setTarget(null);
    setPlaying(true);
  }), []);

  // Session-only, opt-in game position. Keep it separate from GPS, search
  // results and directions, and remove it whenever navigation takes over.
  useLayoutEffect(() => {
    if (playing || !lastWalk?.portrait?.startsWith("data:image/png;base64,")) return;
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
  }, [lastWalk, map, playing]);

  useLayoutEffect(() => {
    const button = buttonRef.current!;
    DomEvent.disableClickPropagation(button);
    DomEvent.disableScrollPropagation(button);
    return () => {
      DomEvent.off(button);
    };
  }, []);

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
      <Button
        ref={buttonRef}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={playing}
        data-map-control="visca-play"
        className="pointer-events-auto absolute bottom-0 left-full z-[1000] ml-2 h-11 gap-2 rounded-full px-4 font-semibold shadow-lg ring-1 ring-black/5"
        onClick={() => { launchPin.current = null; resumeAt.current = null; setTarget(null); setPlaying(true); }}
      >
        <Gamepad2 aria-hidden="true" />
        Play mode
      </Button>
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
