// Optional isolated PostgreSQL test. Set PGLITE_ROOT to a fixture package directory.
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'

const { PGlite } = createRequire(resolve(process.env.PGLITE_ROOT ?? '.', 'package.json'))('@electric-sql/pglite')
const migration = readFileSync(new URL('../supabase/migrations/20261216090823_campus_photos.sql', import.meta.url), 'utf8')
const pin = '11111111-1111-4111-a111-111111111111'
const user = '22222222-2222-4222-b222-222222222222'
const admin = '33333333-3333-4333-8333-333333333333'
const secondPin = '44444444-4444-4444-b444-444444444444'

async function withDb(fn) {
  const db = new PGlite()
  try {
    return await fn(db, s => db.exec(s))
  } finally {
    await db.close()
  }
}

async function seedFixture(q, { bucketsSql = '', extraPoliciesSql = '' } = {}) {
  await q(`create schema storage;create schema auth;create role anon;create role authenticated;create role service_role bypassrls;
    create table auth.users (id uuid primary key);create table public.facilities (id uuid primary key);
    insert into auth.users values ('${user}'),('${admin}');insert into public.facilities values ('${pin}');
    create table storage.buckets(id text primary key,name text,public boolean,file_size_limit integer,allowed_mime_types text[]);
    create unique index bname on storage.buckets(name);
    create table storage.objects(bucket_id text);alter table storage.objects enable row level security;
    grant usage on schema storage to anon,authenticated,service_role;
    grant select on storage.buckets to anon,authenticated,service_role;
    grant select,insert,update,delete on storage.objects to anon,authenticated,service_role;
    create policy existing on storage.objects for all to public using(true) with check(true);
    ${extraPoliciesSql}
    insert into storage.buckets (id,name,public,file_size_limit,allowed_mime_types)
      values ('public-assets','public-assets',true,10485760,array['image/jpeg']);
    ${bucketsSql}
    insert into storage.objects values ('campus-photos'),('public-assets');`)
}

async function assertBucketLimitsAndPrivacy(db, q) {
  const buckets = (await db.query(
    "select id,name,public,file_size_limit,allowed_mime_types from storage.buckets where id in ('campus-photos','public-assets') order by id",
  )).rows
  assert.equal(buckets.length, 2)
  const campus = buckets.find(b => b.id === 'campus-photos')
  assert.deepEqual(
    { ...campus, file_size_limit: Number(campus.file_size_limit) },
    { id: 'campus-photos', name: 'campus-photos', public: false, file_size_limit: 786432, allowed_mime_types: ['image/webp'] },
  )
  const other = buckets.find(b => b.id === 'public-assets')
  assert.deepEqual(
    { ...other, file_size_limit: Number(other.file_size_limit) },
    { id: 'public-assets', name: 'public-assets', public: true, file_size_limit: 10485760, allowed_mime_types: ['image/jpeg'] },
  )

  const policy = (await db.query(
    "select permissive,cmd from pg_policies where schemaname='storage' and tablename='objects' and policyname='campus_photo_private'",
  )).rows
  assert.deepEqual(policy, [{ permissive: 'RESTRICTIVE', cmd: 'ALL' }])

  for (const role of ['anon', 'authenticated']) {
    await q('set role ' + role)
    await assert.rejects(q('select * from public.campus_photos'), { code: '42501' })
    await assert.rejects(
      q(`insert into public.campus_photos(id,facility_id,contributor,source,angle,fingerprint,consent_version) values (gen_random_uuid(),'${pin}','${user}','game','front',lpad('99',64,'0'),'campus-v1')`),
      { code: '42501' },
    )
    await assert.rejects(q("update public.campus_photos set status='approved'"), { code: '42501' })
    await assert.rejects(q('delete from public.campus_photos'), { code: '42501' })
    assert.deepEqual((await db.query('select * from storage.objects')).rows, [{ bucket_id: 'public-assets' }])
    await assert.rejects(q("insert into storage.objects values ('campus-photos')"), { code: '42501' })
    await assert.rejects(q("update storage.objects set bucket_id='campus-photos' where bucket_id='public-assets'"), { code: '42501' })
    await q("delete from storage.objects where bucket_id='campus-photos'")
    await q('reset role')
  }

  await q('set role service_role')
  assert.deepEqual(
    (await db.query('select bucket_id from storage.objects order by bucket_id')).rows,
    [{ bucket_id: 'campus-photos' }, { bucket_id: 'public-assets' }],
  )
  await q('reset role')
}

try {
  // 1. Fresh install: creates private bucket with limits, enforces privacy, and validates full moderation workflow.
  await withDb(async (db, q) => {
    await seedFixture(q)
    await q(migration)
    await assertBucketLimitsAndPrivacy(db, q)

    await q(`insert into public.facilities values ('${secondPin}')`)
    await q('set role service_role')
    function submit(n, a = 'front', facility = pin) {
      return q(`insert into public.campus_photos(id,facility_id,contributor,source,angle,fingerprint,consent_version) values (gen_random_uuid(),'${facility}','${user}','game','${a}',lpad('${n}',64,'0'),'campus-v1')`)
    }
    await submit(1); await assert.rejects(submit(2), { code: '23505' }); await assert.rejects(submit(1, 'back'), { code: '23505' })
    const decide = id => q(`update public.campus_photos set status='approved',reviewed_at=now(),reviewed_by='${id}' where status='pending'`)
    await assert.rejects(decide(user), { code: '23514' })
    await decide(admin); await decide(admin)
    const approvedCount = async () => (await db.query("select count(*)::int n from public.campus_photos where status='approved'")).rows[0].n
    assert.equal(await approvedCount(), 1)
    await assert.rejects(submit(2), { code: '23505' }); await submit(2, 'side'); await decide(admin); assert.equal(await approvedCount(), 2)
    await q("update public.campus_photos set status='rejected',reason='Duplicate' where angle='side'"); assert.equal(await approvedCount(), 1)
    await assert.rejects(submit(2, 'back', secondPin), { code: '23505' })
    await assert.rejects(q("update public.campus_photos set cleanup_pending=true where status='approved'"), { code: '23514' })
    for (let i = 3; i <= 8; i++) {
      if (i === 4) await submit(3, 'back', secondPin)
      else await submit(i, 'back')
      if (i === 4) await assert.rejects(submit(3, 'entrance'), { code: '23505' })
      if (i === 8) break
      await q(`update public.campus_photos set status='rejected',reviewed_at=now(),reviewed_by='${admin}',reason='Wrong pin' where status='pending'`)
    }
    await assert.rejects(submit(9, 'entrance'), { code: 'P0001' })
    await q('reset role')
    await q(`delete from public.facilities where id='${pin}'`)
    assert.equal(await approvedCount(), 0)
    const retired = await db.query("select reason,cleanup_pending from public.campus_photos where facility_id is null and status='rejected'")
    assert.equal(retired.rows.length, 7)
    assert.equal(retired.rows.filter(r => r.reason === 'Pin retired' && r.cleanup_pending).length, 2)
    assert.equal(retired.rows.filter(r => r.reason === 'Duplicate' && !r.cleanup_pending).length, 1)
    assert.equal((await db.query('select count(*)::int n from public.campus_photos where facility_id is not null')).rows[0].n, 1)
  })

  // 2. Previously created same bucket (public + wider limits + permissive anon policy) is safely tightened on conflict(id).
  await withDb(async (db, q) => {
    await seedFixture(q, {
      bucketsSql: "insert into storage.buckets (id,name,public,file_size_limit,allowed_mime_types) values ('campus-photos','campus-photos',true,5242880,array['image/jpeg','image/png']);",
      extraPoliciesSql: "create policy legacy_campus_photos_public on storage.objects for all to anon, authenticated using(bucket_id='campus-photos') with check(bucket_id='campus-photos');",
    })
    await q(migration)
    await assertBucketLimitsAndPrivacy(db, q)
  })

  // 3. Previously created same bucket with null limits is safely updated without weakening privacy.
  await withDb(async (db, q) => {
    await seedFixture(q, {
      bucketsSql: "insert into storage.buckets (id,name,public,file_size_limit,allowed_mime_types) values ('campus-photos','campus-photos',false,null,null);",
    })
    await q(migration)
    await assertBucketLimitsAndPrivacy(db, q)
  })

  // 4. Another service's bucket (mismatched name for id or mismatched id for name) is never silently taken over.
  await withDb(async (db, q) => {
    await seedFixture(q, {
      bucketsSql: "insert into storage.buckets (id,name,public,file_size_limit,allowed_mime_types) values ('campus-photos','other-service',true,10485760,array['application/pdf']);",
    })
    await assert.rejects(q(migration), { code: '23505' })
    const row = (await db.query("select id,name,public,file_size_limit,allowed_mime_types from storage.buckets where id='campus-photos'")).rows[0]
    assert.deepEqual(
      { ...row, file_size_limit: Number(row.file_size_limit) },
      { id: 'campus-photos', name: 'other-service', public: true, file_size_limit: 10485760, allowed_mime_types: ['application/pdf'] },
    )
    assert.equal(
      (await db.query("select count(*)::int n from pg_policies where schemaname='storage' and tablename='objects' and policyname='campus_photo_private'")).rows[0].n,
      0,
    )
  })

  await withDb(async (db, q) => {
    await seedFixture(q, {
      bucketsSql: "insert into storage.buckets (id,name,public,file_size_limit,allowed_mime_types) values ('other-service','campus-photos',true,10485760,array['application/pdf']);",
    })
    await assert.rejects(q(migration), { code: '23505' })
    const rows = (await db.query("select id,name,public,file_size_limit,allowed_mime_types from storage.buckets where id in ('other-service','campus-photos') order by id")).rows
    assert.equal(rows.length, 1)
    assert.deepEqual(
      { ...rows[0], file_size_limit: Number(rows[0].file_size_limit) },
      { id: 'other-service', name: 'campus-photos', public: true, file_size_limit: 10485760, allowed_mime_types: ['application/pdf'] },
    )
  })

  console.log('PASS fresh install, pre-created bucket reconciliation, privacy with anon/authenticated denial, limits, and refusal to take over another service bucket')
  console.log('PASS pin deletion with pending, approved and rejected submissions, moderation history, hidden visibility and cleanup isolation')
  console.log('PASS migration, two restricted roles, unrelated bucket preserved, duplicate bytes and views blocked, self-review blocked, repeat approval idempotent, second angle approved, removed photo hidden, wrong-pin correction allowed, duplicate rejection retained, cleanup scoped, ninth upload blocked')
} catch (e) {
  console.error(e.code, e.message)
  process.exitCode = 1
}
