-- Dinamiza · Fase 5: configurações da empresa e logótipo
alter table companies
  add column if not exists city text,
  add column if not exists logo_url text,
  add column if not exists bank_name text,
  add column if not exists iban text,
  add column if not exists footer_note text;

-- Armazenamento dos logótipos (leitura pública, escrita só por administradores da empresa)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('logos', 'logos', true, 2097152, array['image/png','image/jpeg','image/webp'])
on conflict (id) do nothing;

drop policy if exists logos_read on storage.objects;
drop policy if exists logos_insert on storage.objects;
drop policy if exists logos_update on storage.objects;
drop policy if exists logos_delete on storage.objects;

create policy logos_read on storage.objects for select using (bucket_id = 'logos');
create policy logos_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'logos' and public.is_admin(((storage.foldername(name))[1])::uuid));
create policy logos_update on storage.objects for update to authenticated
  using (bucket_id = 'logos' and public.is_admin(((storage.foldername(name))[1])::uuid));
create policy logos_delete on storage.objects for delete to authenticated
  using (bucket_id = 'logos' and public.is_admin(((storage.foldername(name))[1])::uuid));
