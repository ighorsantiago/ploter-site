// Título e descrição do card (SPEC 4). Serve para criar e para atualizar.
const cfg = $('Definir rota').first().json.cfg;
const x = $input.first().json;
const l = x.lead;
const v = (s) => (s === null || s === undefined || s === '') ? '-' : s;
const listas = JSON.parse(cfg.TRELLO_LIST_IDS_JSON);
const pedido = [l.produto, l.medidas].filter(Boolean).join(' ') || 'a definir';
const card = {
  name: `${l.nome || '+' + l.telefone} | ${pedido}`,
  desc: [
    `Telefone: +${l.telefone}`,
    `Produto: ${v(l.produto)}`,
    `Medidas: ${v(l.medidas)}`,
    `Quantidade: ${v(l.quantidade)}`,
    `Acabamento: ${v(l.acabamento)}`,
    `Prazo desejado: ${v(l.prazo_desejado)}`,
    `Tem arte: ${l.tem_arte === null ? '-' : (l.tem_arte ? 'sim' : 'não')}`,
    `Observações: ${v(l.observacoes)}`,
    `Conversa: ${v(l.resumo)}`,
    ...(l.pedido_novo ? [`Pedido novo: ${l.pedido_novo}`] : []),
    ...(l.transferido_motivo ? [`Transferido: ${l.transferido_motivo}`] : []),
    '',
    `Lead: ${l.id}`,
  ].join('\n'),
};
if (!l.trello_card_id) card.idList = listas.novo;
else if (x.mover) card.idList = listas.interessado;
else if (!x.usou_tools) return []; // nada mudou
return [{ json: { card, card_id: l.trello_card_id } }];
