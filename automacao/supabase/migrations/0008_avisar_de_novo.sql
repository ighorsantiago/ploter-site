-- =============================================================================
-- Ploter.com · Avisar o dono de novo (decisão do dono do projeto, desvio da SPEC 6.2).
-- O primeiro aviso de interesse continua único. Depois dele, avisa outra vez quando
-- o bot transfere a conversa (reclamação, pediu uma pessoa...) ou há pedido novo.
-- O mesmo motivo não repete em menos de 2h, para não virar um aviso por mensagem.
-- O pedido novo fica em leads.pedido_novo: o original pode já estar em produção.
-- =============================================================================
alter table leads add column if not exists avisos jsonb not null default '{}';
alter table leads add column if not exists pedido_novo text;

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
  v_interesse boolean := false;
  v_pediu boolean := false;
  v_avisar boolean := false;
  v_mover boolean := false;
  v_ja_avisado boolean;
  v_novo text;
  v_em_novo boolean;
  v_motivos text[] := '{}';
  v_motivo text;
  v_novos text[] := '{}';
  v_lead leads;
begin
  select notificado_em is not null, coalesce((avisos->>'pedido_novo')::timestamptz > now() - interval '2 hours', false)
  into v_ja_avisado, v_em_novo from leads where id = p_lead_id;
  for c in select * from jsonb_array_elements(p_calls) loop
    v_nome := c->'function'->>'name';
    begin
      a := coalesce(nullif(c->'function'->>'arguments', ''), '{}')::jsonb;
      v_saida := '{"ok": true}';
      v_novo := case when v_ja_avisado then nullif(trim(a->>'pedido_novo'), '') end;
      if v_novo is not null then
        update leads set pedido_novo = v_novo where id = p_lead_id;
        v_motivos := v_motivos || 'pedido_novo'::text;
        v_em_novo := true;
      end if;
      if v_nome = 'registrar_dados_lead' and v_em_novo then
        update leads set nome = coalesce(nullif(trim(a->>'nome'), ''), nome) where id = p_lead_id;
      elsif v_nome = 'registrar_dados_lead' then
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
        v_pediu := v_pediu or coalesce((a->>'pediu_orcamento')::boolean, false);
      elsif v_nome in ('marcar_interessado', 'transferir_humano') then
        update leads set
          resumo = coalesce(nullif(trim(a->>'resumo'), ''), resumo),
          transferido_motivo = case when v_nome = 'transferir_humano' then
            case when a->>'motivo' in ('reclamacao','pagamento','projeto_especial','pediu_humano','nao_entendi')
              then a->>'motivo' else 'nao_entendi' end
            else transferido_motivo end
        where id = p_lead_id;
        v_interesse := true;
        if v_nome = 'transferir_humano' then
          select v_motivos || transferido_motivo into v_motivos from leads where id = p_lead_id;
        end if;
      else
        v_saida := jsonb_build_object('ok', false, 'erro', 'ferramenta desconhecida');
      end if;
    exception when data_exception then
      v_saida := jsonb_build_object('ok', false, 'erro', 'argumentos inválidos: ' || sqlerrm);
    end;
    v_res := v_res || jsonb_build_object('role', 'tool', 'tool_call_id', c->>'id', 'content', v_saida);
  end loop;

  select * into v_lead from leads where id = p_lead_id;
  v_interesse := v_interesse or (v_lead.produto is not null and (
    v_pediu
    or (v_lead.medidas is not null and v_lead.quantidade is not null)
    or exists (select 1 from arquivos where lead_id = p_lead_id)
  ));
  if v_interesse then
    update leads set resumo = concat_ws(', ', produto, medidas, quantidade || ' un', acabamento, 'prazo ' || prazo_desejado)
    where id = p_lead_id and resumo is null;
    update leads set status = 'interessado', interessado_em = now()
    where id = p_lead_id and status = 'novo';
    v_mover := found;
    update leads set notificado_em = now()
    where id = p_lead_id and notificado_em is null;
    v_avisar := found;
  end if;
  foreach v_motivo in array v_motivos loop
    update leads set avisos = avisos || jsonb_build_object(v_motivo, now())
    where id = p_lead_id
      and coalesce((avisos->>v_motivo)::timestamptz < now() - interval '2 hours', true);
    if found then v_novos := v_novos || v_motivo; end if;
  end loop;
  v_avisar := v_avisar or cardinality(v_novos) > 0;
  select * into v_lead from leads where id = p_lead_id;

  select coalesce(jsonb_agg(r || jsonb_build_object('content', ((r->'content') || jsonb_build_object(
    'dono_avisado', v_lead.notificado_em is not null, 'avisado_agora', v_avisar))::text) order by n), '[]')
  into v_res from jsonb_array_elements(v_res) with ordinality t(r, n);
  return jsonb_build_object('resultados', v_res, 'avisar', v_avisar, 'mover', v_mover, 'motivos', to_jsonb(v_novos), 'lead', to_jsonb(v_lead));
end;
$$;
