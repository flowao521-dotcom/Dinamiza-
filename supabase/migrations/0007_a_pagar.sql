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
