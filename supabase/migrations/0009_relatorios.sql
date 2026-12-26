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
