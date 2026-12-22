-- =============================================================================
-- Ploter.com · O critério de interesse (SPEC 6.1) passa a ser aplicado no banco.
-- Nos testes o modelo conversava bem, mas esquecia de chamar marcar_interessado.
-- Agora ele só registra os dados; avisar o dono é decidido aqui:
--   produto + medidas + quantidade | pediu orçamento + produto | arquivo + produto
--   | chamada explícita de marcar_interessado / transferir_humano
-- =============================================================================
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
    select * into v_lead from leads where id = p_lead_id;
  end if;

  select coalesce(jsonb_agg(r || jsonb_build_object('content', ((r->'content') || jsonb_build_object(
    'dono_avisado', v_lead.notificado_em is not null, 'avisado_agora', v_avisar))::text) order by n), '[]')
  into v_res from jsonb_array_elements(v_res) with ordinality t(r, n);
  return jsonb_build_object('resultados', v_res, 'avisar', v_avisar, 'mover', v_mover, 'lead', to_jsonb(v_lead));
end;
$$;
