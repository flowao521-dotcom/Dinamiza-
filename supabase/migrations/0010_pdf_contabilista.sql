-- Dinamiza · Fase 10: PDF, partilha de documentos e contabilista externo

-- ===== 1. Dados de um documento (usados pelo PDF e pela página pública) =====
create or replace function document_payload(p_document_id uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare d documents; r jsonb;
begin
  select * into d from documents where id = p_document_id;
  if d.id is null then return null; end if;
  select jsonb_build_object(
    'document', jsonb_build_object('status', d.status, 'type', d.type, 'full_number', d.full_number,
      'issue_date', d.issue_date, 'due_date', d.due_date, 'reference', d.reference, 'subtotal', d.subtotal,
      'tax_total', d.tax_total, 'total', d.total, 'amount_paid', d.amount_paid, 'hash', d.hash),
    'customer', (select jsonb_build_object('name', c.name, 'nif', c.nif, 'address', c.address, 'phone', c.phone, 'email', c.email)
                 from customers c where c.id = d.customer_id),
    'company', (select jsonb_build_object('name', co.name, 'nif', co.nif, 'address', co.address, 'city', co.city,
                 'phone', co.phone, 'email', co.email, 'logo_url', co.logo_url, 'bank_name', co.bank_name,
                 'iban', co.iban, 'footer_note', co.footer_note) from companies co where co.id = d.company_id),
    'lines', coalesce((select jsonb_agg(jsonb_build_object('description', l.description, 'quantity', l.quantity,
                 'unit_price', l.unit_price, 'discount_pct', l.discount_pct, 'tax_rate', l.tax_rate, 'line_net', l.line_net)
                 order by l.position) from document_lines l where l.document_id = d.id), '[]'::jsonb)
  ) into r;
  return r;
end $$;
revoke execute on function document_payload(uuid) from public, anon, authenticated;

create or replace function get_document_data(p_document_id uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare cid uuid;
begin
  select company_id into cid from documents where id = p_document_id;
  if cid is null or not is_member(cid) then return null; end if;
  return document_payload(p_document_id);
end $$;

-- ===== 2. Links públicos de partilha =====
create table document_shares (
  token text primary key default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
  document_id uuid not null unique references documents(id) on delete cascade,
  company_id uuid not null references companies(id) on delete cascade,
  revoked boolean not null default false,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);
alter table document_shares enable row level security;
create policy shares_read on document_shares for select using (is_member(company_id));

create or replace function share_document(p_document_id uuid) returns text
language plpgsql security definer set search_path = public as $$
declare d documents; tk text;
begin
  select * into d from documents where id = p_document_id;
  if d.id is null then raise exception 'Documento não encontrado'; end if;
  if not can_write(d.company_id) then raise exception 'Sem permissão'; end if;
  if d.status <> 'emitido' then raise exception 'Só é possível partilhar documentos emitidos'; end if;
  insert into document_shares (document_id, company_id) values (d.id, d.company_id)
  on conflict (document_id) do update set revoked = false
  returning token into tk;
  insert into audit_log (company_id, action, entity, entity_id) values (d.company_id, 'documento_partilhado', 'documents', d.id);
  return tk;
end $$;

create or replace function get_shared_document(p_token text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare s document_shares;
begin
  select * into s from document_shares where token = p_token and not revoked;
  if s.token is null then return null; end if;
  return document_payload(s.document_id);
end $$;
grant execute on function get_shared_document(text) to anon, authenticated;

-- ===== 3. Contabilista externo =====
alter table company_members add column if not exists email text;
-- no máximo um contabilista por empresa
create unique index if not exists one_accountant_per_company on company_members (company_id) where role = 'contabilista';

create table company_invites (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null unique references companies(id) on delete cascade,
  email text not null,
  accepted_at timestamptz,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);
alter table company_invites enable row level security;
create policy invites_read on company_invites for select using (is_admin(company_id));

create or replace function invite_accountant(p_company_id uuid, p_email text) returns void
language plpgsql security definer set search_path = public as $$
declare v text := lower(trim(p_email));
begin
  if not is_admin(p_company_id) then raise exception 'Sem permissão'; end if;
  if v !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Email inválido'; end if;
  delete from company_members where company_id = p_company_id and role = 'contabilista';
  insert into company_invites (company_id, email) values (p_company_id, v)
  on conflict (company_id) do update set email = excluded.email, accepted_at = null, created_at = now();
  insert into audit_log (company_id, action, entity, detail)
  values (p_company_id, 'contabilista_convidado', 'company_invites', jsonb_build_object('email', v));
end $$;

create or replace function revoke_accountant(p_company_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_admin(p_company_id) then raise exception 'Sem permissão'; end if;
  delete from company_members where company_id = p_company_id and role = 'contabilista';
  delete from company_invites where company_id = p_company_id;
  insert into audit_log (company_id, action, entity) values (p_company_id, 'contabilista_removido', 'company_invites');
end $$;

-- Aceita os convites pendentes do email de quem está autenticado (só com email confirmado)
create or replace function accept_invites() returns int
language plpgsql security definer set search_path = public, auth as $$
declare v text; ok boolean; n int := 0;
begin
  v := lower(coalesce(auth.jwt() ->> 'email', ''));
  if auth.uid() is null or v = '' then return 0; end if;
  select (email_confirmed_at is not null) into ok from auth.users where id = auth.uid();
  if not coalesce(ok, false) then return 0; end if;
  insert into company_members (company_id, user_id, role, email)
  select i.company_id, auth.uid(), 'contabilista', i.email
  from company_invites i where lower(i.email) = v and i.accepted_at is null
  on conflict (company_id, user_id) do nothing;
  update company_invites set accepted_at = now() where lower(email) = v and accepted_at is null;
  get diagnostics n = row_count;
  return n;
end $$;

-- ===== 4. Pedidos do contabilista =====
create table accountant_requests (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references companies(id) on delete cascade,
  title text not null,
  description text,
  status text not null default 'aberto' check (status in ('aberto','respondido','fechado')),
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table request_files (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references accountant_requests(id) on delete cascade,
  company_id uuid not null references companies(id) on delete cascade,
  path text not null,
  filename text not null,
  size bigint,
  uploaded_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);
create index on accountant_requests (company_id, status);
create index on request_files (request_id);

alter table accountant_requests enable row level security;
alter table request_files enable row level security;
create policy req_read on accountant_requests for select using (is_member(company_id));
create policy req_insert on accountant_requests for insert with check (
  exists (select 1 from company_members m where m.company_id = accountant_requests.company_id
          and m.user_id = auth.uid() and m.role in ('contabilista','proprietario','administrador')));
create policy req_update on accountant_requests for update using (is_member(company_id)) with check (is_member(company_id));
create policy req_delete on accountant_requests for delete using (is_admin(company_id));
create policy rf_read on request_files for select using (is_member(company_id));
create policy rf_insert on request_files for insert with check (
  can_write(company_id) and exists (select 1 from accountant_requests r where r.id = request_id and r.company_id = request_files.company_id));
create policy rf_delete on request_files for delete using (can_write(company_id));

-- Armazenamento privado dos ficheiros (até 10 MB cada)
insert into storage.buckets (id, name, public, file_size_limit)
values ('pedidos', 'pedidos', false, 10485760) on conflict (id) do nothing;
drop policy if exists pedidos_read on storage.objects;
drop policy if exists pedidos_insert on storage.objects;
drop policy if exists pedidos_delete on storage.objects;
create policy pedidos_read on storage.objects for select to authenticated
  using (bucket_id = 'pedidos' and public.is_member(((storage.foldername(name))[1])::uuid));
create policy pedidos_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'pedidos' and public.can_write(((storage.foldername(name))[1])::uuid));
create policy pedidos_delete on storage.objects for delete to authenticated
  using (bucket_id = 'pedidos' and public.can_write(((storage.foldername(name))[1])::uuid));

-- ===== Permissões =====
grant select, insert, update, delete on accountant_requests, request_files to authenticated;
grant select on document_shares, company_invites to authenticated;
grant execute on function get_document_data(uuid), share_document(uuid), invite_accountant(uuid, text),
  revoke_accountant(uuid), accept_invites() to authenticated;
