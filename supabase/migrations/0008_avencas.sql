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
