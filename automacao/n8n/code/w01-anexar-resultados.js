// Junta o resultado das ferramentas à conversa e volta para a IA.
const r = $input.first().json;
const e = $('Interpretar').first().json;
if (!r.resultados) { // o banco falhou: encerra o laço com a mensagem padrão
  return [{ json: { ...e, saida: 1, texto: '', falha: `ferramentas: ${r.error?.message ?? 'erro no banco'}` } }];
}
return [{ json: {
  ...e, saida: 0, messages: [...e.messages, ...r.resultados], passo: e.passo + 1, usou_tools: true,
  avisar: e.avisar || r.avisar, mover: e.mover || r.mover, 
  lead: { ...r.lead, motivos_aviso: [...(e.lead.motivos_aviso ?? []), ...(r.motivos ?? [])] },
} }];
