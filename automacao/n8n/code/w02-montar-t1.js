// Preenche o T1 para cada lead (aviso imediato ou lembrete).
const lembrete = $('Buscar lembretes').isExecuted;
const leads = lembrete ? $('Buscar lembretes').all().map((i) => i.json) : [$('Entrada').first().json.lead];
const tpl = $input.first().json.texto;
return leads.filter((l) => l.id).map((l) => {
  // No lembrete vale o motivo gravado; no aviso na hora, só o que motivou este aviso.
  const avisos = lembrete ? [l.transferido_motivo].filter(Boolean) : (l.motivos_aviso ?? []);
  const novo = avisos.includes('pedido_novo');
  const d = {
    nome: l.nome || 'Cliente', telefone: l.telefone, resumo: (novo ? l.pedido_novo : l.resumo) || '-', prazo_desejado: (!novo && l.prazo_desejado) || '-',
    tem_arte: novo || l.tem_arte === null ? '-' : (l.tem_arte ? 'sim' : 'não'),
    link_trello: l.trello_card_id ? `https://trello.com/c/${l.trello_card_id}` : '-',
  };
  const motivos = { reclamacao: 'reclamação', pagamento: 'pagamento', projeto_especial: 'projeto especial', pediu_humano: 'pediu para falar com uma pessoa', nao_entendi: 'o bot não entendeu o pedido' };
  const extra = avisos.map((m) => m === 'pedido_novo' ? '🆕 Pedido novo de quem já tinha pedido\n' : `⚠️ Precisa de você: ${motivos[m]}\n`).join('');
  return { json: { para: 'dono', texto: (lembrete ? 'Lembrete: ' : '') + extra + tpl.replace(/\{(\w+)\}/g, (_, k) => d[k] ?? '') } };
});
