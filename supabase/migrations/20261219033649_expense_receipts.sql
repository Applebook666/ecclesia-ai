-- Private, append-only expense evidence. Depends on the expense management migration.
-- Storage is the source of truth for attachment metadata; no duplicated metadata records.
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values ('expense-receipts','expense-receipts',false,3145728,array['application/pdf','image/jpeg','image/png']);

-- Strict canonical path: church UUID / expense UUID / random UUID.extension.
-- Parse only after validation, and use invoker permissions so expenses RLS still applies.
create function private.can_access_expense_receipt(object_name text, upload_only boolean)
returns boolean language plpgsql stable security invoker set search_path='' as $$
declare tenant uuid; expense uuid;
begin
  if auth.uid() is null or object_name is null or char_length(object_name)<>114 or upload_only is null or
     object_name !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}[.](pdf|jpg|png)$' then
    return false;
  end if;
  tenant := split_part(object_name,'/',1)::uuid;
  expense := split_part(object_name,'/',2)::uuid;
  return exists (
    select 1 from public.expenses e
    where e.church_id=tenant and e.id=expense
      and private.has_church_role(e.church_id,array['owner','administrator','finance']::public.church_role[])
      and (not upload_only or (e.status='pending' and e.created_by=(select auth.uid())))
  );
end $$;
revoke all on function private.can_access_expense_receipt(text,boolean) from public,anon,authenticated;
grant execute on function private.can_access_expense_receipt(text,boolean) to authenticated;

create policy expense_receipts_read on storage.objects for select to authenticated
  using (bucket_id='expense-receipts' and private.can_access_expense_receipt(name,false));
create policy expense_receipts_upload on storage.objects for insert to authenticated
  with check (bucket_id='expense-receipts' and private.can_access_expense_receipt(name,true));

-- Restrictive guards also prevent a future broad permissive storage policy
-- from giving application users access to another church, or mutating evidence.
-- They leave existing buckets unaffected.
create policy expense_receipts_read_guard on storage.objects as restrictive for select to authenticated
  using (bucket_id<>'expense-receipts' or private.can_access_expense_receipt(name,false));
create policy expense_receipts_upload_guard on storage.objects as restrictive for insert to authenticated
  with check (bucket_id<>'expense-receipts' or private.can_access_expense_receipt(name,true));
create policy expense_receipts_no_update on storage.objects as restrictive for update to authenticated,anon
  using (bucket_id<>'expense-receipts') with check (bucket_id<>'expense-receipts');
create policy expense_receipts_no_delete on storage.objects as restrictive for delete to authenticated,anon
  using (bucket_id<>'expense-receipts');
create policy expense_receipts_no_anon_read on storage.objects as restrictive for select to anon
  using (bucket_id<>'expense-receipts');
create policy expense_receipts_no_anon_upload on storage.objects as restrictive for insert to anon
  with check (bucket_id<>'expense-receipts');
