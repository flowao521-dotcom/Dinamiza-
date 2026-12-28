-- Dinamiza · esquema completo da base de dados (migrações 0001 a 0012 juntas).
-- Para um projecto Supabase NOVO: cole este ficheiro todo no SQL Editor e clique em Run.
-- Se já tem o Dinamiza a funcionar, NÃO precisa dele: execute só a migração que lhe falta.

-- ================================================================
-- 0001_init.sql
-- ================================================================
-- Dinamiza · Fase 1: esquema base, segurança por empresa e emissão sequencial
create extension if not exists pgcrypto;

create type member_role as enum ('proprietario','administrador','vendedor','contabilista');
create type doc_type as enum ('orcamento','proforma','factura','factura_recibo','nota_credito','nota_debito','recibo','guia_remessa');
create type doc_status as enum ('rascunho','emitido','anulado');
create type item_kind as enum ('produto','servico');

create table companies (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  nif text not null,
  address text, phone text, email text,
  currency text not null default 'AOA',
  fiscal_configured boolean not null default false,
  created_at timestamptz not null default now()
);

create table company_members (
  company_id uuid not null references companies(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role member_role not null default 'vendedor',
  created_at timestamptz not null default now(),
  primary key (company_id, user_id)
);

-- Funções de apoio às políticas de segurança
create function is_member(cid uuid) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from company_members where company_id = cid and user_id = auth.uid());
$$;
create function can_write(cid uuid) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from company_members
    where company_id = cid and user_id = auth.uid() and role in ('proprietario','administrador','vendedor'));
$$;
create function is_admin(cid uuid) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from company_members
    where company_id = cid and user_id = auth.uid() and role in ('proprietario','administrador'));
$$;

create table customers (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references companies(id) on delete cascade,
  name text not null,
  nif text not null default '999999999',
  is_final_consumer boolean not null default false,
  address text, phone text, email text,
  created_at timestamptz not null default now(),
  unique (company_id, nif, name)
);

create table products (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references companies(id) on delete cascade,
  name text not null,
  kind item_kind not null default 'servico',
  code text,
  price numeric(14,2) not null check (price >= 0),   -- preço sem IVA
  cost numeric(14,2),
  tax_rate numeric(5,2) not null default 14,          -- IVA (%)
  stock numeric(14,3),
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table document_series (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references companies(id) on delete cascade,
  type doc_type not null,
  year int not null,
  prefix text not null,
  next_number int not null default 1,
  unique (company_id, type, year)
);

create table documents (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references companies(id) on delete cascade,
  customer_id uuid not null references customers(id),
  type doc_type not null,
  status doc_status not null default 'rascunho',
  series_id uuid references document_series(id),
  number int,
  full_number text,                    -- ex.: FT 2026/15
  reference text,
  issue_date date not null default current_date,
  due_date date,
  subtotal numeric(14,2) not null default 0,
  tax_total numeric(14,2) not null default 0,
  total numeric(14,2) not null default 0,
  amount_paid numeric(14,2) not null default 0,
  related_document_id uuid references documents(id),  -- nota de crédito -> factura original
  hash text, previous_hash text,       -- cadeia de integridade
  emitted_at timestamptz,
  created_by uuid references auth.users(id) default auth.uid(),
  created_at timestamptz not null default now(),
  unique (series_id, number)
);

create table document_lines (
  id uuid primary key default gen_random_uuid(),
  document_id uuid not null references documents(id) on delete cascade,
  product_id uuid references products(id),
  description text not null,
  quantity numeric(14,3) not null check (quantity > 0),
  unit_price numeric(14,2) not null,
  discount_pct numeric(5,2) not null default 0,
  tax_rate numeric(5,2) not null default 14,
  line_net numeric(14,2) generated always as (round(quantity * unit_price * (1 - discount_pct/100), 2)) stored,
  line_tax numeric(14,2) generated always as (round(quantity * unit_price * (1 - discount_pct/100) * tax_rate/100, 2)) stored
);

create table payments (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references companies(id) on delete cascade,
  document_id uuid references documents(id),
  amount numeric(14,2) not null check (amount > 0),
  method text not null default 'numerario',  -- numerario, transferencia, multicaixa, referencia
  paid_at date not null default current_date,
  created_at timestamptz not null default now()
);

create table cash_transactions (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references companies(id) on delete cascade,
  direction text not null check (direction in ('entrada','saida')),
  category text, description text,
  amount numeric(14,2) not null check (amount > 0),
  occurred_on date not null default current_date,
  created_at timestamptz not null default now()
);

create table audit_log (
  id bigint generated always as identity primary key,
  company_id uuid references companies(id) on delete cascade,
  user_id uuid default auth.uid(),
  action text not null,
  entity text, entity_id uuid, detail jsonb,
  created_at timestamptz not null default now()
);

create index on documents (company_id, issue_date desc);
create index on document_lines (document_id);
create index on customers (company_id);
create index on products (company_id);

-- Documentos emitidos não se alteram nem se apagam (corrige-se com nota de crédito)
create function guard_emitted() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' and old.status <> 'rascunho' then
    raise exception 'Documentos emitidos não podem ser apagados. Emita uma nota de crédito.';
  end if;
  if tg_op = 'UPDATE' and old.status = 'emitido' then
    if new.status = 'anulado' or (new.amount_paid is distinct from old.amount_paid
       and to_jsonb(new) - 'amount_paid' = to_jsonb(old) - 'amount_paid') then
      return new;
    end if;
    raise exception 'Documento emitido: alterações não permitidas.';
  end if;
  return coalesce(new, old);
end $$;
create trigger documents_guard before update or delete on documents
  for each row execute function guard_emitted();

create function guard_lines() returns trigger language plpgsql as $$
declare st doc_status;
begin
  select status into st from documents where id = coalesce(new.document_id, old.document_id);
  if st is distinct from 'rascunho' then
    raise exception 'As linhas de um documento emitido não podem ser alteradas.';
  end if;
  return coalesce(new, old);
end $$;
create trigger lines_guard before insert or update or delete on document_lines
  for each row execute function guard_lines();

-- Criar empresa: dono, séries do ano e Consumidor Final
create function create_company(p_name text, p_nif text) returns uuid
language plpgsql security definer set search_path = public as $$
declare cid uuid; t doc_type;
  prefixes jsonb := '{"orcamento":"OR","proforma":"PP","factura":"FT","factura_recibo":"FR","nota_credito":"NC","nota_debito":"ND","recibo":"RC","guia_remessa":"GR"}';
begin
  if auth.uid() is null then raise exception 'Sessão necessária'; end if;
  insert into companies (name, nif) values (p_name, p_nif) returning id into cid;
  insert into company_members values (cid, auth.uid(), 'proprietario');
  foreach t in array enum_range(null::doc_type) loop
    insert into document_series (company_id, type, year, prefix)
    values (cid, t, extract(year from current_date)::int, prefixes ->> t::text);
  end loop;
  insert into customers (company_id, name, nif, is_final_consumer)
  values (cid, 'Consumidor Final', '999999999', true);
  insert into audit_log (company_id, action, entity, entity_id) values (cid, 'empresa_criada', 'companies', cid);
  return cid;
end $$;

-- Emitir: numeração sequencial sem falhas, totais e hash encadeado
-- NOTA: o hash SHA-256 é provisório. A assinatura RSA exigida pela AGT será feita no servidor (Fase 3).
create function emit_document(p_document_id uuid) returns documents
language plpgsql security definer set search_path = public as $$
declare d documents; s document_series; prev text; sub numeric; tax numeric;
begin
  select * into d from documents where id = p_document_id for update;
  if d.id is null then raise exception 'Documento não encontrado'; end if;
  if not can_write(d.company_id) then raise exception 'Sem permissão'; end if;
  if d.status <> 'rascunho' then raise exception 'Documento já emitido'; end if;
  if not exists (select 1 from document_lines where document_id = d.id) then
    raise exception 'Adicione pelo menos uma linha antes de emitir';
  end if;

  select * into s from document_series
   where company_id = d.company_id and type = d.type
     and year = extract(year from d.issue_date)::int for update;
  if s.id is null then raise exception 'Série não configurada para este tipo e ano'; end if;

  select coalesce(sum(line_net),0), coalesce(sum(line_tax),0) into sub, tax
    from document_lines where document_id = d.id;
  select hash into prev from documents
   where series_id = s.id and status <> 'rascunho' order by number desc limit 1;

  update document_series set next_number = next_number + 1 where id = s.id;

  update documents set
    status = 'emitido', series_id = s.id, number = s.next_number,
    full_number = s.prefix || ' ' || s.year || '/' || s.next_number,
    subtotal = sub, tax_total = tax, total = sub + tax,
    previous_hash = prev, emitted_at = now(),
    hash = encode(digest(coalesce(prev,'') || d.issue_date::text || now()::text
                         || (sub+tax)::text || s.next_number::text, 'sha256'), 'hex')
  where id = d.id returning * into d;

  insert into audit_log (company_id, action, entity, entity_id, detail)
  values (d.company_id, 'documento_emitido', 'documents', d.id, jsonb_build_object('numero', d.full_number));
  return d;
end $$;

-- Segurança por empresa (RLS)
alter table companies enable row level security;
alter table company_members enable row level security;
alter table customers enable row level security;
alter table products enable row level security;
alter table document_series enable row level security;
alter table documents enable row level security;
alter table document_lines enable row level security;
alter table payments enable row level security;
alter table cash_transactions enable row level security;
alter table audit_log enable row level security;

create policy companies_read on companies for select using (is_member(id));
create policy companies_update on companies for update using (is_admin(id));
create policy members_read on company_members for select using (is_member(company_id));
create policy members_admin on company_members for all using (is_admin(company_id)) with check (is_admin(company_id));

create policy customers_read on customers for select using (is_member(company_id));
create policy customers_write on customers for all using (can_write(company_id)) with check (can_write(company_id));
create policy products_read on products for select using (is_member(company_id));
create policy products_write on products for all using (can_write(company_id)) with check (can_write(company_id));
create policy series_read on document_series for select using (is_member(company_id));
create policy series_admin on document_series for all using (is_admin(company_id)) with check (is_admin(company_id));
create policy documents_read on documents for select using (is_member(company_id));
create policy documents_write on documents for all using (can_write(company_id)) with check (can_write(company_id));
create policy lines_read on document_lines for select
  using (exists (select 1 from documents d where d.id = document_id and is_member(d.company_id)));
create policy lines_write on document_lines for all
  using (exists (select 1 from documents d where d.id = document_id and can_write(d.company_id)))
  with check (exists (select 1 from documents d where d.id = document_id and can_write(d.company_id)));
create policy payments_read on payments for select using (is_member(company_id));
create policy payments_write on payments for all using (can_write(company_id)) with check (can_write(company_id));
create policy cash_read on cash_transactions for select using (is_member(company_id));
create policy cash_write on cash_transactions for all using (can_write(company_id)) with check (can_write(company_id));
create policy audit_read on audit_log for select using (is_admin(company_id));

-- ================================================================
-- 0002_fase3.sql
-- ================================================================
-- Dinamiza · Fase 3: ordem das linhas, apagar rascunhos e permissões

alter table document_lines add column if not exists position int not null default 0;

-- Permite apagar um rascunho (as linhas são removidas em cascata)
create or replace function guard_lines() returns trigger language plpgsql as $$
declare st doc_status; did uuid := coalesce(new.document_id, old.document_id);
begin
  select status into st from documents where id = did;
  if st is null then return coalesce(new, old); end if;  -- documento a ser apagado em cascata
  if st <> 'rascunho' then
    raise exception 'As linhas de um documento emitido não podem ser alteradas.';
  end if;
  return coalesce(new, old);
end $$;

-- Permissões (idempotente)
grant usage on schema public to authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant usage, select on all sequences in schema public to authenticated;
grant execute on all functions in schema public to authenticated;

-- ================================================================
-- 0003_fix_digest.sql
-- ================================================================
-- Dinamiza: no Supabase a extensão pgcrypto vive no schema "extensions".
-- Recria emit_document para que encontre a função digest().
create extension if not exists pgcrypto with schema extensions;

create or replace function emit_document(p_document_id uuid) returns documents
language plpgsql security definer set search_path = public, extensions as $$
declare d documents; s document_series; prev text; sub numeric; tax numeric;
begin
  select * into d from documents where id = p_document_id for update;
  if d.id is null then raise exception 'Documento não encontrado'; end if;
  if not can_write(d.company_id) then raise exception 'Sem permissão'; end if;
  if d.status <> 'rascunho' then raise exception 'Documento já emitido'; end if;
  if not exists (select 1 from document_lines where document_id = d.id) then
    raise exception 'Adicione pelo menos uma linha antes de emitir';
  end if;

  select * into s from document_series
   where company_id = d.company_id and type = d.type
     and year = extract(year from d.issue_date)::int for update;
  if s.id is null then raise exception 'Série não configurada para este tipo e ano'; end if;

  select coalesce(sum(line_net),0), coalesce(sum(line_tax),0) into sub, tax
    from document_lines where document_id = d.id;
  select hash into prev from documents
   where series_id = s.id and status <> 'rascunho' order by number desc limit 1;

  update document_series set next_number = next_number + 1 where id = s.id;

  update documents set
    status = 'emitido', series_id = s.id, number = s.next_number,
    full_number = s.prefix || ' ' || s.year || '/' || s.next_number,
    subtotal = sub, tax_total = tax, total = sub + tax,
    previous_hash = prev, emitted_at = now(),
    hash = encode(digest(coalesce(prev,'') || d.issue_date::text || now()::text
                         || (sub+tax)::text || s.next_number::text, 'sha256'), 'hex')
  where id = d.id returning * into d;

  insert into audit_log (company_id, action, entity, entity_id, detail)
  values (d.company_id, 'documento_emitido', 'documents', d.id, jsonb_build_object('numero', d.full_number));
  return d;
end $$;

-- ================================================================
-- 0004_pagamentos.sql
-- ================================================================
-- Dinamiza · Fase 4: pagamentos, contas a receber e fluxo de caixa

alter table cash_transactions
  add column if not exists document_id uuid references documents(id),
  add column if not exists payment_id uuid references payments(id);

-- Pagamentos só se registam através da função (mantém totais e caixa coerentes)
drop policy if exists payments_write on payments;

-- Movimentos de caixa criados por pagamentos não se editam à mão
drop policy if exists cash_write on cash_transactions;
create policy cash_insert on cash_transactions for insert
  with check (can_write(company_id) and document_id is null);
create policy cash_update on cash_transactions for update
  using (can_write(company_id) and document_id is null)
  with check (can_write(company_id) and document_id is null);
create policy cash_delete on cash_transactions for delete
  using (can_write(company_id) and document_id is null);

create or replace function register_payment(p_document_id uuid, p_amount numeric, p_method text, p_date date)
returns payments language plpgsql security definer set search_path = public, extensions as $$
declare d documents; pay payments; falta numeric;
begin
  select * into d from documents where id = p_document_id for update;
  if d.id is null then raise exception 'Documento não encontrado'; end if;
  if not can_write(d.company_id) then raise exception 'Sem permissão'; end if;
  if d.status <> 'emitido' then raise exception 'Só é possível registar pagamentos em documentos emitidos'; end if;
  if d.type not in ('factura','factura_recibo','nota_debito') then
    raise exception 'Este tipo de documento não recebe pagamentos';
  end if;
  if p_amount is null or p_amount <= 0 then raise exception 'Indique um valor válido'; end if;
  falta := d.total - d.amount_paid;
  if p_amount > falta then
    raise exception 'O valor excede o que falta receber (% Kz)', falta;
  end if;

  insert into payments (company_id, document_id, amount, method, paid_at)
  values (d.company_id, d.id, p_amount, p_method, coalesce(p_date, current_date))
  returning * into pay;

  update documents set amount_paid = amount_paid + p_amount where id = d.id;

  insert into cash_transactions (company_id, direction, category, description, amount, occurred_on, document_id, payment_id)
  values (d.company_id, 'entrada', 'Vendas', 'Recebimento ' || d.full_number, p_amount, coalesce(p_date, current_date), d.id, pay.id);

  insert into audit_log (company_id, action, entity, entity_id, detail)
  values (d.company_id, 'pagamento_registado', 'documents', d.id,
          jsonb_build_object('valor', p_amount, 'metodo', p_method));
  return pay;
end $$;

grant execute on function register_payment(uuid, numeric, text, date) to authenticated;

-- ================================================================
-- 0005_configuracoes.sql
-- ================================================================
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

-- ================================================================
-- 0006_venda_rapida.sql
-- ================================================================
-- Dinamiza · Fase 6: venda rápida (POS) e séries criadas automaticamente a cada ano

create or replace function series_prefix(t doc_type) returns text language sql immutable as $$
  select case t
    when 'orcamento' then 'OR' when 'proforma' then 'PP' when 'factura' then 'FT'
    when 'factura_recibo' then 'FR' when 'nota_credito' then 'NC' when 'nota_debito' then 'ND'
    when 'recibo' then 'RC' when 'guia_remessa' then 'GR' end;
$$;

-- emit_document: se não existir série para o ano, cria-a (evita falhar a 1 de Janeiro)
create or replace function emit_document(p_document_id uuid) returns documents
language plpgsql security definer set search_path = public, extensions as $$
declare d documents; s document_series; prev text; sub numeric; tax numeric; yr int;
begin
  select * into d from documents where id = p_document_id for update;
  if d.id is null then raise exception 'Documento não encontrado'; end if;
  if not can_write(d.company_id) then raise exception 'Sem permissão'; end if;
  if d.status <> 'rascunho' then raise exception 'Documento já emitido'; end if;
  if not exists (select 1 from document_lines where document_id = d.id) then
    raise exception 'Adicione pelo menos uma linha antes de emitir';
  end if;

  yr := extract(year from d.issue_date)::int;
  insert into document_series (company_id, type, year, prefix)
  values (d.company_id, d.type, yr, series_prefix(d.type))
  on conflict (company_id, type, year) do nothing;

  select * into s from document_series
   where company_id = d.company_id and type = d.type and year = yr for update;

  select coalesce(sum(line_net),0), coalesce(sum(line_tax),0) into sub, tax
    from document_lines where document_id = d.id;
  select hash into prev from documents
   where series_id = s.id and status <> 'rascunho' order by number desc limit 1;

  update document_series set next_number = next_number + 1 where id = s.id;

  update documents set
    status = 'emitido', series_id = s.id, number = s.next_number,
    full_number = s.prefix || ' ' || s.year || '/' || s.next_number,
    subtotal = sub, tax_total = tax, total = sub + tax,
    previous_hash = prev, emitted_at = now(),
    hash = encode(digest(coalesce(prev,'') || d.issue_date::text || now()::text
                         || (sub+tax)::text || s.next_number::text, 'sha256'), 'hex')
  where id = d.id returning * into d;

  insert into audit_log (company_id, action, entity, entity_id, detail)
  values (d.company_id, 'documento_emitido', 'documents', d.id, jsonb_build_object('numero', d.full_number));
  return d;
end $$;

-- Venda rápida: cria, emite e recebe uma factura-recibo numa só operação.
-- Preços e IVA vêm sempre da base de dados, nunca do navegador.
create or replace function pos_sale(p_company_id uuid, p_customer_id uuid, p_method text, p_items jsonb)
returns documents language plpgsql security definer set search_path = public, extensions as $$
declare d documents; n_req int; n_ins int;
begin
  if not can_write(p_company_id) then raise exception 'Sem permissão'; end if;
  if not exists (select 1 from customers where id = p_customer_id and company_id = p_company_id) then
    raise exception 'Cliente inválido';
  end if;
  n_req := coalesce(jsonb_array_length(p_items), 0);
  if n_req = 0 then raise exception 'O carrinho está vazio'; end if;

  insert into documents (company_id, customer_id, type, issue_date)
  values (p_company_id, p_customer_id, 'factura_recibo', current_date)
  returning * into d;

  insert into document_lines (document_id, product_id, description, quantity, unit_price, discount_pct, tax_rate, position)
  select d.id, p.id, p.name, (e.item->>'quantity')::numeric, p.price, 0, p.tax_rate, e.ord::int
  from jsonb_array_elements(p_items) with ordinality as e(item, ord)
  join products p on p.id = (e.item->>'product_id')::uuid and p.company_id = p_company_id and p.active;
  get diagnostics n_ins = row_count;
  if n_ins <> n_req then raise exception 'Há produtos inválidos no carrinho'; end if;

  select * into d from emit_document(d.id);
  perform register_payment(d.id, d.total, p_method, current_date);
  select * into d from documents where id = d.id;
  return d;
end $$;

grant execute on function pos_sale(uuid, uuid, text, jsonb) to authenticated;
grant execute on function emit_document(uuid) to authenticated;

-- ================================================================
-- 0007_a_pagar.sql
-- ================================================================
-- Dinamiza · Fase 7: fornecedores e contas a pagar

create table suppliers (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references companies(id) on delete cascade,
  name text not null,
  nif text, phone text, email text, address text,
  created_at timestamptz not null default now(),
  unique (company_id, name)
);

create table payables (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references companies(id) on delete cascade,
  supplier_id uuid not null references suppliers(id),
  reference text,
  description text,
  category text,
  issue_date date not null default current_date,
  due_date date,
  amount numeric(14,2) not null check (amount > 0),   -- total com IVA
  amount_paid numeric(14,2) not null default 0,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);

create table payable_payments (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references companies(id) on delete cascade,
  payable_id uuid not null references payables(id),
  amount numeric(14,2) not null check (amount > 0),
  method text not null default 'transferencia',
  paid_at date not null default current_date,
  created_at timestamptz not null default now()
);

alter table cash_transactions add column if not exists payable_id uuid references payables(id);

create index on payables (company_id, due_date);
create index on payable_payments (payable_id);
create index on suppliers (company_id);

alter table suppliers enable row level security;
alter table payables enable row level security;
alter table payable_payments enable row level security;

create policy suppliers_read on suppliers for select using (is_member(company_id));
create policy suppliers_write on suppliers for all using (can_write(company_id)) with check (can_write(company_id));
create policy payables_read on payables for select using (is_member(company_id));
create policy payables_insert on payables for insert with check (can_write(company_id) and amount_paid = 0);
create policy payables_delete on payables for delete using (can_write(company_id));
create policy payable_payments_read on payable_payments for select using (is_member(company_id));

-- Movimentos de caixa criados por pagamentos (a clientes ou a fornecedores) não se editam à mão
drop policy if exists cash_insert on cash_transactions;
drop policy if exists cash_update on cash_transactions;
drop policy if exists cash_delete on cash_transactions;
create policy cash_insert on cash_transactions for insert
  with check (can_write(company_id) and document_id is null and payable_id is null);
create policy cash_update on cash_transactions for update
  using (can_write(company_id) and document_id is null and payable_id is null)
  with check (can_write(company_id) and document_id is null and payable_id is null);
create policy cash_delete on cash_transactions for delete
  using (can_write(company_id) and document_id is null and payable_id is null);

create or replace function pay_payable(p_payable_id uuid, p_amount numeric, p_method text, p_date date)
returns payable_payments language plpgsql security definer set search_path = public, extensions as $$
declare p payables; pay payable_payments; falta numeric; sup text;
begin
  select * into p from payables where id = p_payable_id for update;
  if p.id is null then raise exception 'Conta a pagar não encontrada'; end if;
  if not can_write(p.company_id) then raise exception 'Sem permissão'; end if;
  if p_amount is null or p_amount <= 0 then raise exception 'Indique um valor válido'; end if;
  falta := p.amount - p.amount_paid;
  if p_amount > falta then raise exception 'O valor excede o que falta pagar (% Kz)', falta; end if;

  insert into payable_payments (company_id, payable_id, amount, method, paid_at)
  values (p.company_id, p.id, p_amount, p_method, coalesce(p_date, current_date))
  returning * into pay;

  update payables set amount_paid = amount_paid + p_amount where id = p.id;

  select name into sup from suppliers where id = p.supplier_id;
  insert into cash_transactions (company_id, direction, category, description, amount, occurred_on, payable_id)
  values (p.company_id, 'saida', coalesce(p.category, 'Fornecedores'),
          'Pagamento a ' || sup || coalesce(' · ' || p.reference, ''),
          p_amount, coalesce(p_date, current_date), p.id);

  insert into audit_log (company_id, action, entity, entity_id, detail)
  values (p.company_id, 'pagamento_fornecedor', 'payables', p.id,
          jsonb_build_object('valor', p_amount, 'metodo', p_method));
  return pay;
end $$;

grant select, insert, update, delete on suppliers, payables, payable_payments to authenticated;
grant execute on function pay_payable(uuid, numeric, text, date) to authenticated;

-- ================================================================
-- 0008_avencas.sql
-- ================================================================
-- Dinamiza · Fase 8: avenças (facturação recorrente). Só geram rascunhos.

create table recurring_templates (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references companies(id) on delete cascade,
  customer_id uuid not null references customers(id),
  name text not null,
  doc_type doc_type not null default 'factura' check (doc_type in ('factura','proforma')),
  frequency text not null check (frequency in ('mensal','trimestral','semestral','anual')),
  next_run date not null,
  end_date date,
  due_days int not null default 30 check (due_days between 0 and 365),
  reference text,
  active boolean not null default true,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);

create table recurring_template_lines (
  id uuid primary key default gen_random_uuid(),
  template_id uuid not null references recurring_templates(id) on delete cascade,
  product_id uuid references products(id),
  description text not null,
  quantity numeric(14,3) not null check (quantity > 0),
  unit_price numeric(14,2) not null,
  discount_pct numeric(5,2) not null default 0,
  tax_rate numeric(5,2) not null default 14,
  position int not null default 0
);

alter table documents
  add column if not exists recurring_template_id uuid references recurring_templates(id) on delete set null,
  add column if not exists recurring_period date;
-- impede gerar duas vezes o mesmo período
create unique index if not exists documents_recurring_unique on documents (recurring_template_id, recurring_period);

alter table recurring_templates enable row level security;
alter table recurring_template_lines enable row level security;
create policy rec_read on recurring_templates for select using (is_member(company_id));
create policy rec_write on recurring_templates for all using (can_write(company_id)) with check (can_write(company_id));
create policy recl_read on recurring_template_lines for select
  using (exists (select 1 from recurring_templates t where t.id = template_id and is_member(t.company_id)));
create policy recl_write on recurring_template_lines for all
  using (exists (select 1 from recurring_templates t where t.id = template_id and can_write(t.company_id)))
  with check (exists (select 1 from recurring_templates t where t.id = template_id and can_write(t.company_id)));

create or replace function advance_date(d date, f text) returns date language sql immutable as $$
  select case f
    when 'mensal' then (d + interval '1 month')::date
    when 'trimestral' then (d + interval '3 months')::date
    when 'semestral' then (d + interval '6 months')::date
    when 'anual' then (d + interval '1 year')::date
  end;
$$;

-- Gera os rascunhos em falta (até 12 períodos por avença de cada vez).
-- A data do rascunho é a de hoje, nunca uma data antiga.
create or replace function run_recurring(p_company_id uuid) returns int
language plpgsql security definer set search_path = public, extensions as $$
declare t recurring_templates; d_id uuid; n int := 0; guard int; nxt date;
begin
  if not can_write(p_company_id) then raise exception 'Sem permissão'; end if;
  for t in select * from recurring_templates
           where company_id = p_company_id and active and next_run <= current_date for update loop
    nxt := t.next_run; guard := 0;
    while nxt <= current_date and (t.end_date is null or nxt <= t.end_date) and guard < 12 loop
      d_id := null;
      insert into documents (company_id, customer_id, type, issue_date, due_date, reference,
                             recurring_template_id, recurring_period)
      values (t.company_id, t.customer_id, t.doc_type, current_date, current_date + t.due_days,
              coalesce(t.reference, t.name) || ' · ' || to_char(nxt, 'MM/YYYY'), t.id, nxt)
      on conflict (recurring_template_id, recurring_period) do nothing
      returning id into d_id;

      if d_id is not null then
        insert into document_lines (document_id, product_id, description, quantity, unit_price, discount_pct, tax_rate, position)
        select d_id, product_id, description, quantity, unit_price, discount_pct, tax_rate, position
        from recurring_template_lines where template_id = t.id;

        update documents set subtotal = x.net, tax_total = x.tax, total = x.net + x.tax
        from (select coalesce(sum(line_net),0) net, coalesce(sum(line_tax),0) tax
              from document_lines where document_id = d_id) x
        where id = d_id;
        n := n + 1;
      end if;
      nxt := advance_date(nxt, t.frequency);
      guard := guard + 1;
    end loop;
    update recurring_templates
       set next_run = nxt,
           active = case when end_date is not null and nxt > end_date then false else active end
     where id = t.id;
  end loop;
  return n;
end $$;

grant select, insert, update, delete on recurring_templates, recurring_template_lines to authenticated;
grant execute on function run_recurring(uuid) to authenticated;

-- ================================================================
-- 0009_relatorios.sql
-- ================================================================
-- Dinamiza · Fase 9: relatórios (somas feitas na base de dados)
-- Factura, factura-recibo e nota de débito somam; nota de crédito subtrai.

create or replace function report_summary(p_company_id uuid, p_from date, p_to date)
returns table (n_docs bigint, v_subtotal numeric, v_iva numeric, v_total numeric,
               v_recebido numeric, v_iva_recebido numeric, v_em_falta numeric)
language sql stable security definer set search_path = public as $$
  with docs as (
    select d.subtotal, d.tax_total, d.total, d.amount_paid,
           case when d.type = 'nota_credito' then -1 else 1 end as sg
    from documents d
    where is_member(p_company_id) and d.company_id = p_company_id and d.status = 'emitido'
      and d.type in ('factura','factura_recibo','nota_debito','nota_credito')
      and d.issue_date between p_from and p_to
  ), pays as (
    select p.amount, d.total, d.tax_total
    from payments p join documents d on d.id = p.document_id
    where is_member(p_company_id) and p.company_id = p_company_id and p.paid_at between p_from and p_to
  )
  select (select count(*) from docs),
         coalesce((select sum(sg * subtotal) from docs), 0),
         coalesce((select sum(sg * tax_total) from docs), 0),
         coalesce((select sum(sg * total) from docs), 0),
         coalesce((select sum(amount) from pays), 0),
         coalesce((select sum(amount * tax_total / nullif(total, 0)) from pays), 0),
         coalesce((select sum(total - amount_paid) from docs where sg = 1), 0)
$$;

create or replace function report_monthly(p_company_id uuid, p_from date, p_to date)
returns table (mes date, n_docs bigint, receita numeric, iva numeric, recebido numeric)
language sql stable security definer set search_path = public as $$
  with m as (
    select generate_series(
      date_trunc('month', greatest(p_from, (p_to - interval '36 months')::date)),
      date_trunc('month', p_to), interval '1 month')::date as mm
  ), docs as (
    select date_trunc('month', d.issue_date)::date as mm, count(*) as n,
           sum(case when d.type = 'nota_credito' then -1 else 1 end * d.subtotal) as r,
           sum(case when d.type = 'nota_credito' then -1 else 1 end * d.tax_total) as i
    from documents d
    where is_member(p_company_id) and d.company_id = p_company_id and d.status = 'emitido'
      and d.type in ('factura','factura_recibo','nota_debito','nota_credito')
      and d.issue_date between greatest(p_from, (p_to - interval '36 months')::date) and p_to
    group by 1
  ), pays as (
    select date_trunc('month', p.paid_at)::date as mm, sum(p.amount) as a
    from payments p
    where is_member(p_company_id) and p.company_id = p_company_id
      and p.paid_at between greatest(p_from, (p_to - interval '36 months')::date) and p_to
    group by 1
  )
  select m.mm, coalesce(docs.n, 0), coalesce(docs.r, 0), coalesce(docs.i, 0), coalesce(pays.a, 0)
  from m left join docs on docs.mm = m.mm left join pays on pays.mm = m.mm
  order by m.mm
$$;

create or replace function report_status(p_company_id uuid, p_from date, p_to date)
returns table (estado text, n bigint, valor numeric, em_falta numeric)
language sql stable security definer set search_path = public as $$
  select case when d.total - d.amount_paid <= 0 then 'paga'
              when d.due_date is not null and d.due_date < current_date then 'vencida'
              when d.amount_paid > 0 then 'parcial'
              else 'pendente' end,
         count(*), sum(d.total), sum(d.total - d.amount_paid)
  from documents d
  where is_member(p_company_id) and d.company_id = p_company_id and d.status = 'emitido'
    and d.type in ('factura','factura_recibo','nota_debito')
    and d.issue_date between p_from and p_to
  group by 1
$$;

-- Margem por produto. O custo usado é o custo actual do produto.
create or replace function report_products(p_company_id uuid, p_from date, p_to date)
returns table (produto text, qtd numeric, vendas numeric, custo numeric, com_custo boolean)
language sql stable security definer set search_path = public as $$
  select coalesce(p.name, l.description), sum(l.quantity), sum(l.line_net),
         sum(case when p.cost is not null then l.quantity * p.cost end),
         bool_and(p.cost is not null)
  from document_lines l
  join documents d on d.id = l.document_id
  left join products p on p.id = l.product_id
  where is_member(p_company_id) and d.company_id = p_company_id and d.status = 'emitido'
    and d.type in ('factura','factura_recibo','nota_debito')
    and d.issue_date between p_from and p_to
  group by coalesce(p.name, l.description)
  order by sum(l.line_net) desc
$$;

grant execute on function report_summary(uuid, date, date) to authenticated;
grant execute on function report_monthly(uuid, date, date) to authenticated;
grant execute on function report_status(uuid, date, date) to authenticated;
grant execute on function report_products(uuid, date, date) to authenticated;

-- ================================================================
-- 0010_pdf_contabilista.sql
-- ================================================================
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

-- ================================================================
-- 0011_rascunhos_notas_credito.sql
-- ================================================================
-- Dinamiza · Fase 11: edição de rascunhos, notas de crédito e registo de envios

-- ===== 1. Colunas novas =====
alter table documents
  add column if not exists credited numeric(14,2) not null default 0,   -- valor já creditado por notas de crédito
  add column if not exists reason text;                                  -- motivo (notas de crédito)
alter table document_lines
  add column if not exists credited_line_id uuid references document_lines(id);
create index if not exists document_lines_credited on document_lines (credited_line_id);

-- ===== 2. Documentos emitidos: só as funções do sistema mexem em pago/creditado =====
create or replace function guard_emitted() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' and old.status <> 'rascunho' then
    raise exception 'Documentos emitidos não podem ser apagados. Emita uma nota de crédito.';
  end if;
  if tg_op = 'UPDATE' and old.status = 'emitido' then
    if coalesce(current_setting('dinamiza.internal', true), '') = 'on'
       and to_jsonb(new) - 'amount_paid' - 'credited' = to_jsonb(old) - 'amount_paid' - 'credited' then
      return new;
    end if;
    raise exception 'Documento emitido: alterações não permitidas.';
  end if;
  return coalesce(new, old);
end $$;

-- ===== 3. Pagamentos: o que falta ao cliente já desconta as notas de crédito =====
create or replace function register_payment(p_document_id uuid, p_amount numeric, p_method text, p_date date)
returns payments language plpgsql security definer set search_path = public, extensions as $$
declare d documents; pay payments; falta numeric;
begin
  select * into d from documents where id = p_document_id for update;
  if d.id is null then raise exception 'Documento não encontrado'; end if;
  if not can_write(d.company_id) then raise exception 'Sem permissão'; end if;
  if d.status <> 'emitido' then raise exception 'Só é possível registar pagamentos em documentos emitidos'; end if;
  if d.type not in ('factura','factura_recibo','nota_debito') then
    raise exception 'Este tipo de documento não recebe pagamentos';
  end if;
  if p_amount is null or p_amount <= 0 then raise exception 'Indique um valor válido'; end if;
  falta := d.total - d.amount_paid - d.credited;
  if p_amount > falta then
    raise exception 'O valor excede o que falta receber (% Kz)', greatest(falta, 0);
  end if;

  insert into payments (company_id, document_id, amount, method, paid_at)
  values (d.company_id, d.id, p_amount, p_method, coalesce(p_date, current_date))
  returning * into pay;

  perform set_config('dinamiza.internal', 'on', true);
  update documents set amount_paid = amount_paid + p_amount where id = d.id;
  perform set_config('dinamiza.internal', 'off', true);

  insert into cash_transactions (company_id, direction, category, description, amount, occurred_on, document_id, payment_id)
  values (d.company_id, 'entrada', 'Vendas', 'Recebimento ' || d.full_number, p_amount, coalesce(p_date, current_date), d.id, pay.id);

  insert into audit_log (company_id, action, entity, entity_id, detail)
  values (d.company_id, 'pagamento_registado', 'documents', d.id,
          jsonb_build_object('valor', p_amount, 'metodo', p_method));
  return pay;
end $$;

-- ===== 4. Emitir: agora também trata as notas de crédito =====
create or replace function emit_document(p_document_id uuid) returns documents
language plpgsql security definer set search_path = public, extensions as $$
declare d documents; o documents; s document_series; prev text; sub numeric; tax numeric; yr int;
begin
  select * into d from documents where id = p_document_id for update;
  if d.id is null then raise exception 'Documento não encontrado'; end if;
  if not can_write(d.company_id) then raise exception 'Sem permissão'; end if;
  if d.status <> 'rascunho' then raise exception 'Documento já emitido'; end if;
  if not exists (select 1 from document_lines where document_id = d.id) then
    raise exception 'Adicione pelo menos uma linha antes de emitir';
  end if;

  select coalesce(sum(line_net),0), coalesce(sum(line_tax),0) into sub, tax
    from document_lines where document_id = d.id;

  if d.type = 'nota_credito' then
    if coalesce(trim(d.reason), '') = '' then raise exception 'Indique o motivo da nota de crédito'; end if;
    select * into o from documents where id = d.related_document_id for update;
    if o.id is null or o.company_id <> d.company_id or o.status <> 'emitido' then
      raise exception 'O documento de origem da nota de crédito é inválido';
    end if;
    if o.credited + sub + tax > o.total + 0.05 then
      raise exception 'O valor creditado excede o valor do documento de origem';
    end if;
  end if;

  yr := extract(year from d.issue_date)::int;
  insert into document_series (company_id, type, year, prefix)
  values (d.company_id, d.type, yr, series_prefix(d.type))
  on conflict (company_id, type, year) do nothing;
  select * into s from document_series
   where company_id = d.company_id and type = d.type and year = yr for update;

  select hash into prev from documents
   where series_id = s.id and status <> 'rascunho' order by number desc limit 1;

  update document_series set next_number = next_number + 1 where id = s.id;

  update documents set
    status = 'emitido', series_id = s.id, number = s.next_number,
    full_number = s.prefix || ' ' || s.year || '/' || s.next_number,
    subtotal = sub, tax_total = tax, total = sub + tax,
    previous_hash = prev, emitted_at = now(),
    hash = encode(digest(coalesce(prev,'') || d.issue_date::text || now()::text
                         || (sub+tax)::text || s.next_number::text, 'sha256'), 'hex')
  where id = d.id returning * into d;

  if d.type = 'nota_credito' then
    perform set_config('dinamiza.internal', 'on', true);
    update documents set credited = credited + d.total where id = d.related_document_id;
    perform set_config('dinamiza.internal', 'off', true);
  end if;

  insert into audit_log (company_id, action, entity, entity_id, detail)
  values (d.company_id, 'documento_emitido', 'documents', d.id, jsonb_build_object('numero', d.full_number));
  return d;
end $$;

-- ===== 5. Editar um rascunho (tudo ou nada) =====
create or replace function update_draft(p_document_id uuid, p_type doc_type, p_customer_id uuid,
  p_issue_date date, p_due_date date, p_reference text, p_lines jsonb) returns documents
language plpgsql security definer set search_path = public, extensions as $$
declare d documents; n_req int; n_ins int; sub numeric; tax numeric;
begin
  select * into d from documents where id = p_document_id for update;
  if d.id is null then raise exception 'Documento não encontrado'; end if;
  if not can_write(d.company_id) then raise exception 'Sem permissão'; end if;
  if d.status <> 'rascunho' then raise exception 'Só é possível editar rascunhos'; end if;
  if d.type = 'nota_credito' then raise exception 'Uma nota de crédito em rascunho não se edita: apague-a e crie outra'; end if;
  if p_type not in ('orcamento','proforma','factura','factura_recibo') then raise exception 'Tipo de documento inválido'; end if;
  if not exists (select 1 from customers where id = p_customer_id and company_id = d.company_id) then
    raise exception 'Cliente inválido';
  end if;
  n_req := coalesce(jsonb_array_length(p_lines), 0);
  if n_req = 0 then raise exception 'Adicione pelo menos uma linha'; end if;

  delete from document_lines where document_id = d.id;
  insert into document_lines (document_id, product_id, description, quantity, unit_price, discount_pct, tax_rate, position)
  select d.id, p.id, trim(e.item->>'description'), (e.item->>'quantity')::numeric, (e.item->>'unit_price')::numeric,
         coalesce((e.item->>'discount_pct')::numeric, 0), coalesce((e.item->>'tax_rate')::numeric, 14), e.ord::int
  from jsonb_array_elements(p_lines) with ordinality as e(item, ord)
  left join products p on p.id = nullif(e.item->>'product_id', '')::uuid and p.company_id = d.company_id;
  get diagnostics n_ins = row_count;
  if n_ins <> n_req then raise exception 'Linhas inválidas'; end if;

  select coalesce(sum(line_net),0), coalesce(sum(line_tax),0) into sub, tax from document_lines where document_id = d.id;
  update documents set type = p_type, customer_id = p_customer_id, issue_date = p_issue_date, due_date = p_due_date,
         reference = nullif(trim(p_reference), ''), subtotal = sub, tax_total = tax, total = sub + tax
   where id = d.id returning * into d;
  return d;
end $$;

-- ===== 6. Criar nota de crédito (rascunho) a partir de uma factura emitida =====
create or replace function create_credit_note(p_original_id uuid, p_reason text, p_items jsonb) returns documents
language plpgsql security definer set search_path = public, extensions as $$
declare o documents; d documents; n_req int; n_ins int;
begin
  select * into o from documents where id = p_original_id;
  if o.id is null then raise exception 'Documento não encontrado'; end if;
  if not can_write(o.company_id) then raise exception 'Sem permissão'; end if;
  if o.status <> 'emitido' or o.type not in ('factura','factura_recibo') then
    raise exception 'Só se criam notas de crédito sobre facturas emitidas';
  end if;
  if p_reason is null or length(trim(p_reason)) < 3 then raise exception 'Indique o motivo da nota de crédito'; end if;
  n_req := coalesce(jsonb_array_length(p_items), 0);
  if n_req = 0 then raise exception 'Escolha pelo menos uma linha a creditar'; end if;

  insert into documents (company_id, customer_id, type, issue_date, related_document_id, reference, reason)
  values (o.company_id, o.customer_id, 'nota_credito', current_date, o.id, 'Ref. ' || o.full_number, trim(p_reason))
  returning * into d;

  insert into document_lines (document_id, product_id, description, quantity, unit_price, discount_pct, tax_rate, position, credited_line_id)
  select d.id, l.product_id, l.description, x.qty, l.unit_price, l.discount_pct, l.tax_rate, x.ord::int, l.id
  from (select (e.item->>'line_id')::uuid as line_id, (e.item->>'quantity')::numeric as qty, e.ord
        from jsonb_array_elements(p_items) with ordinality as e(item, ord)) x
  join document_lines l on l.id = x.line_id and l.document_id = o.id
  where x.qty > 0
    and x.qty <= l.quantity - coalesce((
      select sum(cl.quantity) from document_lines cl join documents cd on cd.id = cl.document_id
      where cl.credited_line_id = l.id and cd.type = 'nota_credito' and cd.status = 'emitido'), 0);
  get diagnostics n_ins = row_count;
  if n_ins <> n_req then
    raise exception 'Quantidades inválidas: não pode creditar mais do que o que ainda resta em cada linha';
  end if;

  update documents set subtotal = x.net, tax_total = x.tax, total = x.net + x.tax
  from (select coalesce(sum(line_net),0) net, coalesce(sum(line_tax),0) tax from document_lines where document_id = d.id) x
  where id = d.id;
  select * into d from documents where id = d.id;
  return d;
end $$;

-- ===== 7. Registo de envios (email, WhatsApp) =====
create or replace function log_send(p_document_id uuid, p_channel text, p_to text) returns void
language plpgsql security definer set search_path = public as $$
declare cid uuid;
begin
  select company_id into cid from documents where id = p_document_id;
  if cid is null or not can_write(cid) then return; end if;
  insert into audit_log (company_id, action, entity, entity_id, detail)
  values (cid, 'documento_enviado', 'documents', p_document_id, jsonb_build_object('canal', p_channel, 'para', p_to));
end $$;

-- ===== 8. PDF e página pública: origem e motivo das notas de crédito =====
create or replace function document_payload(p_document_id uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare d documents; r jsonb;
begin
  select * into d from documents where id = p_document_id;
  if d.id is null then return null; end if;
  select jsonb_build_object(
    'document', jsonb_build_object('status', d.status, 'type', d.type, 'full_number', d.full_number,
      'issue_date', d.issue_date, 'due_date', d.due_date, 'reference', d.reference, 'subtotal', d.subtotal,
      'tax_total', d.tax_total, 'total', d.total, 'amount_paid', d.amount_paid, 'credited', d.credited, 'hash', d.hash,
      'reason', d.reason,
      'related_number', (select x.full_number from documents x where x.id = d.related_document_id)),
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

-- ===== 9. Relatórios: notas de crédito e valores creditados =====
create or replace function report_summary(p_company_id uuid, p_from date, p_to date)
returns table (n_docs bigint, v_subtotal numeric, v_iva numeric, v_total numeric,
               v_recebido numeric, v_iva_recebido numeric, v_em_falta numeric)
language sql stable security definer set search_path = public as $$
  with docs as (
    select d.subtotal, d.tax_total, d.total, d.amount_paid, d.credited,
           case when d.type = 'nota_credito' then -1 else 1 end as sg
    from documents d
    where is_member(p_company_id) and d.company_id = p_company_id and d.status = 'emitido'
      and d.type in ('factura','factura_recibo','nota_debito','nota_credito')
      and d.issue_date between p_from and p_to
  ), pays as (
    select p.amount, d.total, d.tax_total
    from payments p join documents d on d.id = p.document_id
    where is_member(p_company_id) and p.company_id = p_company_id and p.paid_at between p_from and p_to
  )
  select (select count(*) from docs),
         coalesce((select sum(sg * subtotal) from docs), 0),
         coalesce((select sum(sg * tax_total) from docs), 0),
         coalesce((select sum(sg * total) from docs), 0),
         coalesce((select sum(amount) from pays), 0),
         coalesce((select sum(amount * tax_total / nullif(total, 0)) from pays), 0),
         coalesce((select sum(greatest(total - amount_paid - credited, 0)) from docs where sg = 1), 0)
$$;

create or replace function report_status(p_company_id uuid, p_from date, p_to date)
returns table (estado text, n bigint, valor numeric, em_falta numeric)
language sql stable security definer set search_path = public as $$
  select case when d.credited > 0 and d.credited >= d.total - 0.05 then 'creditada'
              when d.total - d.amount_paid - d.credited <= 0.005 then 'paga'
              when d.due_date is not null and d.due_date < current_date then 'vencida'
              when d.amount_paid > 0 then 'parcial'
              else 'pendente' end,
         count(*), sum(d.total), sum(greatest(d.total - d.amount_paid - d.credited, 0))
  from documents d
  where is_member(p_company_id) and d.company_id = p_company_id and d.status = 'emitido'
    and d.type in ('factura','factura_recibo','nota_debito')
    and d.issue_date between p_from and p_to
  group by 1
$$;

create or replace function report_products(p_company_id uuid, p_from date, p_to date)
returns table (produto text, qtd numeric, vendas numeric, custo numeric, com_custo boolean)
language sql stable security definer set search_path = public as $$
  select coalesce(p.name, l.description),
         sum(case when d.type = 'nota_credito' then -l.quantity else l.quantity end),
         sum(case when d.type = 'nota_credito' then -l.line_net else l.line_net end),
         sum(case when p.cost is not null then (case when d.type = 'nota_credito' then -l.quantity else l.quantity end) * p.cost end),
         bool_and(p.cost is not null)
  from document_lines l
  join documents d on d.id = l.document_id
  left join products p on p.id = l.product_id
  where is_member(p_company_id) and d.company_id = p_company_id and d.status = 'emitido'
    and d.type in ('factura','factura_recibo','nota_debito','nota_credito')
    and d.issue_date between p_from and p_to
  group by coalesce(p.name, l.description)
  order by 3 desc
$$;

-- ===== Permissões =====
grant execute on function update_draft(uuid, doc_type, uuid, date, date, text, jsonb),
  create_credit_note(uuid, text, jsonb), log_send(uuid, text, text), register_payment(uuid, numeric, text, date),
  emit_document(uuid) to authenticated;
grant execute on function report_summary(uuid, date, date), report_status(uuid, date, date),
  report_products(uuid, date, date) to authenticated;

-- ================================================================
-- 0012_stock_armazens.sql
-- ================================================================
-- Dinamiza · Fase 12: stock e armazéns
-- Um único ficheiro. Corra-o no SQL Editor do Supabase (depois do 0011).

-- ===== 1. Tabelas e colunas =====
create table warehouses (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references companies(id) on delete cascade,
  name text not null,
  is_default boolean not null default false,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (company_id, name)
);
create unique index one_default_warehouse on warehouses (company_id) where is_default;

-- Saldo actual de cada produto em cada armazém
create table stock_balances (
  product_id uuid not null references products(id) on delete cascade,
  warehouse_id uuid not null references warehouses(id) on delete cascade,
  company_id uuid not null references companies(id) on delete cascade,
  quantity numeric(14,3) not null default 0,
  primary key (product_id, warehouse_id)
);

-- Histórico: cada entrada, saída, ajuste ou transferência fica registada
create table stock_movements (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references companies(id) on delete cascade,
  product_id uuid not null references products(id) on delete cascade,
  warehouse_id uuid not null references warehouses(id),
  kind text not null check (kind in ('entrada','saida','ajuste','transferencia_saida','transferencia_entrada','venda','devolucao')),
  quantity numeric(14,3) not null,          -- com sinal: positivo entra, negativo sai
  balance_after numeric(14,3) not null,
  note text,
  document_id uuid references documents(id) on delete set null,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);
create index on stock_movements (company_id, created_at desc);
create index on stock_movements (product_id);

alter table products drop column if exists stock;     -- substituída pelos saldos
alter table products
  add column if not exists track_stock boolean not null default false,
  add column if not exists min_stock numeric(14,3);
alter table companies add column if not exists block_negative_stock boolean not null default false;
alter table documents
  add column if not exists warehouse_id uuid references warehouses(id),
  add column if not exists restock boolean not null default false;   -- nota de crédito devolve ao stock

-- ===== 2. Segurança =====
alter table warehouses enable row level security;
alter table stock_balances enable row level security;
alter table stock_movements enable row level security;
create policy wh_read on warehouses for select using (is_member(company_id));
create policy wh_write on warehouses for all using (is_admin(company_id)) with check (is_admin(company_id));
create policy sb_read on stock_balances for select using (is_member(company_id));
create policy sm_read on stock_movements for select using (is_member(company_id));
-- sem políticas de escrita em saldos e movimentos: só as funções abaixo os alteram

-- ===== 3. Armazém principal =====
create or replace function default_warehouse(p_company_id uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select id from warehouses where company_id = p_company_id and active
  order by is_default desc, created_at limit 1
$$;
revoke execute on function default_warehouse(uuid) from public, anon, authenticated;

insert into warehouses (company_id, name, is_default)
select c.id, 'Armazém principal', true from companies c
where not exists (select 1 from warehouses w where w.company_id = c.id);

create or replace function create_company(p_name text, p_nif text) returns uuid
language plpgsql security definer set search_path = public as $$
declare cid uuid; t doc_type;
begin
  if auth.uid() is null then raise exception 'Sessão necessária'; end if;
  insert into companies (name, nif) values (p_name, p_nif) returning id into cid;
  insert into company_members (company_id, user_id, role) values (cid, auth.uid(), 'proprietario');
  foreach t in array enum_range(null::doc_type) loop
    insert into document_series (company_id, type, year, prefix)
    values (cid, t, extract(year from current_date)::int, series_prefix(t));
  end loop;
  insert into customers (company_id, name, nif, is_final_consumer) values (cid, 'Consumidor Final', '999999999', true);
  insert into warehouses (company_id, name, is_default) values (cid, 'Armazém principal', true);
  insert into audit_log (company_id, action, entity, entity_id) values (cid, 'empresa_criada', 'companies', cid);
  return cid;
end $$;

-- ===== 4. Movimento de stock (interno): actualiza o saldo e regista o histórico =====
create or replace function apply_stock(p_company_id uuid, p_product_id uuid, p_warehouse_id uuid,
  p_qty numeric, p_kind text, p_note text, p_document_id uuid default null) returns numeric
language plpgsql security definer set search_path = public as $$
declare bal numeric; blk boolean; pname text; wname text;
begin
  insert into stock_balances (company_id, product_id, warehouse_id, quantity)
  values (p_company_id, p_product_id, p_warehouse_id, 0) on conflict (product_id, warehouse_id) do nothing;
  select quantity into bal from stock_balances where product_id = p_product_id and warehouse_id = p_warehouse_id for update;
  bal := bal + p_qty;
  if p_qty < 0 and bal < 0 then
    select block_negative_stock into blk from companies where id = p_company_id;
    if blk then
      select name into pname from products where id = p_product_id;
      select name into wname from warehouses where id = p_warehouse_id;
      raise exception 'Stock insuficiente de "%" em "%" (disponível: %)', pname, wname, bal - p_qty;
    end if;
  end if;
  update stock_balances set quantity = bal where product_id = p_product_id and warehouse_id = p_warehouse_id;
  insert into stock_movements (company_id, product_id, warehouse_id, kind, quantity, balance_after, note, document_id)
  values (p_company_id, p_product_id, p_warehouse_id, p_kind, p_qty, bal, p_note, p_document_id);
  return bal;
end $$;
revoke execute on function apply_stock(uuid, uuid, uuid, numeric, text, text, uuid) from public, anon, authenticated;

-- ===== 5. Operações do utilizador =====
create or replace function enable_stock(p_product_id uuid, p_initial numeric, p_min numeric, p_warehouse_id uuid default null)
returns void language plpgsql security definer set search_path = public as $$
declare p products; wh uuid;
begin
  select * into p from products where id = p_product_id;
  if p.id is null then raise exception 'Produto não encontrado'; end if;
  if not can_write(p.company_id) then raise exception 'Sem permissão'; end if;
  if p.kind <> 'produto' then raise exception 'Só os produtos controlam stock, os serviços não'; end if;
  if p_initial is not null and p_initial < 0 then raise exception 'O stock inicial não pode ser negativo'; end if;
  if p_min is not null and p_min < 0 then raise exception 'O stock mínimo não pode ser negativo'; end if;
  update products set track_stock = true, min_stock = p_min where id = p.id;
  if coalesce(p_initial, 0) > 0 then
    wh := coalesce(p_warehouse_id, default_warehouse(p.company_id));
    if not exists (select 1 from warehouses where id = wh and company_id = p.company_id and active) then
      raise exception 'Armazém inválido';
    end if;
    perform apply_stock(p.company_id, p.id, wh, p_initial, 'entrada', 'Stock inicial');
  end if;
end $$;

create or replace function stock_move(p_product_id uuid, p_warehouse_id uuid, p_kind text, p_qty numeric,
  p_note text default null, p_to_warehouse_id uuid default null) returns numeric
language plpgsql security definer set search_path = public as $$
declare p products; bal numeric := 0; cur numeric; wname text;
begin
  select * into p from products where id = p_product_id;
  if p.id is null then raise exception 'Produto não encontrado'; end if;
  if not can_write(p.company_id) then raise exception 'Sem permissão'; end if;
  if not p.track_stock then raise exception 'Este produto não tem controlo de stock'; end if;
  if p_qty is null or p_qty < 0 or (p_qty = 0 and p_kind <> 'ajuste') then raise exception 'Indique uma quantidade válida'; end if;
  if not exists (select 1 from warehouses where id = p_warehouse_id and company_id = p.company_id and active) then
    raise exception 'Armazém inválido';
  end if;

  if p_kind = 'entrada' then
    bal := apply_stock(p.company_id, p.id, p_warehouse_id, p_qty, 'entrada', nullif(trim(p_note), ''));
  elsif p_kind = 'saida' then
    bal := apply_stock(p.company_id, p.id, p_warehouse_id, -p_qty, 'saida', nullif(trim(p_note), ''));
  elsif p_kind = 'ajuste' then
    select coalesce(quantity, 0) into cur from stock_balances where product_id = p.id and warehouse_id = p_warehouse_id;
    cur := coalesce(cur, 0);
    bal := apply_stock(p.company_id, p.id, p_warehouse_id, p_qty - cur, 'ajuste',
                       coalesce(nullif(trim(p_note), ''), 'Contagem') || ' (contado: ' || p_qty || ')');
  elsif p_kind = 'transferencia' then
    if p_to_warehouse_id is null or p_to_warehouse_id = p_warehouse_id then raise exception 'Escolha um armazém de destino diferente'; end if;
    if not exists (select 1 from warehouses where id = p_to_warehouse_id and company_id = p.company_id and active) then
      raise exception 'Armazém de destino inválido';
    end if;
    select name into wname from warehouses where id = p_to_warehouse_id;
    bal := apply_stock(p.company_id, p.id, p_warehouse_id, -p_qty, 'transferencia_saida', 'Transferência para ' || wname);
    select name into wname from warehouses where id = p_warehouse_id;
    perform apply_stock(p.company_id, p.id, p_to_warehouse_id, p_qty, 'transferencia_entrada', 'Transferência de ' || wname);
  else
    raise exception 'Tipo de movimento inválido';
  end if;
  return bal;
end $$;

-- Produtos com stock igual ou abaixo do mínimo
create or replace function low_stock(p_company_id uuid)
returns table (product_id uuid, produto text, total numeric, minimo numeric)
language sql stable security definer set search_path = public as $$
  select p.id, p.name, coalesce(sum(b.quantity), 0), p.min_stock
  from products p left join stock_balances b on b.product_id = p.id
  where is_member(p_company_id) and p.company_id = p_company_id and p.track_stock and p.active and p.min_stock is not null
  group by p.id, p.name, p.min_stock
  having coalesce(sum(b.quantity), 0) <= p.min_stock
  order by p.name
$$;

-- ===== 6. Emitir: as vendas descontam stock e as devoluções repõem =====
create or replace function emit_document(p_document_id uuid) returns documents
language plpgsql security definer set search_path = public, extensions as $$
declare d documents; o documents; s document_series; prev text; sub numeric; tax numeric; yr int; wh uuid; r record;
begin
  select * into d from documents where id = p_document_id for update;
  if d.id is null then raise exception 'Documento não encontrado'; end if;
  if not can_write(d.company_id) then raise exception 'Sem permissão'; end if;
  if d.status <> 'rascunho' then raise exception 'Documento já emitido'; end if;
  if not exists (select 1 from document_lines where document_id = d.id) then
    raise exception 'Adicione pelo menos uma linha antes de emitir';
  end if;

  select coalesce(sum(line_net),0), coalesce(sum(line_tax),0) into sub, tax
    from document_lines where document_id = d.id;

  if d.type = 'nota_credito' then
    if coalesce(trim(d.reason), '') = '' then raise exception 'Indique o motivo da nota de crédito'; end if;
    select * into o from documents where id = d.related_document_id for update;
    if o.id is null or o.company_id <> d.company_id or o.status <> 'emitido' then
      raise exception 'O documento de origem da nota de crédito é inválido';
    end if;
    if o.credited + sub + tax > o.total + 0.05 then
      raise exception 'O valor creditado excede o valor do documento de origem';
    end if;
  end if;

  yr := extract(year from d.issue_date)::int;
  insert into document_series (company_id, type, year, prefix)
  values (d.company_id, d.type, yr, series_prefix(d.type))
  on conflict (company_id, type, year) do nothing;
  select * into s from document_series
   where company_id = d.company_id and type = d.type and year = yr for update;

  select hash into prev from documents
   where series_id = s.id and status <> 'rascunho' order by number desc limit 1;

  update document_series set next_number = next_number + 1 where id = s.id;

  update documents set
    status = 'emitido', series_id = s.id, number = s.next_number,
    full_number = s.prefix || ' ' || s.year || '/' || s.next_number,
    subtotal = sub, tax_total = tax, total = sub + tax,
    previous_hash = prev, emitted_at = now(),
    hash = encode(digest(coalesce(prev,'') || d.issue_date::text || now()::text
                         || (sub+tax)::text || s.next_number::text, 'sha256'), 'hex')
  where id = d.id returning * into d;

  if d.type = 'nota_credito' then
    perform set_config('dinamiza.internal', 'on', true);
    update documents set credited = credited + d.total where id = d.related_document_id;
    perform set_config('dinamiza.internal', 'off', true);
  end if;

  -- Stock: só produtos com controlo de stock
  wh := d.warehouse_id;
  if wh is null or not exists (select 1 from warehouses where id = wh and company_id = d.company_id) then
    wh := default_warehouse(d.company_id);
  end if;
  if wh is not null and (d.type in ('factura','factura_recibo') or (d.type = 'nota_credito' and d.restock)) then
    for r in select l.product_id, sum(l.quantity) as qty
             from document_lines l join products p on p.id = l.product_id and p.track_stock
             where l.document_id = d.id group by l.product_id order by l.product_id loop
      if d.type = 'nota_credito' then
        perform apply_stock(d.company_id, r.product_id, wh, r.qty, 'devolucao', 'Devolução ' || d.full_number, d.id);
      else
        perform apply_stock(d.company_id, r.product_id, wh, -r.qty, 'venda', 'Venda ' || d.full_number, d.id);
      end if;
    end loop;
  end if;

  insert into audit_log (company_id, action, entity, entity_id, detail)
  values (d.company_id, 'documento_emitido', 'documents', d.id, jsonb_build_object('numero', d.full_number));
  return d;
end $$;

-- ===== 7. Funções que passam a conhecer o armazém (mudam de assinatura) =====
drop function if exists update_draft(uuid, doc_type, uuid, date, date, text, jsonb);
create or replace function update_draft(p_document_id uuid, p_type doc_type, p_customer_id uuid,
  p_issue_date date, p_due_date date, p_reference text, p_lines jsonb, p_warehouse_id uuid default null) returns documents
language plpgsql security definer set search_path = public, extensions as $$
declare d documents; n_req int; n_ins int; sub numeric; tax numeric;
begin
  select * into d from documents where id = p_document_id for update;
  if d.id is null then raise exception 'Documento não encontrado'; end if;
  if not can_write(d.company_id) then raise exception 'Sem permissão'; end if;
  if d.status <> 'rascunho' then raise exception 'Só é possível editar rascunhos'; end if;
  if d.type = 'nota_credito' then raise exception 'Uma nota de crédito em rascunho não se edita: apague-a e crie outra'; end if;
  if p_type not in ('orcamento','proforma','factura','factura_recibo') then raise exception 'Tipo de documento inválido'; end if;
  if not exists (select 1 from customers where id = p_customer_id and company_id = d.company_id) then
    raise exception 'Cliente inválido';
  end if;
  if p_warehouse_id is not null and not exists (select 1 from warehouses where id = p_warehouse_id and company_id = d.company_id) then
    raise exception 'Armazém inválido';
  end if;
  n_req := coalesce(jsonb_array_length(p_lines), 0);
  if n_req = 0 then raise exception 'Adicione pelo menos uma linha'; end if;

  delete from document_lines where document_id = d.id;
  insert into document_lines (document_id, product_id, description, quantity, unit_price, discount_pct, tax_rate, position)
  select d.id, p.id, trim(e.item->>'description'), (e.item->>'quantity')::numeric, (e.item->>'unit_price')::numeric,
         coalesce((e.item->>'discount_pct')::numeric, 0), coalesce((e.item->>'tax_rate')::numeric, 14), e.ord::int
  from jsonb_array_elements(p_lines) with ordinality as e(item, ord)
  left join products p on p.id = nullif(e.item->>'product_id', '')::uuid and p.company_id = d.company_id;
  get diagnostics n_ins = row_count;
  if n_ins <> n_req then raise exception 'Linhas inválidas'; end if;

  select coalesce(sum(line_net),0), coalesce(sum(line_tax),0) into sub, tax from document_lines where document_id = d.id;
  update documents set type = p_type, customer_id = p_customer_id, issue_date = p_issue_date, due_date = p_due_date,
         reference = nullif(trim(p_reference), ''), warehouse_id = p_warehouse_id,
         subtotal = sub, tax_total = tax, total = sub + tax
   where id = d.id returning * into d;
  return d;
end $$;

drop function if exists create_credit_note(uuid, text, jsonb);
create or replace function create_credit_note(p_original_id uuid, p_reason text, p_items jsonb, p_restock boolean default false)
returns documents language plpgsql security definer set search_path = public, extensions as $$
declare o documents; d documents; n_req int; n_ins int;
begin
  select * into o from documents where id = p_original_id;
  if o.id is null then raise exception 'Documento não encontrado'; end if;
  if not can_write(o.company_id) then raise exception 'Sem permissão'; end if;
  if o.status <> 'emitido' or o.type not in ('factura','factura_recibo') then
    raise exception 'Só se criam notas de crédito sobre facturas emitidas';
  end if;
  if p_reason is null or length(trim(p_reason)) < 3 then raise exception 'Indique o motivo da nota de crédito'; end if;
  n_req := coalesce(jsonb_array_length(p_items), 0);
  if n_req = 0 then raise exception 'Escolha pelo menos uma linha a creditar'; end if;

  insert into documents (company_id, customer_id, type, issue_date, related_document_id, reference, reason, warehouse_id, restock)
  values (o.company_id, o.customer_id, 'nota_credito', current_date, o.id, 'Ref. ' || o.full_number, trim(p_reason),
          o.warehouse_id, coalesce(p_restock, false))
  returning * into d;

  insert into document_lines (document_id, product_id, description, quantity, unit_price, discount_pct, tax_rate, position, credited_line_id)
  select d.id, l.product_id, l.description, x.qty, l.unit_price, l.discount_pct, l.tax_rate, x.ord::int, l.id
  from (select (e.item->>'line_id')::uuid as line_id, (e.item->>'quantity')::numeric as qty, e.ord
        from jsonb_array_elements(p_items) with ordinality as e(item, ord)) x
  join document_lines l on l.id = x.line_id and l.document_id = o.id
  where x.qty > 0
    and x.qty <= l.quantity - coalesce((
      select sum(cl.quantity) from document_lines cl join documents cd on cd.id = cl.document_id
      where cl.credited_line_id = l.id and cd.type = 'nota_credito' and cd.status = 'emitido'), 0);
  get diagnostics n_ins = row_count;
  if n_ins <> n_req then
    raise exception 'Quantidades inválidas: não pode creditar mais do que o que ainda resta em cada linha';
  end if;

  update documents set subtotal = x.net, tax_total = x.tax, total = x.net + x.tax
  from (select coalesce(sum(line_net),0) net, coalesce(sum(line_tax),0) tax from document_lines where document_id = d.id) x
  where id = d.id;
  select * into d from documents where id = d.id;
  return d;
end $$;

drop function if exists pos_sale(uuid, uuid, text, jsonb);
create or replace function pos_sale(p_company_id uuid, p_customer_id uuid, p_method text, p_items jsonb, p_warehouse_id uuid default null)
returns documents language plpgsql security definer set search_path = public, extensions as $$
declare d documents; n_req int; n_ins int; wh uuid;
begin
  if not can_write(p_company_id) then raise exception 'Sem permissão'; end if;
  if not exists (select 1 from customers where id = p_customer_id and company_id = p_company_id) then
    raise exception 'Cliente inválido';
  end if;
  wh := coalesce(p_warehouse_id, default_warehouse(p_company_id));
  if wh is not null and not exists (select 1 from warehouses where id = wh and company_id = p_company_id and active) then
    raise exception 'Armazém inválido';
  end if;
  n_req := coalesce(jsonb_array_length(p_items), 0);
  if n_req = 0 then raise exception 'O carrinho está vazio'; end if;

  insert into documents (company_id, customer_id, type, issue_date, warehouse_id)
  values (p_company_id, p_customer_id, 'factura_recibo', current_date, wh)
  returning * into d;

  insert into document_lines (document_id, product_id, description, quantity, unit_price, discount_pct, tax_rate, position)
  select d.id, p.id, p.name, (e.item->>'quantity')::numeric, p.price, 0, p.tax_rate, e.ord::int
  from jsonb_array_elements(p_items) with ordinality as e(item, ord)
  join products p on p.id = (e.item->>'product_id')::uuid and p.company_id = p_company_id and p.active;
  get diagnostics n_ins = row_count;
  if n_ins <> n_req then raise exception 'Há produtos inválidos no carrinho'; end if;

  select * into d from emit_document(d.id);
  perform register_payment(d.id, d.total, p_method, current_date);
  select * into d from documents where id = d.id;
  return d;
end $$;

-- ===== Permissões =====
grant select on warehouses, stock_balances, stock_movements to authenticated;
grant insert, update, delete on warehouses to authenticated;
grant execute on function enable_stock(uuid, numeric, numeric, uuid), stock_move(uuid, uuid, text, numeric, text, uuid),
  low_stock(uuid), emit_document(uuid), update_draft(uuid, doc_type, uuid, date, date, text, jsonb, uuid),
  create_credit_note(uuid, text, jsonb, boolean), pos_sale(uuid, uuid, text, jsonb, uuid), create_company(text, text) to authenticated;

