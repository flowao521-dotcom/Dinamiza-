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
