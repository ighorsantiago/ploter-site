// Preenche o T1 para cada lead (aviso imediato ou lembrete).
const lembrete = $('Buscar lembretes').isExecuted;
const leads = lembrete ? $('Buscar lembretes').all().map((i) => i.json) : [$('Entrada').first().json.lead];
const tpl = $input.first().json.texto;
return leads.filter((l) => l.id).map((l) => {
  const d = {
    nome: l.nome || 'Cliente', telefone: l.telefone, resumo: l.resumo || '-', prazo_desejado: l.prazo_desejado || '-',
    tem_arte: l.tem_arte === null ? '-' : (l.tem_arte ? 'sim' : 'não'),
    link_trello: l.trello_card_id ? `https://trello.com/c/${l.trello_card_id}` : '-',
  };
  const motivos = { reclamacao: 'reclamação', pagamento: 'pagamento', projeto_especial: 'projeto especial', pediu_humano: 'pediu para falar com uma pessoa', nao_entendi: 'o bot não entendeu o pedido' };
  const extra = l.transferido_motivo ? `⚠️ Precisa de você: ${motivos[l.transferido_motivo]}\n` : '';
  return { json: { para: 'dono', texto: (lembrete ? 'Lembrete: ' : '') + extra + tpl.replace(/\{(\w+)\}/g, (_, k) => d[k] ?? '') } };
});
