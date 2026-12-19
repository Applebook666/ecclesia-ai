import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync,readdirSync} from "node:fs";
import {PGlite} from "@electric-sql/pglite";
import {receiptPath,receiptExtension,MAX_RECEIPT_BYTES,isReceiptName} from "../lib/expense-receipts.mjs";

const a="10000000-0000-0000-0000-000000000001",b="10000000-0000-0000-0000-000000000002";
const submitter="20000000-0000-0000-0000-000000000001",approver="20000000-0000-0000-0000-000000000002",outsider="20000000-0000-0000-0000-000000000003",staff="20000000-0000-0000-0000-000000000004",suspended="20000000-0000-0000-0000-000000000005";
const file="30000000-0000-0000-0000-000000000001.pdf",file2="30000000-0000-0000-0000-000000000002.png";
const migrations=new URL("../supabase/migrations/",import.meta.url);
const sqlFor=suffix=>readFileSync(new URL(readdirSync(migrations).find(name=>name.endsWith(suffix)),migrations),"utf8");

test("receipt paths accept only canonical UUIDs and supported extensions",()=>{
  assert.equal(receiptPath(a,b,file),a+"/"+b+"/"+file);
  assert.equal(receiptPath("not-uuid",b,file),null);
  assert.equal(receiptPath(a+"\n",b,file),null);
  for (const name of ["../"+file,"abc.pdf",file+"\n",file+".svg",file.replace(".pdf",".html"),file.replace(".pdf",".PDF")]) {
    assert.equal(isReceiptName(name),false);
    assert.equal(receiptPath(a,b,name),null);
  }
});
test("validates MIME, signature, size and unsupported file formats",()=>{
  const pdf=new Uint8Array([37,80,68,70,45,49,46,55]);
  const jpeg=new Uint8Array([255,216,255,224,0,16,74,70]);
  const png=new Uint8Array([137,80,78,71,13,10,26,10]);
  assert.equal(receiptExtension("application/pdf",8,pdf),"pdf");
  assert.equal(receiptExtension("image/jpeg",MAX_RECEIPT_BYTES,jpeg),"jpg");
  assert.equal(receiptExtension("image/png",8,png),"png");
  assert.equal(receiptExtension("application/pdf",8,png),null);
  assert.equal(receiptExtension("image/png",MAX_RECEIPT_BYTES+1,png),null);
  assert.equal(receiptExtension("image/png",0,png),null);
  assert.equal(receiptExtension("image/svg+xml",8,png),null);
  assert.equal(receiptExtension("application/pdf",8,new Uint8Array(2)),null);
});

test("receipt migration enforces tenant and status restrictions, even with broad storage policies",async t=>{
  const db=new PGlite();
  t.after(()=>db.close());
  // Faithful minimal auth/storage contracts; actual hosted Storage HTTP API is not emulated.
  await db.exec(`
    create role authenticated; create role anon;
    create schema auth; create schema private; create schema storage;
    create table auth.users(id uuid primary key);
    create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
    create table public.churches(id uuid primary key);
    create type public.church_role as enum ('owner','pastor','administrator','finance','staff','volunteer');
    create table public.church_memberships(church_id uuid,user_id uuid,role public.church_role,status text);
    create function private.has_church_role(target_church_id uuid,allowed_roles public.church_role[])
      returns boolean language sql stable security definer set search_path='' as $$
      select exists(select 1 from public.church_memberships m where m.church_id=target_church_id and m.user_id=(select auth.uid()) and m.status='active' and m.role=any(allowed_roles)) $$;
    grant usage on schema auth,private,storage to authenticated,anon;
    create table storage.buckets(id text primary key,name text not null,public boolean,file_size_limit bigint,allowed_mime_types text[]);
    create table storage.objects(id uuid default gen_random_uuid(),bucket_id text references storage.buckets(id),name text,unique(bucket_id,name));
    alter table storage.objects enable row level security;
    grant select,insert,update,delete on storage.objects to authenticated,anon;
    -- Deliberate adversarial baseline: broad permissions must not compromise receipt bucket.
    create policy broad_for_all on storage.objects for all to authenticated,anon using(true) with check(true);
    insert into storage.buckets values('other','other',true,null,null);
    insert into auth.users values('${submitter}'),('${approver}'),('${outsider}'),('${staff}'),('${suspended}');
    insert into public.churches values('${a}'),('${b}');
    insert into public.church_memberships values ('${a}','${submitter}','finance','active'),('${a}','${approver}','owner','active'),('${b}','${outsider}','owner','active'),('${a}','${staff}','staff','active'),('${a}','${suspended}','finance','suspended');
  `);
  await db.exec(sqlFor("_expense_management.sql"));
  await db.exec(sqlFor("_expense_receipts.sql"));
  const as=async(uid,role="authenticated")=>{await db.exec("reset role");await db.query("select set_config('request.jwt.claim.sub',$1,false)",[uid]);await db.exec("set role "+role)};
  const addExpense=async church=>(await db.query("insert into public.expenses(church_id,vendor,description,category,amount_cents,incurred_on) values($1,'Vendor','Paper','operations',1250,'2026-12-18') returning id",[church])).rows[0].id;
  const add=path=>db.query("insert into storage.objects(bucket_id,name) values('expense-receipts',$1) returning name",[path]);
  const visible=async()=>Number((await db.query("select count(*) n from storage.objects where bucket_id='expense-receipts'")).rows[0].n);
  await as(outsider);const expenseB=await addExpense(b);
  await as(submitter);const expense=await addExpense(a);
  const path=receiptPath(a,expense,file), second=receiptPath(a,expense,file2);
  await t.test("private bucket configured and valid pending receipt is readable",async()=>{
    await db.exec("reset role");
    const bucket=(await db.query("select public,file_size_limit,allowed_mime_types from storage.buckets where id='expense-receipts'")).rows[0];
    assert.equal(bucket.public,false);assert.equal(Number(bucket.file_size_limit),MAX_RECEIPT_BYTES);
    assert.deepEqual(bucket.allowed_mime_types,["application/pdf","image/jpeg","image/png"]);
    await as(submitter);
    await add(path);assert.equal(await visible(),1);
    await assert.rejects(add(path),{code:"23505"});
  });
  await t.test("malformed paths and mismatched expense/church cannot be written",async()=>{
    for(const value of [a+"/"+expenseB+"/"+file,b+"/"+expense+"/"+file,a+"/"+expense+"/../"+file,path+".html","broken",path+"\n"]) await assert.rejects(add(value),{code:"42501"});
  });
  await t.test("only original submitter can attach; other roles and tenants cannot access",async()=>{
    await as(approver);assert.equal(await visible(),1);await assert.rejects(add(second),{code:"42501"});
    for(const uid of [outsider,staff,suspended]){
      await as(uid);assert.equal(await visible(),0);await assert.rejects(add(second),{code:"42501"});
    }
    await as("","anon");assert.equal(await visible(),0);await assert.rejects(add(second),{code:"42501"});
  });
  await t.test("evidence cannot be overwritten, moved, or deleted by app users",async()=>{
    await as(submitter);
    assert.equal((await db.query("update storage.objects set name=$1 where name=$2 returning name",[second,path])).rows.length,0);
    assert.equal((await db.query("delete from storage.objects where name=$1 returning id",[path])).rows.length,0);
    await db.query("insert into storage.objects(bucket_id,name) values('other','ordinary')");
    await assert.rejects(db.query("update storage.objects set bucket_id='expense-receipts',name=$1 where name='ordinary'",[second]),{code:"42501"});
    assert.equal((await db.query("delete from storage.objects where name='ordinary' returning id")).rows.length,1);
  });
  await t.test("after approval existing receipts remain accessible but new uploads are denied",async()=>{
    await as(approver);await db.query("update public.expenses set status='approved' where id=$1",[expense]);
    await as(submitter);assert.equal(await visible(),1);await assert.rejects(add(second),{code:"42501"});
    await db.query("update public.expenses set status='paid',decision_note='Check' where id=$1",[expense]);
    assert.equal(await visible(),1);await assert.rejects(add(second),{code:"42501"});
  });
});
