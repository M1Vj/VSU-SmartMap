// Optional isolated PostgreSQL test. Set PGLITE_ROOT to a fixture package directory.
import {createRequire} from 'node:module'
import {resolve} from 'node:path'
const {PGlite}=createRequire(resolve(process.env.PGLITE_ROOT ?? '.', 'package.json'))('@electric-sql/pglite')
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
const db=new PGlite()
const q=s=>db.exec(s)
const pin='11111111-1111-4111-a111-111111111111', user='22222222-2222-4222-b222-222222222222', admin='33333333-3333-4333-8333-333333333333'
try{
 await q(`create schema storage;create schema auth;create role anon;create role authenticated;create role service_role bypassrls;
  create table auth.users (id uuid primary key);create table public.facilities (id uuid primary key);
  insert into auth.users values ('${user}'),('${admin}');insert into public.facilities values ('${pin}');
  create table storage.buckets(id text primary key,name text,public boolean,file_size_limit integer,allowed_mime_types text[]);
  create table storage.objects(bucket_id text);alter table storage.objects enable row level security;
  grant usage on schema storage to anon,authenticated;grant select on storage.objects to anon,authenticated;
  create policy existing on storage.objects for select to anon, authenticated using(true);
  insert into storage.objects values ('campus-photos'),('public-assets');`)
 await q(readFileSync(new URL('../supabase/migrations/20261212042708_campus_photos.sql',import.meta.url),'utf8'))
 for (const role of ['anon','authenticated']){
  await q('set role '+role)
  await assert.rejects(q('select * from public.campus_photos'), { code:'42501' })
  await assert.rejects(q('delete from public.campus_photos'), { code:'42501' })
  assert.deepEqual((await db.query('select * from storage.objects')).rows,[{bucket_id:'public-assets'}])
  await q('reset role')
 }
 const secondPin='44444444-4444-4444-b444-444444444444'
 await q(`insert into public.facilities values ('${secondPin}')`)
 await q('set role service_role')
 function submit(n,a='front',facility=pin){return q(`insert into public.campus_photos(id,facility_id,contributor,source,angle,fingerprint,consent_version) values (gen_random_uuid(),'${facility}','${user}','game','${a}',lpad('${n}',64,'0'),'campus-v1')`)}
 await submit(1);await assert.rejects(submit(2),{code:'23505'});await assert.rejects(submit(1,'back'),{code:'23505'})
 const decide=id=>q(`update public.campus_photos set status='approved',reviewed_at=now(),reviewed_by='${id}' where status='pending'`)
 await assert.rejects(decide(user),{code:'23514'})
 await decide(admin);await decide(admin)
 const points=async()=>Number((await db.query("select count(*)*10 as score from public.campus_photos where status='approved'")).rows[0].score)
 assert.equal(await points(),10)
 await assert.rejects(submit(2),{code:'23505'});await submit(2,'side');await decide(admin);assert.equal(await points(),20)
 await q("update public.campus_photos set status='rejected',reason='Duplicate' where angle='side'");assert.equal(await points(),10)
 await assert.rejects(submit(2,'back',secondPin),{code:'23505'})
 await assert.rejects(q("update public.campus_photos set cleanup_pending=true where status='approved'"),{code:'23514'})
 for(let i=3;i<=8;i++){
  if(i===4)await submit(3,'back',secondPin)
  else await submit(i,'back')
  if(i===4) await assert.rejects(submit(3,'entrance'),{code:'23505'})
  if(i===8)break
  await q(`update public.campus_photos set status='rejected',reviewed_at=now(),reviewed_by='${admin}',reason='Wrong pin' where status='pending'`)}
 await assert.rejects(submit(9,'entrance'),{code:'P0001'})
 await q('reset role')
 await q(`delete from public.facilities where id='${pin}'`)
 assert.equal(await points(),0)
 const retired=await db.query("select reason,cleanup_pending from public.campus_photos where facility_id is null and status='rejected'")
 assert.equal(retired.rows.length,7)
 assert.equal(retired.rows.filter(r=>r.reason==='Pin retired'&&r.cleanup_pending).length,2)
 assert.equal(retired.rows.filter(r=>r.reason==='Duplicate'&&!r.cleanup_pending).length,1)
 assert.equal((await db.query("select count(*)::int n from public.campus_photos where facility_id is not null")).rows[0].n,1)
 console.log('PASS pin deletion with pending, approved and rejected submissions, moderation history, revoked credit and cleanup isolation')
 console.log('PASS migration, two restricted roles, unrelated bucket preserved, duplicate bytes and views blocked, self-review blocked, repeat approval 10, second angle 20, removed 10, wrong-pin correction allowed, duplicate rejection retained, cleanup scoped, ninth upload blocked')
} catch(e){console.error(e.code,e.message);process.exitCode=1}finally{await db.close()}
