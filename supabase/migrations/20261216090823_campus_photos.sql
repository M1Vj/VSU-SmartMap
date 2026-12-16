-- Only the authenticated Next.js endpoints mediate these records and objects.
-- No public URL is minted, even after approval. Revocation takes effect on next read.
-- Refuse to repurpose a bucket owned under another name/id, while safely updating a
-- pre-created campus-photos bucket to enforce private visibility and upload limits.
do $$
begin
  if exists (
    select 1 from storage.buckets
    where (id = 'campus-photos' and name is not null and name <> 'campus-photos')
       or (name = 'campus-photos' and id <> 'campus-photos')
  ) then
    raise exception 'Conflicting storage bucket for campus-photos'
      using errcode = '23505';
  end if;
end
$$;

insert into storage.buckets as b (id, name, public, file_size_limit, allowed_mime_types)
values ('campus-photos', 'campus-photos', false, 786432, array['image/webp'])
on conflict (id) do update set
  name = coalesce(b.name, excluded.name),
  public = false,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types
where b.name is null or b.name = excluded.name;

create policy campus_photo_private on storage.objects as restrictive
  for all to anon, authenticated
  using (bucket_id <> 'campus-photos') with check (bucket_id <> 'campus-photos');

create table public.campus_photos (
  id uuid primary key,
  facility_id uuid references public.facilities(id) on delete set null,
  contributor uuid references auth.users(id) on delete set null,
  source text not null check (source in ('map','game')),
  angle text not null check (angle in ('front','side','back','entrance')),
  fingerprint text not null check (fingerprint ~ '^[a-f0-9]{64}$'),
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  created_at timestamptz not null default now(),
  consent_version text not null check (consent_version = 'campus-v1'),
  cleanup_pending boolean not null default false check (not cleanup_pending or status = 'rejected'),
  reviewed_at timestamptz,
  reviewed_by uuid references auth.users(id) on delete set null,
  reason text check (reason in ('Wrong pin','Duplicate','Unclear view','Privacy concern','Unrelated content','Rights issue','Pin retired')),
  check (facility_id is not null or status = 'rejected'),
  check (reviewed_by is null or reviewed_by is distinct from contributor),
  check ((status = 'pending') = (reviewed_at is null)),
  check ((status = 'rejected') = (reason is not null))
);
alter table public.campus_photos enable row level security;
revoke all on public.campus_photos from public, anon, authenticated;
grant select, insert, update, delete on public.campus_photos to service_role;

-- A mistaken pin may be corrected. Keep blocking copies rejected for privacy or rights.
create unique index campus_photo_fingerprint on public.campus_photos (fingerprint)
  where reason is distinct from 'Wrong pin' and reason is distinct from 'Pin retired';

-- Count approved rows for rewards. A repeated request cannot credit twice.
create unique index campus_photo_view on public.campus_photos (contributor, facility_id, angle)
  where status in ('pending','approved');
create index campus_photo_gallery on public.campus_photos (facility_id, status, created_at desc);
create index campus_photo_inbox on public.campus_photos (status, created_at);
create index campus_photo_author on public.campus_photos (contributor, created_at);
create index campus_photo_reviewer on public.campus_photos (reviewed_by);

-- Retiring a pin hides its active images atomically. Keep the audit trail and
-- queue private files for removal, even when deletion happens outside Next.
create function public.retire_campus_photo() returns trigger language plpgsql
security invoker set search_path = '' as $retire$
begin
  new.status := 'rejected';
  new.reason := 'Pin retired';
  new.reviewed_at := now();
  new.reviewed_by := null;
  new.cleanup_pending := true;
  return new;
end;
$retire$;
revoke all on function public.retire_campus_photo() from public, anon, authenticated;
create trigger retire_campus_photo before update of facility_id on public.campus_photos
  for each row when (new.facility_id is null and old.status <> 'rejected')
  execute function public.retire_campus_photo();

-- Serialize per-account submissions across all IPs and concurrent requests.
create function public.check_campus_photo_limit() returns trigger language plpgsql
security invoker set search_path = '' as $$
begin
  if new.contributor is null then raise exception 'Missing account'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(new.contributor::text, 0));
  if (select count(*) from public.campus_photos
      where contributor = new.contributor and created_at > now() - interval '1 day') >= 8 then
    raise exception 'Daily photo limit' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
revoke all on function public.check_campus_photo_limit() from public, anon, authenticated;
create trigger campus_photo_submission_limit before insert on public.campus_photos
  for each row execute function public.check_campus_photo_limit();
