"use client";

import Image from "next/image";
import { Camera } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { z } from "zod";

import { Button } from "@/components/ui/button";
import { TurnstileWidget } from "@/components/ui/turnstile-widget";
import { createSuggestionAction } from "@/app/actions/suggestions";
import { uploadPreparedSuggestionImage } from "@/lib/supabase/storage-client";
import { prepareImagePreviewFile, validateImageSource } from "@/lib/utils/image-compression";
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
  mine: z.array(z.object({
    angle,
    status: z.enum(["pending", "approved", "rejected"]),
    reason: z.string().nullable(),
  })),
});

export function CampusPhotos({ facility, source, uploadRequest }: CampusPhotosProps) {
  return <PhotoPanel key={facility.id} facility={facility} source={source} uploadRequest={uploadRequest} />;
}

function PhotoPanel({ facility, uploadRequest = 0 }: CampusPhotosProps) {
  const [gallery, setGallery] = useState<z.infer<typeof gallerySchema> | null>(null);
  const [loadError, setLoadError] = useState(false);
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
  const uploadButton = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (uploadRequest > 0) setAdding(true);
  }, [uploadRequest]);

  useEffect(() => {
    if (!adding) return;
    uploadTarget.current?.focus({ preventScroll: true });
    uploadTarget.current?.scrollIntoView?.({ block: "nearest" });
  }, [adding]);

  return (
    <section aria-label={`Campus photos for ${facility.name}`} className="min-w-0 space-y-3 border-t pt-3 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-semibold">Campus photos</h3>
        {!adding && (
          <Button ref={uploadButton} type="button" variant="outline" className="min-h-11 px-3"
            onClick={() => { setNotice(""); setAdding(true); }}>
            <Camera aria-hidden /> Upload photo
          </Button>
        )}
      </div>
      {notice && <p role="status" className="text-sm text-muted-foreground">{notice}</p>}
      {adding && (
        <div ref={uploadTarget} tabIndex={-1} className="scroll-my-4 focus:outline-none">
          <PhotoForm facility={facility} onClose={(message) => {
            setAdding(false);
            setNotice(message);
            window.setTimeout(() => uploadButton.current?.focus({ preventScroll: true }), 0);
          }} />
        </div>
      )}
      {loadError && (
        <p role="status" className="text-xs text-muted-foreground">
          Couldn’t load the gallery.{" "}
          <button type="button" className="underline" onClick={() => {
            setLoadError(false);
            setRevision(value => value + 1);
          }}>Try again</button>
        </p>
      )}
      {gallery && (
        <>
          {gallery.photos.length > 0 && (
            <ul aria-label="Approved photos" className="flex snap-x gap-2 overflow-x-auto pb-1" tabIndex={0}>
              {gallery.photos.map((photo) => (
                <li key={photo.id} className="relative w-4/5 max-w-64 shrink-0 snap-start">
                  <a
                    href={`/api/campus-photos/${photo.id}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="block rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <Image
                      src={`/api/campus-photos/${photo.id}`}
                      alt={`${angles[photo.angle]} view of ${facility.name}`}
                      width={256}
                      height={176}
                      unoptimized
                      className="aspect-[16/11] w-full rounded-lg bg-muted object-cover"
                    />
                    <span aria-hidden="true" className="absolute bottom-2 left-2 rounded-md bg-black/70 px-2 py-1 text-xs text-white">
                      {angles[photo.angle]}
                    </span>
                  </a>
                </li>
              ))}
            </ul>
          )}
          {gallery.signedIn && gallery.mine.length > 0 && (
            <div className="space-y-1 text-xs">
              <h4 className="font-medium text-foreground">Your submissions</h4>
              <ul className="space-y-1">
                {gallery.mine.map(({ angle, status, reason }, index) => (
                  <li key={index} className="text-muted-foreground [overflow-wrap:anywhere]">
                    {angles[angle]} · <span className="capitalize">{status}</span>
                    {status === "rejected" && reason && <span> — {reason}</span>}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}
    </section>
  );
}

function PhotoForm({ facility, onClose }: {
  facility: CampusPhotosProps["facility"];
  onClose: (message: string) => void;
}) {
  const [credit, setCredit] = useState("");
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
    const issue = validateImageSource(input);
    setError(issue ?? "");
    if (issue) return;
    setPreparing(true);
    try {
      setFile(await prepareImagePreviewFile(input));
    } catch {
      setError("Couldn’t prepare this photo. Try another image.");
    } finally {
      setPreparing(false);
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!file || !consent || !token || preparing || sending) return;
    setSending(true);
    setError("");
    try {
      const upload = await uploadPreparedSuggestionImage(crypto.randomUUID(), file, token);
      if (upload.error || !upload.data?.uploadId) {
        setError(upload.error?.message || "Couldn’t upload the photo. Please try again.");
        return;
      }
      // The existing guest suggestion service binds the verified upload to
      // this request. Do not resubmit stale facility fields from the map.
      const result = await createSuggestionAction({
        type: "EDIT_FACILITY",
        targetId: facility.id,
        uploadId: upload.data.uploadId,
        photoPermission: consent,
        payload: { imageCredit: credit.trim() },
      });
      if (result.error) return setError(result.error);
      onClose("Photo submitted for admin review.");
    } catch {
      setError("Couldn’t confirm the upload. Check your connection and try again.");
    } finally {
      setSending(false);
      resetChallenge();
    }
  }

  return (
    <form onSubmit={submit} className="space-y-3 border-t border-border/70 pt-3">
      <p className="text-xs leading-relaxed text-muted-foreground">
        Photograph {facility.name} without people, license plates or sensitive details.
      </p>
      <label className="block space-y-1 text-xs text-foreground">
        <span className="block leading-relaxed">Choose a photo · up to {STORAGE_LIMITS.imageInputMaxMB} MB</span>
        <input
          type="file"
          accept={STORAGE_LIMITS.imageAcceptedTypes.join(",")}
          className="block w-full min-w-0 max-w-full text-xs text-muted-foreground file:mr-2 file:rounded-md file:border-0 file:bg-secondary file:px-3 file:py-2 file:text-xs file:font-medium file:text-secondary-foreground"
          disabled={preparing || sending}
          onChange={(event) => {
            const input = event.currentTarget.files?.[0];
            event.currentTarget.value = "";
            if (input) void prepare(input);
          }}
        />
      </label>
      {preparing && <p role="status" className="text-xs text-muted-foreground">Preparing photo…</p>}
      {preview && (
        <div className="relative h-48 w-full overflow-hidden rounded-lg bg-muted">
          <Image src={preview} unoptimized fill alt={`Upload preview for ${facility.name}`} className="object-contain" />
        </div>
      )}
      <label className="block text-sm">
        Photo credit (optional)
        <input className="mt-1 block h-11 w-full rounded-md border bg-background px-3"
          maxLength={80} value={credit} disabled={sending} onChange={event => setCredit(event.target.value)} />
      </label>
      <label className="flex items-start gap-2 text-xs leading-relaxed text-foreground">
        <input type="checkbox" name="consent" value="yes" required checked={consent}
          disabled={!file || sending} onChange={(event) => setConsent(event.target.checked)}
          className="mt-0.5 size-4 shrink-0 accent-primary" />
        <span>I took this photo and give permission to publish it on the campus map.</span>
      </label>
      {!siteKey ? (
        <p role="status" className="text-xs text-muted-foreground">
          Photo verification is unavailable. Please try again later.
        </p>
      ) : file && (
        <div className="overflow-x-auto">
          <div className="min-w-[300px]">
            <TurnstileWidget key={challenge} onVerify={setToken} onExpire={expire} onError={failChallenge} />
          </div>
          {challengeFailed && (
            <Button type="button" variant="outline" size="sm" className="mt-2" onClick={resetChallenge}>
              Retry verification
            </Button>
          )}
        </div>
      )}
      {error && <p role="alert" className="text-xs text-destructive [overflow-wrap:anywhere]">{error}</p>}
      <div className="flex flex-col gap-2 xs:flex-row xs:flex-wrap xs:items-center">
        <Button
          type="submit"
          className="h-auto min-h-11 w-full whitespace-normal xs:w-auto"
          loading={sending}
          disabled={!file || !consent || !token || preparing}
        >
          {sending ? "Uploading…" : "Submit for review"}
        </Button>
        <Button
          type="button"
          variant="ghost"
          className="h-auto min-h-11 w-full xs:w-auto"
          onClick={() => onClose("")}
          disabled={sending}
        >
          Cancel
        </Button>
      </div>
    </form>
  );
}
