import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync,readdirSync} from "node:fs";
import {PGlite} from "@electric-sql/pglite";

// Isolated Postgres/WASM integration test. The current repository does not
// contain all foundational migrations, so reproduce only the existing
// auth/church contract and the live has_church_role helper.
const migrations = new URL("../supabase/migrations/",import.meta.url);
const migration = readdirSync(migrations).find(name=>name.endsWith("_expense_management.sql"));
assert.ok(migration);
const sql = readFileSync(new URL(migration,migrations),"utf8");
const a="10000000-0000-0000-0000-000000000001",b="10000000-0000-0000-0000-000000000002";
const finance="20000000-0000-0000-0000-000000000001",owner="20000000-0000-0000-0000-000000000002",other="20000000-0000-0000-0000-000000000003",staff="20000000-0000-0000-0000-000000000004",suspended="20000000-0000-0000-0000-000000000005";
const insert = (church) => `insert into public.expenses(church_id,vendor,description,category,amount_cents,incurred_on) values('${church}','Vendor','Paper','operations',1250,'2026-12-14') returning id`;
test("expense migration executes and enforces financial lifecycle and isolation in PostgreSQL",async t=>{
  const db=new PGlite();
  t.after(()=>db.close());
  await db.exec(`
    create role authenticated; create role anon;
    create schema auth; create schema private;
    create table auth.users(id uuid primary key);
    create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
    create table public.churches(id uuid primary key);
    create type public.church_role as enum ('owner','pastor','administrator','finance','staff','volunteer');
    create table public.church_memberships(church_id uuid,user_id uuid,role public.church_role,status text);
    create function private.has_church_role(target_church_id uuid,allowed_roles public.church_role[])
      returns boolean language sql stable security definer set search_path='' as $$
      select exists(select 1 from public.church_memberships m where m.church_id=target_church_id and m.user_id=(select auth.uid()) and m.status='active' and m.role=any(allowed_roles)) $$;
    grant usage on schema auth,private to authenticated,anon;
    insert into auth.users values('${finance}'),('${owner}'),('${other}'),('${staff}'),('${suspended}');
    insert into public.churches values('${a}'),('${b}');
    insert into public.church_memberships values
      ('${a}','${finance}','finance','active'),('${a}','${owner}','owner','active'),
      ('${b}','${other}','owner','active'),('${a}','${staff}','staff','active'),('${a}','${suspended}','finance','suspended');
  `);
  await db.exec(sql);
  const as = async (uid,role="authenticated")=>{await db.exec("reset role");await db.query("select set_config('request.jwt.claim.sub',$1,false)",[uid]);await db.exec("set role "+role)};
  const count=async(table)=>Number((await db.query("select count(*) as n from public."+table)).rows[0].n);
  const update=(id,status,note=null)=>db.query("update public.expenses set status=$1,decision_note=$2 where id=$3 returning id",[status,note,id]);
  await as(finance);
  const id=(await db.query(insert(a))).rows[0].id;
  await t.test("recording creates pending expense and audit event",async()=>{
    assert.equal((await db.query("select status,created_by,amount_cents from public.expenses")).rows[0].status,"pending");
    assert.equal(await count("expense_events"),1);
    await assert.rejects(db.query(insert(b)),{code:"42501"});
    await assert.rejects(db.query("update public.expenses set amount_cents=1"),{code:"42501"});
    await assert.rejects(db.query("delete from public.expenses"),{code:"42501"});
    await assert.rejects(db.query("insert into public.expense_events(church_id,expense_id,actor_id,to_status) values($1,$2,$3,'paid')",[a,id,finance]),{code:"42501"});
    await assert.rejects(update(id,"approved"),{code:"42501"});
    await assert.rejects(update(id,"paid","payment"),{code:"23514"});
    assert.equal(await count("expense_events"),1);
  });
  await t.test("cross-tenant, staff, suspended and anonymous access is denied",async()=>{
    for(const uid of [other,staff,suspended]){
      await as(uid);
      assert.equal(await count("expenses"),0);
      assert.equal(await count("expense_events"),0);
      assert.equal((await update(id,"approved")).rows.length,0);
    }
    await as(staff);await assert.rejects(db.query(insert(a)),{code:"42501"});
    await as("","anon");await assert.rejects(db.query("select * from public.expenses"),{code:"42501"});
  });
  await t.test("independent approval and rejected reason; no self-approval",async()=>{
    await as(owner);
    const own=(await db.query(insert(a))).rows[0].id;
    await assert.rejects(update(own,"approved"),{code:"42501"});
    await assert.rejects(update(id,"rejected"," "),{code:"23514"});
    assert.equal((await update(id,"approved","Checked invoice")).rows.length,1);
    await assert.rejects(update(id,"approved"),{code:"23514"});
    assert.equal(await count("expense_events"),3);
  });
  await t.test("payment requires reference and produces immutable audit trail",async()=>{
    await as(finance);
    await assert.rejects(update(id,"paid"),{code:"23514"});
    await update(id,"paid","Check 123");
    await assert.rejects(update(id,"pending"),{code:"23514"});
    await assert.rejects(db.query("update public.expense_events set note='forged'"),{code:"42501"});
    const events=(await db.query("select to_status,actor_id,note from public.expense_events where expense_id=$1 order by created_at,id",[id])).rows;
    assert.deepEqual(events.map(e=>e.to_status),["pending","approved","paid"]);
    assert.deepEqual(events.map(e=>e.actor_id),[finance,owner,finance]);
    assert.equal(events[2].note,"Check 123");
  });
  await t.test("rejection is terminal; invalid amounts are rejected by database",async()=>{
    await as(finance);
    const rejected=(await db.query(insert(a))).rows[0].id;
    await assert.rejects(db.query(insert(a).replace(",1250,",",0,")),{code:"23514"});
    await as(owner);
    await update(rejected,"rejected","Duplicate invoice");
    await assert.rejects(update(rejected,"paid","Check"),{code:"23514"});
  });
});
