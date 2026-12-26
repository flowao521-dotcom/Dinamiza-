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
