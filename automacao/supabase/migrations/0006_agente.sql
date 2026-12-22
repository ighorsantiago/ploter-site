-- =============================================================================
-- Ploter.com · Etapa 2: memória da conversa, ferramentas do agente e lembretes
-- =============================================================================

-- Memória do agente (no lugar do Postgres Chat Memory do n8n, que exigiria a
-- senha do banco no servidor). Também guarda o que chega durante uma pausa.
create table if not exists conversas (
  id bigint generated always as identity primary key,
  lead_id uuid not null references leads(id) on delete cascade,
  papel text not null check (papel in ('user','assistant')),
  conteudo text not null,
  message_id text,
  criado_em timestamptz default now()
);
create index if not exists conversas_lead_idx on conversas (lead_id, id desc);
alter table conversas enable row level security;
grant all on conversas to service_role;

-- null = ainda não foi anexado ao card do Trello
alter table arquivos add column if not exists anexado_em timestamptz;

-- Lê HORARIO_ATENDIMENTO, ex.: "seg-sex 08:00-18:00; sab 08:00-12:00"
create or replace function dentro_do_horario(p_quando timestamptz default now())
returns boolean
language plpgsql
stable
as $$
declare
  v_dias text[] := array['seg','ter','qua','qui','sex','sab','dom'];
  v_local timestamp := p_quando at time zone 'America/Sao_Paulo';
  v_dia int := extract(isodow from v_local);
  v_regra text;
  m text[];
begin
  foreach v_regra in array string_to_array((select valor from config where chave = 'HORARIO_ATENDIMENTO'), ';') loop
    m := regexp_match(lower(trim(v_regra)), '^([a-z]{3})(-([a-z]{3}))? +([0-9]{1,2}:[0-9]{2})-([0-9]{1,2}:[0-9]{2})$');
    if m is not null
      and v_dia between array_position(v_dias, m[1]) and array_position(v_dias, coalesce(m[3], m[1]))
      and v_local::time >= m[4]::time and v_local::time < m[5]::time then
      return true;
    end if;
  end loop;
  return false;
end;
$$;

-- Contexto para o agente responder à mensagem p_msg_id.
-- superada = chegou outra mensagem do cliente depois; a execução dela responde.
create or replace function w1_contexto(p_lead_id uuid, p_msg_id bigint)
returns jsonb
language sql
stable
as $$
  select jsonb_build_object(
    'superada', exists (select 1 from conversas where lead_id = l.id and papel = 'user' and id > p_msg_id),
    'pausado', exists (select 1 from pausas where telefone = l.telefone and ate > now()),
    'fora_do_horario', not dentro_do_horario(),
    'lead', to_jsonb(l),
    't0', (select texto from templates where chave = 'T0'),
    'historico', (
      select coalesce(jsonb_agg(jsonb_build_object('role', h.papel, 'content', h.conteudo) order by h.id), '[]')
      from (select * from conversas where lead_id = l.id order by id desc limit 20) h
    )
  )
  from leads l where l.id = p_lead_id;
$$;

-- Executa as ferramentas pedidas pelo agente (formato tool_calls da API).
-- avisar = true só para quem gravou notificado_em, então o dono recebe um T1 só.
create or replace function agente_tools(p_lead_id uuid, p_calls jsonb)
returns jsonb
language plpgsql
as $$
declare
  c jsonb;
  a jsonb;
  v_nome text;
  v_res jsonb := '[]';
  v_saida jsonb;
  v_avisar boolean := false;
  v_mover boolean := false;
  v_lead leads;
begin
  for c in select * from jsonb_array_elements(p_calls) loop
    v_nome := c->'function'->>'name';
    begin
      a := coalesce(nullif(c->'function'->>'arguments', ''), '{}')::jsonb;
      v_saida := '{"ok": true}';
      if v_nome = 'registrar_dados_lead' then
        update leads set
          nome = coalesce(nullif(trim(a->>'nome'), ''), nome),
          produto = coalesce(nullif(trim(a->>'produto'), ''), produto),
          medidas = coalesce(nullif(trim(a->>'medidas'), ''), medidas),
          quantidade = coalesce(substring(a->>'quantidade' from '^[0-9]{1,9}')::int, quantidade),
          acabamento = coalesce(nullif(trim(a->>'acabamento'), ''), acabamento),
          prazo_desejado = coalesce(nullif(trim(a->>'prazo_desejado'), ''), prazo_desejado),
          tem_arte = coalesce((a->>'tem_arte')::boolean, tem_arte),
          observacoes = coalesce(nullif(trim(a->>'observacoes'), ''), observacoes)
        where id = p_lead_id;
      elsif v_nome in ('marcar_interessado', 'transferir_humano') then
        update leads set
          resumo = coalesce(nullif(trim(a->>'resumo'), ''), resumo),
          transferido_motivo = case when v_nome = 'transferir_humano' then
            case when a->>'motivo' in ('reclamacao','pagamento','projeto_especial','pediu_humano','nao_entendi')
              then a->>'motivo' else 'nao_entendi' end
            else transferido_motivo end
        where id = p_lead_id;
        update leads set status = 'interessado', interessado_em = now()
        where id = p_lead_id and status = 'novo';
        v_mover := v_mover or found;
        update leads set notificado_em = now()
        where id = p_lead_id and notificado_em is null;
        v_avisar := v_avisar or found;
      else
        v_saida := jsonb_build_object('ok', false, 'erro', 'ferramenta desconhecida');
      end if;
    exception when data_exception then
      v_saida := jsonb_build_object('ok', false, 'erro', 'argumentos inválidos: ' || sqlerrm);
    end;
    v_res := v_res || jsonb_build_object('role', 'tool', 'tool_call_id', c->>'id', 'content', v_saida::text);
  end loop;
  select * into v_lead from leads where id = p_lead_id;
  return jsonb_build_object('resultados', v_res, 'avisar', v_avisar, 'mover', v_mover, 'lead', to_jsonb(v_lead));
end;
$$;

-- Leads interessados sem resposta do dono: marca e devolve (1 lembrete por lead).
create or replace function w2_lembretes()
returns setof leads
language sql
as $$
  update leads l set lembrete_enviado_em = now()
  where l.status = 'interessado'
    and l.lembrete_enviado_em is null
    and l.dono_assumiu_em is null
    and l.notificado_em <= now() - make_interval(hours => (select valor::int from config where chave = 'LEMBRETE_DONO_HORAS'))
    and not exists (select 1 from pausas p where p.telefone = l.telefone and p.ate > now())
    and dentro_do_horario()
  returning l.*;
$$;

revoke execute on function dentro_do_horario(timestamptz) from public;
revoke execute on function w1_contexto(uuid, bigint) from public;
revoke execute on function agente_tools(uuid, jsonb) from public;
revoke execute on function w2_lembretes() from public;
grant execute on function dentro_do_horario(timestamptz) to service_role;
grant execute on function w1_contexto(uuid, bigint) to service_role;
grant execute on function agente_tools(uuid, jsonb) to service_role;
grant execute on function w2_lembretes() to service_role;
