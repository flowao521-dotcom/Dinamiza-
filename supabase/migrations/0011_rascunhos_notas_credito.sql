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
