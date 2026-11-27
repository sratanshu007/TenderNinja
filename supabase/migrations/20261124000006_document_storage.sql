-- Document vault ki files: private bucket "documents", path = <business_id>/<doc_type>-<time>.<ext>
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('documents', 'documents', false, 5242880, array['application/pdf','image/jpeg','image/png'])
on conflict (id) do nothing;

create policy docs_read on storage.objects for select to authenticated
  using (bucket_id = 'documents' and public.can_access_business(((storage.foldername(name))[1])::uuid));
create policy docs_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'documents' and public.can_access_business(((storage.foldername(name))[1])::uuid));
create policy docs_update on storage.objects for update to authenticated
  using (bucket_id = 'documents' and public.can_access_business(((storage.foldername(name))[1])::uuid));
create policy docs_delete on storage.objects for delete to authenticated
  using (bucket_id = 'documents' and public.can_access_business(((storage.foldername(name))[1])::uuid));
