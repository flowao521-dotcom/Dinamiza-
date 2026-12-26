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
