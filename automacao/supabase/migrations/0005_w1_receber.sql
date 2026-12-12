-- =============================================================================
-- Ploter.com · W1 (recepção): deduplicação + filtros + upsert do lead numa
-- única chamada atômica, para o n8n não precisar de vários nós e o webhook
-- duplicado nunca criar dois leads/cards (SPEC princípio 5).
--
-- Retorna jsonb:
--   { duplicada: true }                         → já processada, parar
--   { duplicada: false, ignorado: true }        → número em contatos_ignorados
--   { duplicada: false, ignorado: false, pausado, novo, lead: {...} }
-- =============================================================================

create or replace function w1_receber(p_message_id text, p_telefone text, p_nome text default null)
returns jsonb
language plpgsql
as $$
declare
  v_id uuid;
  v_lead leads;
begin
  insert into mensagens_processadas (message_id) values (p_message_id)
  on conflict (message_id) do nothing;
  if not found then
    return jsonb_build_object('duplicada', true);
  end if;

  if exists (select 1 from contatos_ignorados where telefone = p_telefone) then
    return jsonb_build_object('duplicada', false, 'ignorado', true);
  end if;

  insert into leads (telefone, nome) values (p_telefone, nullif(trim(p_nome), ''))
  on conflict (telefone) do nothing
  returning id into v_id;

  select * into v_lead from leads where telefone = p_telefone;

  return jsonb_build_object(
    'duplicada', false,
    'ignorado', false,
    'pausado', exists (select 1 from pausas where telefone = p_telefone and ate > now()),
    'novo', v_id is not null,
    'lead', to_jsonb(v_lead)
  );
end;
$$;

revoke execute on function w1_receber(text, text, text) from public;
grant execute on function w1_receber(text, text, text) to service_role;
