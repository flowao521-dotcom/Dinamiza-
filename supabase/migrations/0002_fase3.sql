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
