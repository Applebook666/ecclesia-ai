-- Expense register: USD cents, immutable expense details and a controlled approval lifecycle.
-- Requires the existing churches, church_role and private.has_church_role foundation.
create table public.expenses (
  id uuid primary key default gen_random_uuid(),
  church_id uuid not null references public.churches(id) on delete restrict,
  created_by uuid not null references auth.users(id) on delete restrict default auth.uid(),
  vendor text not null check (char_length(btrim(vendor)) between 1 and 120),
  description text not null check (char_length(btrim(description)) between 1 and 500),
  category text not null check (category in ('operations','facilities','ministry','outreach','staff','other')),
  amount_cents bigint not null check (amount_cents between 1 and 999999999999),
  incurred_on date not null check (incurred_on between date '0001-01-01' and date '9999-12-31'),
  reference text check (char_length(reference) <= 120),
  status text not null default 'pending' check (status in ('pending','approved','rejected','paid')),
  decision_note text check (char_length(decision_note) <= 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (church_id,id)
);
create index expenses_church_status_date_idx on public.expenses(church_id,status,incurred_on desc,id);
create index expenses_church_date_idx on public.expenses(church_id,incurred_on desc,id);
create index expenses_created_by_idx on public.expenses(created_by);

create table public.expense_events (
  id uuid primary key default gen_random_uuid(),
  church_id uuid not null,
  expense_id uuid not null,
  actor_id uuid not null references auth.users(id) on delete restrict,
  from_status text,
  to_status text not null,
  note text,
  created_at timestamptz not null default clock_timestamp(),
  foreign key (church_id,expense_id) references public.expenses(church_id,id) on delete restrict
);
create index expense_events_expense_idx on public.expense_events(church_id,expense_id,created_at,id);
create index expense_events_actor_idx on public.expense_events(actor_id);

alter table public.expenses enable row level security;
alter table public.expenses force row level security;
alter table public.expense_events enable row level security;
alter table public.expense_events force row level security;

create policy expense_read on public.expenses for select to authenticated
  using (private.has_church_role(church_id,array['owner','administrator','finance']::public.church_role[]));
create policy expense_record on public.expenses for insert to authenticated
  with check (private.has_church_role(church_id,array['owner','administrator','finance']::public.church_role[])
    and created_by=(select auth.uid()) and status='pending' and decision_note is null);
create policy expense_transition on public.expenses for update to authenticated
  using (private.has_church_role(church_id,array['owner','administrator','finance']::public.church_role[]))
  with check (private.has_church_role(church_id,array['owner','administrator','finance']::public.church_role[]));
create policy expense_event_read on public.expense_events for select to authenticated
  using (private.has_church_role(church_id,array['owner','administrator','finance']::public.church_role[]));

revoke all on public.expenses, public.expense_events from public, anon, authenticated;
grant select on public.expenses,public.expense_events to authenticated;
grant insert (church_id,vendor,description,category,amount_cents,incurred_on,reference) on public.expenses to authenticated;
grant update (status,decision_note) on public.expenses to authenticated;

-- Invoker trigger: no bypass of RLS; transition checks use live church membership.
create function private.guard_expense_transition() returns trigger
language plpgsql security invoker set search_path='' as $$
begin
  if auth.uid() is null then
    raise exception 'Authentication required' using errcode='42501';
  end if;
  if new.status is not distinct from old.status then
    raise exception 'Expense status must change' using errcode='23514';
  end if;
  if old.status='pending' and new.status in ('approved','rejected') then
    if old.created_by=auth.uid() or not private.has_church_role(old.church_id,array['owner','administrator']::public.church_role[]) then
      raise exception 'Independent owner or administrator approval required' using errcode='42501';
    end if;
  elsif old.status='approved' and new.status='paid' then
    if not private.has_church_role(old.church_id,array['owner','administrator','finance']::public.church_role[]) then
      raise exception 'Finance access required' using errcode='42501';
    end if;
  else
    raise exception 'Invalid expense status transition' using errcode='23514';
  end if;
  new.decision_note := nullif(btrim(new.decision_note),'');
  if new.status in ('rejected','paid') and new.decision_note is null then
    raise exception 'Rejection reason or payment reference required' using errcode='23514';
  end if;
  new.updated_at := now();
  return new;
end $$;
revoke all on function private.guard_expense_transition() from public,anon,authenticated;
create trigger guard_expense_transition before update on public.expenses
  for each row execute function private.guard_expense_transition();

-- Private, non-callable audit trigger: only records actual committed mutations.
create function private.audit_expense() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if auth.uid() is null then
    raise exception 'Authentication required' using errcode='42501';
  end if;
  insert into public.expense_events(church_id,expense_id,actor_id,from_status,to_status,note)
  values(new.church_id,new.id,auth.uid(),case when tg_op='INSERT' then null else old.status end,new.status,new.decision_note);
  return new;
end $$;
revoke all on function private.audit_expense() from public,anon,authenticated;
create trigger audit_expense after insert or update on public.expenses
  for each row execute function private.audit_expense();
