"use client";

import Image from "next/image";
import { Camera, LogIn } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { z } from "zod";

import { Button } from "@/components/ui/button";
import { TurnstileWidget } from "@/components/ui/turnstile-widget";
import { signInWithGoogle } from "@/lib/auth/oauth";
import { STORAGE_LIMITS } from "@/lib/constants/storage";
import { resolveTurnstileSiteKey } from "@/lib/turnstile-config";
import type { Facility } from "@/lib/types/facility";
import type { TurnstileToken } from "@/lib/types/turnstile";

type CampusPhotosProps = {
  facility: Pick<Facility, "id" | "name">;
  source: "map" | "game";
  uploadRequest?: number;
};

const angles = { front: "Front", side: "Side", back: "Back", entrance: "Entrance" };
const angle = z.enum(["front", "side", "back", "entrance"]);
const gallerySchema = z.object({
  photos: z.array(z.object({ id: z.string().regex(/^[\w-]+$/), angle })),
  signedIn: z.boolean(),
  points: z.number().int().nonnegative(),
  mine: z.array(z.object({
    angle,
    status: z.enum(["pending", "approved", "rejected"]),
    reason: z.string().nullable(),
  })),
});

export function CampusPhotos({ facility, source, uploadRequest }: CampusPhotosProps) {
  return <PhotoPanel key={facility.id} facility={facility} source={source} uploadRequest={uploadRequest} />;
}

function PhotoPanel({ facility, source, uploadRequest = 0 }: CampusPhotosProps) {
  const [gallery, setGallery] = useState<z.infer<typeof gallerySchema> | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [unavailable, setUnavailable] = useState(false);
  const [revision, setRevision] = useState(0);
  const [adding, setAdding] = useState(false);
  const [notice, setNotice] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    async function load() {
      try {
        const response = await fetch(`/api/campus-photos?facilityId=${encodeURIComponent(facility.id)}`, {
          cache: "no-store",
          signal,
        });
        if (signal.aborted) return;
        if (response.status === 503) return setUnavailable(true);
        if (!response.ok) throw new Error();
        const data = gallerySchema.parse(await response.json());
        if (!signal.aborted) setGallery(data);
      } catch {
        if (!signal.aborted) setLoadError(true);
      }
    }
    void load();
    return () => controller.abort();
  }, [facility.id, revision]);

  const uploadTarget = useRef<HTMLDivElement>(null);
  const handledUpload = useRef(0);
  const wantsLocalFocus = useRef(false);
  function openLocalUpload() {
    wantsLocalFocus.current = true;
    setNotice("");
    setAdding(true);
  }

  useEffect(() => {
    const requested = uploadRequest > handledUpload.current;
    if (!requested && !wantsLocalFocus.current) return;
    const target = uploadTarget.current;
    if (!target) return;
    if (gallery?.signedIn && !adding && !loadError && !unavailable) {
      setNotice("");
      setAdding(true);
      return;
    }
    if (gallery && !unavailable && !loadError) {
      handledUpload.current = uploadRequest;
      wantsLocalFocus.current = false;
    }
    target.focus({ preventScroll: true });
    target.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [uploadRequest, loadError, unavailable, gallery, adding]);

  function reload(message = "") {
    setNotice(message);
    setAdding(false);
    setGallery(null);
    setLoadError(false);
    setUnavailable(false);
    setRevision((value) => value + 1);
  }

  return (
    <section aria-label={`Campus photos for ${facility.name}`} className="min-w-0 space-y-3 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-semibold">Campus photos</h3>
        {gallery?.signedIn && (
          <span className="rounded-full bg-muted px-2.5 py-1 text-xs font-medium">
            {gallery.points} verified photo points
          </span>
        )}
      </div>
      {notice && <p role="status">{notice}</p>}
      {gallery && (
        <>
          {gallery.photos.length ? (
            <ul aria-label="Approved photos" className="flex snap-x gap-2 overflow-x-auto pb-1" tabIndex={0}>
              {gallery.photos.map((photo) => (
                <li key={photo.id} className="relative w-4/5 max-w-64 shrink-0 snap-start">
                  <a href={`/api/campus-photos/${photo.id}`} target="_blank" rel="noopener noreferrer">
                  <Image
                    src={`/api/campus-photos/${photo.id}`}
                    alt={`${angles[photo.angle]} view of ${facility.name}`}
                    width={256}
                    height={176}
                    unoptimized
                    className="aspect-[16/11] w-full rounded-xl bg-muted object-cover"
                  />
                  <span aria-hidden="true" className="absolute bottom-2 left-2 rounded-md bg-black/70 px-2 py-1 text-xs text-white">
                    {angles[photo.angle]}
                  </span>
                  </a>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-muted-foreground">No approved photos yet.</p>
          )}
          {gallery.signedIn && gallery.mine.length > 0 && (
            <div className="space-y-1 text-xs">
              <h4 className="font-medium">Your submissions</h4>
              <ul className="space-y-1">
                {gallery.mine.map(({ angle, status, reason }, index) => (
                  <li key={index} className="wrap-anywhere">
                    {angles[angle]} · <span className="capitalize">{status}</span>
                    {status === "rejected" && reason && <span> — {reason}</span>}
                  </li>
                ))}
              </ul>
            </div>
          )}
          <p className="text-xs text-muted-foreground">
            Earn 10 points once per view at each pin after review. You can submit up to eight photos a day.
          </p>
        </>
      )}
      <div ref={uploadTarget} tabIndex={-1} role="group" className="scroll-my-4"
        aria-label={`Photo contribution for ${facility.name}`}>
      {unavailable || loadError ? (
        <div className="flex flex-wrap items-center gap-2">
          <p role="status" className="text-muted-foreground">
            {unavailable ? "Photo uploads are temporarily unavailable." : "Couldn’t load campus photos."}
          </p>
          {unavailable && <Button type="button" size="sm" disabled>Upload photo</Button>}
          <Button type="button" variant="outline" size="sm" onClick={() => reload()}>Try again</Button>
        </div>
      ) : !gallery ? (
        <p role="status" className="text-muted-foreground">Loading photos…</p>
      ) : !gallery.signedIn ? (
        <PhotoSignIn />
      ) : adding ? (
        <PhotoForm
          facility={facility}
          source={source}
          onCancel={() => setAdding(false)}
          onUnavailable={() => setUnavailable(true)}
          onReload={reload}
        />
      ) : (
        <Button type="button" className="w-full" onClick={openLocalUpload}>
          <Camera aria-hidden="true" /> Upload a photo
        </Button>
      )}
      </div>
    </section>
  );
}

function PhotoSignIn() {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  async function signIn() {
    setBusy(true);
    setFailed(false);
    try {
      await signInWithGoogle("/");
    } catch {
      setFailed(true);
      setBusy(false);
    }
  }

  return (
    <>
      <Button type="button" variant="outline" className="h-auto w-full whitespace-normal" loading={busy} onClick={signIn}>
        <LogIn aria-hidden="true" /> Sign in with Google to upload
      </Button>
      {failed && <p role="alert">Couldn’t start Google sign-in. Please try again.</p>}
    </>
  );
}

type PhotoFormProps = CampusPhotosProps & {
  onCancel: () => void;
  onUnavailable: () => void;
  onReload: (message: string) => void;
};

function PhotoForm({ facility, source, onCancel, onUnavailable, onReload }: PhotoFormProps) {
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState("");
  const [consent, setConsent] = useState(false);
  const [preparing, setPreparing] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [token, setToken] = useState<TurnstileToken | null>(null);
  const [challenge, setChallenge] = useState(0);
  const [challengeFailed, setChallengeFailed] = useState(false);
  const siteKey = resolveTurnstileSiteKey({
    configuredKey: process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY,
    hostname: window.location.hostname,
    nodeEnv: process.env.NODE_ENV,
  });

  useEffect(() => {
    if (!file) return;
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  const expire = useCallback(() => setToken(null), []);
  const failChallenge = useCallback(() => {
    setToken(null);
    setChallengeFailed(true);
  }, []);

  function resetChallenge() {
    setToken(null);
    setChallengeFailed(false);
    setChallenge((value) => value + 1);
  }

  async function prepare(input: File) {
    resetChallenge();
    setFile(null);
    setPreview("");
    setConsent(false);
    setError("");
    setPreparing(true);
    try {
      const { compressImage } = await import("@/lib/utils/image-compression");
      const { file: output } = await compressImage(input);
      if (!output.size || output.size > 3 * 1024 * 1024) {
        return setError("Choose a photo that can be resized to 3 MiB or less.");
      }
      const bitmap = await createImageBitmap(output);
      const { width, height } = bitmap;
      bitmap.close();
      if (Math.min(width, height) < 480 || Math.max(width, height) < 720) {
        return setError("Choose a larger photo, at least 720 × 480 pixels in either orientation.");
      }
      setFile(output);
    } catch {
      setError(`Couldn’t prepare the photo. Try a JPG, PNG or WebP up to ${STORAGE_LIMITS.imageInputMaxMB} MB.`);
    } finally {
      setPreparing(false);
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!file || !consent || !token || preparing || sending) return;
    const fields = new FormData(event.currentTarget);
    const body = new FormData();
    body.set("facilityId", facility.id);
    body.set("source", source);
    body.set("angle", angle.parse(fields.get("angle")));
    body.set("consent", "yes");
    body.set("file", file, `campus.${file.type.split("/")[1]}`);
    body.set("turnstileToken", token.token);
    setSending(true);
    setError("");
    try {
      const response = await fetch("/api/campus-photos", { method: "POST", body });
      if (response.status === 201) return onReload("Photo submitted for admin review.");
      if (response.status === 503) return onUnavailable();
      if (response.status === 401) return onReload("Please sign in again to upload.");
      const result = await response.json().catch(() => null);
      setError(typeof result?.error === "string" ? result.error : "Upload failed. Please try again.");
    } catch {
      setError("Couldn’t confirm the upload. Check your submissions before trying again.");
    } finally {
      setSending(false);
      resetChallenge();
    }
  }

  return (
    <form onSubmit={submit} className="space-y-3 rounded-xl border p-3">
      <p className="text-xs">Photograph {facility.name} without people, license plates or sensitive details.</p>
      <label className="flex items-center justify-between gap-2">
        View
        <select name="angle" disabled={sending} className="h-9 rounded-md border bg-background px-2">
          {angle.options.map((value) => <option key={value} value={value}>{angles[value]}</option>)}
        </select>
      </label>
      <label className="block space-y-1 text-xs">
        <span>Choose a photo · 720 × 480 px or larger, portrait or landscape</span>
        <input
          type="file"
          accept={STORAGE_LIMITS.imageAcceptedTypes.join(",")}
          className="block w-full min-w-0 file:mr-2 file:rounded-md file:bg-muted file:px-3 file:py-2"
          disabled={preparing || sending}
          onChange={(event) => {
            const input = event.currentTarget.files?.[0];
            if (input) void prepare(input);
          }}
        />
      </label>
      {preparing && <p role="status">Preparing photo…</p>}
      {preview && (
        <div className="relative h-48 w-full overflow-hidden rounded-lg bg-muted">
          <Image src={preview} unoptimized fill alt={`Upload preview for ${facility.name}`} className="object-contain" />
        </div>
      )}
      <label className="flex items-start gap-2 text-xs">
        <input type="checkbox" name="consent" value="yes" required checked={consent}
          disabled={!file || sending} onChange={(event) => setConsent(event.target.checked)}
          className="size-4 shrink-0" />
        I took this photo and give permission to publish it on the campus map and use it as a game reference.
      </label>
      {!siteKey ? (
        <p role="status">Photo verification is unavailable. Please try again later.</p>
      ) : file && (
        <div className="overflow-x-auto">
          <div className="min-w-[300px]">
            <TurnstileWidget key={challenge} onVerify={setToken} onExpire={expire} onError={failChallenge} />
          </div>
          {challengeFailed && (
            <Button type="button" variant="outline" onClick={resetChallenge}>Retry verification</Button>
          )}
        </div>
      )}
      {error && <p role="alert" className="wrap-anywhere text-sm text-destructive">{error}</p>}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" loading={sending} disabled={!file || !consent || !token || preparing}>
          {sending ? "Uploading…" : "Submit for review"}
        </Button>
        <Button type="button" variant="ghost" onClick={onCancel} disabled={sending}>Cancel</Button>
      </div>
    </form>
  );
}
