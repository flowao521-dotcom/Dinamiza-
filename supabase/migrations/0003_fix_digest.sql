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
