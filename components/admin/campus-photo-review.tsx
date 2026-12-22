"use client";

import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import { Images, RefreshCw } from "lucide-react";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import {
  Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger,
} from "@/components/ui/dialog";
import { formatDatePH } from "@/lib/utils/date";

const adminUrl = "/api/admin/campus-photos";
const unavailable = "Photo review is temporarily unavailable. Refresh to try again.";
const reasons = [
  "Wrong pin", "Duplicate", "Unclear view", "Privacy concern", "Unrelated content", "Rights issue",
];
const reference = z.object({ id: z.string().min(1), angle: z.string() });
const submission = reference.extend({
  facilityId: z.string().min(1).nullable(),
  facilityName: z.string(),
  source: z.string(),
  createdAt: z.string().refine((value) => Number.isFinite(Date.parse(value))),
});
const queueSchema = z.object({ photos: z.array(submission).max(30) });
const referenceSchema = z.object({ photos: z.array(reference) });
type Photo = z.infer<typeof submission>;
type Status = "pending" | "approved" | "cleanup";
type Action = "approve" | "reject" | "remove";

function photoUrl(id: string) {
  return `/api/campus-photos/${encodeURIComponent(id)}`;
}

function usePhotos<T>(url: string, schema: z.ZodType<{ photos: T[] }>) {
  const [result, setResult] = useState<{ photos?: T[]; error?: string }>({});

  useEffect(() => {
    const controller = new AbortController();
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(15_000)]);
    async function load() {
      try {
        const response = await fetch(url, { cache: "no-store", signal, redirect: "error" });
        if (response.status === 503) {
          setResult({ error: unavailable });
          return;
        }
        if (!response.ok) throw new Error();
        const data = schema.parse(await response.json());
        if (!signal.aborted) setResult(data);
      } catch {
        if (!controller.signal.aborted) setResult({ error: "Couldn’t load photos. Refresh to try again." });
      }
    }
    void load();
    return () => controller.abort();
  }, [url, schema]);

  return result;
}

function RetryCleanup({ photo, onSaved }: { photo: Photo; onSaved: (message: string) => void }) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(false);
  async function retry() {
    setSaving(true);
    setError(false);
    try {
      const response = await fetch(adminUrl, {
        method: "POST", signal: AbortSignal.timeout(20_000), redirect: "error",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: photo.id, action: "cleanup" }),
      });
      if (response.ok || response.status === 409) onSaved("Private file cleanup complete.");
      else setError(true);
    } catch { setError(true); }
    finally { setSaving(false); }
  }
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
      <span>{photo.facilityName} · {photo.angle} · Hidden</span>
      <Button size="sm" disabled={saving} onClick={retry}>{saving ? "Retrying…" : "Retry cleanup"}</Button>
      {error && <p role="alert">Cleanup still pending. Check storage and retry.</p>}
    </div>
  );
}

function ReviewDialog({ photo, status, onSaved }: {
  photo: Photo;
  status: Status;
  onSaved: (message: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  return (
    <Dialog open={open} onOpenChange={(next) => { if (!saving) setOpen(next); }}>
      <DialogTrigger asChild>
        <button type="button" className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-muted/50 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring">
          <Image unoptimized src={photoUrl(photo.id)} alt="" width={64} height={48}
            className="h-12 w-16 shrink-0 rounded bg-muted object-cover" />
          <span className="min-w-0 flex-1">
            <span className="block truncate font-medium">{photo.facilityName}</span>
            <span className="block truncate text-xs text-muted-foreground">
              {photo.angle} · {photo.source} · {formatDatePH(photo.createdAt)}
            </span>
          </span>
          <span className="text-xs font-medium text-primary">Review</span>
        </button>
      </DialogTrigger>
      <DialogContent className="max-h-[90dvh] grid-cols-1 overflow-y-auto p-4 sm:p-6">
        <DialogHeader>
          <DialogTitle className="break-words pr-8">Pin · {photo.facilityName}</DialogTitle>
          <DialogDescription>
            View · {photo.angle} &nbsp; Origin · {photo.source} &nbsp; {formatDatePH(photo.createdAt)}
          </DialogDescription>
        </DialogHeader>
        <Inspection photo={photo} status={status} saving={saving} setSaving={setSaving} onSaved={onSaved} />
      </DialogContent>
    </Dialog>
  );
}

function Inspection({ photo, status, saving, setSaving, onSaved }: {
  photo: Photo;
  status: Status;
  saving: boolean;
  setSaving: (saving: boolean) => void;
  onSaved: (message: string) => void;
}) {
  const refs = usePhotos(`/api/campus-photos?facilityId=${encodeURIComponent(photo.facilityId ?? "")}`, referenceSchema);
  const others = refs.photos?.filter((item) => item.id !== photo.id);
  const [image, setImage] = useState<"loading" | "ready" | "failed">("loading");
  const [confirmed, setConfirmed] = useState(false);
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const pending = status === "pending";
  const disabled = saving || !!error;
  const [loaded, setLoaded] = useState<ReadonlySet<string>>(() => new Set());
  const [missing, setMissing] = useState(false);
  const readyToReview = image === "ready" && !missing && others?.every(item => loaded.has(item.id));
  const canApprove = pending && readyToReview && confirmed && !reason;
  const destructive = pending ? "reject" : "remove";

  async function submit(action: Action) {
    if (disabled || (action === "approve" ? !canApprove : !reasons.includes(reason))) return;
    setSaving(true);
    try {
      const response = await fetch(adminUrl, {
        method: "POST",
        signal: AbortSignal.timeout(20_000),
        redirect: "error",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: photo.id, action, ...(action === "approve" ? { confirmed } : { reason }) }),
      });
      if (response.status === 503) {
        setError(unavailable);
        return;
      }
      if (response.status === 502 && (await response.json()).cleanupPending === true) {
        onSaved("Photo hidden. Private file cleanup is pending. Open Cleanup to retry.");
        return;
      }
      if (!response.ok) throw new Error();
      onSaved(action === "approve"
        ? "Photo approved. You can remove it under Approved."
        : action === "reject" ? "Photo rejected." : "Photo removed.");
    } catch {
      setError("Couldn’t confirm the change. Close this review and refresh the list before trying again.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <a href={photoUrl(photo.id)} target="_blank" rel="noopener noreferrer" className="rounded-lg bg-muted">
        <Image unoptimized src={photoUrl(photo.id)} width={960} height={640}
          alt={`${photo.facilityName}, ${photo.angle} — open full size in a new tab`}
          onLoad={() => setImage("ready")} onError={() => setImage("failed")}
          className="h-[34dvh] w-full rounded-lg object-contain" />
      </a>
      {image === "failed" && <p role="alert">Photo unavailable. Approval is disabled.</p>}
      <div className="space-y-2 text-sm">
        <h3 className="font-medium">{pending ? "Approved photos at this pin" : "Other approved photos at this pin"}</h3>
        {refs.error || missing ? <p role="alert">Reference photos unavailable. You can still {pending ? "reject" : "remove"} this photo.</p> : !others ? (
          <p role="status">Loading references…</p>
        ) : others.length === 0 ? (
          <p className="text-muted-foreground">No other approved photos.</p>
        ) : (
          <div className="flex gap-3 overflow-x-auto pb-1">
            {others.map((item) => (
              <a key={item.id} href={photoUrl(item.id)} target="_blank" rel="noopener noreferrer"
                className="w-28 shrink-0 break-words text-xs underline underline-offset-2">
                <Image unoptimized loading="eager" src={photoUrl(item.id)} width={112} height={80} alt=""
                  onLoad={() => setLoaded(previous => new Set(previous).add(item.id))}
                  onError={() => setMissing(true)}
                  className="mb-1 h-20 w-full rounded bg-muted object-contain" />
                {item.angle}<span className="sr-only">, open full size in a new tab</span>
              </a>
            ))}
          </div>
        )}
      </div>
      <fieldset disabled={disabled} className="min-w-0 space-y-3 border-t pt-4 text-sm">
        <legend className="sr-only">Review decision</legend>
        {pending && (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <label className="flex items-start gap-2">
              <input type="checkbox" className="mt-0.5 size-4 accent-primary" checked={confirmed}
                disabled={!readyToReview}
                onChange={(event) => { setConfirmed(event.target.checked); setReason(""); }} />
              This photo is safe to publish and accurately shows this pin.
            </label>
            <Button size="sm" disabled={!canApprove} onClick={() => submit("approve")}>Approve</Button>
          </div>
        )}
        <div className="flex flex-wrap items-end gap-3">
          <label className="min-w-0 flex-1 space-y-1">
            <span className="block text-xs font-medium">{pending ? "Reason for rejection" : "Reason for removal"}</span>
            <select required value={reason} className="h-9 w-full rounded-md border border-input bg-background px-2"
              onChange={(event) => { setReason(event.target.value); setConfirmed(false); }}>
              <option value="">Choose a reason</option>
              {reasons.map((value) => <option key={value}>{value}</option>)}
            </select>
          </label>
          <Button variant="destructive" disabled={!reason} onClick={() => submit(destructive)}>
            {pending ? "Reject" : "Remove"}
          </Button>
        </div>
      </fieldset>
      {saving && <p role="status" className="text-sm">Saving decision…</p>}
      {error && <p role="alert" className="text-sm">{error}</p>}
    </>
  );
}

function PhotoQueue({ status, page, next, onSaved }: {
  status: Status; page: number; next: () => void; onSaved: (message: string) => void;
}) {
  const { photos, error } = usePhotos(`${adminUrl}?status=${status}&page=${page}`, queueSchema);
  if (error || !photos?.length) {
    return (
      <p role="status" className="px-4 py-3 text-muted-foreground">
        {error ?? (photos ? status === "cleanup" ? "No files awaiting cleanup." : `No ${status} photos.` : "Loading photos…")}
      </p>
    );
  }
  return (
    <>
    <ul className="max-h-64 divide-y overflow-y-auto">
      {photos.map((photo) => (
        <li key={photo.id}>{status === "cleanup"
          ? <RetryCleanup photo={photo} onSaved={onSaved} />
          : <ReviewDialog photo={photo} status={status} onSaved={onSaved} />}</li>
      ))}
    </ul>
    {photos.length === 30 && <Button variant="outline" size="sm" className="m-2" onClick={next}>Next 30</Button>}
    </>
  );
}

export function CampusPhotoReview() {
  const [page, setPage] = useState(0);
  const [status, setStatus] = useState<Status>("pending");
  const [revision, setRevision] = useState(0);
  const [notice, setNotice] = useState("");
  const refresh = useRef<HTMLButtonElement>(null);

  return (
    <section aria-labelledby="campus-photo-title" className="rounded-lg border bg-card text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3">
        <div>
          <h2 id="campus-photo-title" className="flex items-center gap-2 font-semibold">
            <Images aria-hidden className="size-4 text-primary" /> Campus photos
          </h2>
          <p className="mt-1 text-xs text-muted-foreground">
            Page {page + 1} · {status === "pending" ? "Oldest first" : "Newest first"}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Photo status">
          {(["pending", "approved", "cleanup"] as const).map((value) => (
            <Button key={value} size="sm" aria-pressed={status === value}
              variant={status === value ? "secondary" : "ghost"}
              onClick={() => { setStatus(value); setPage(0); setNotice(""); }}>
              {value === "pending" ? "Pending" : value === "approved" ? "Approved" : "Cleanup"}
            </Button>
          ))}
          <Button ref={refresh} size="sm" variant="ghost" aria-label="Refresh campus photos"
            onClick={() => { setRevision((n) => n + 1); setNotice(""); }}>
            <RefreshCw aria-hidden />
          </Button>
        </div>
      </div>
      <p role="status" className="bg-primary/5 px-4 py-2 font-medium empty:hidden">{notice}</p>
      {page > 0 && <Button variant="outline" className="m-2" size="sm" onClick={() => setPage(page - 1)}>Previous 30</Button>}
      <PhotoQueue key={`${status}-${revision}-${page}`} page={page} next={() => setPage(page + 1)} status={status} onSaved={(message) => {
        setNotice(message);
        setRevision((n) => n + 1);
        refresh.current?.focus();
      }} />
    </section>
  );
}
