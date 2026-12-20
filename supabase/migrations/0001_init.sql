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
