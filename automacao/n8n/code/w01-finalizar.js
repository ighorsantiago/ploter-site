// Falha da IA → mensagem padrão T0. O cliente nunca fica sem resposta.
const e = $input.first().json;
const ctx = $('Contexto').first().json;
const cfg = $('Definir rota').first().json.cfg;
let texto = e.texto || ctx.t0;
// Aviso de horário por código, na primeira resposta: o modelo às vezes esquecia.
if (ctx.fora_do_horario && !ctx.historico.some((m) => m.role === 'assistant')) {
  texto = `Nosso atendimento é ${cfg.HORARIO_TEXTO}, mas já vou deixando seu pedido anotado para o primeiro horário.\n\n${texto}`;
}
// O card pode ter sido criado nesta execução
const card = $('Gravar card no lead').isExecuted ? $('Gravar card no lead').first().json.trello_card_id : e.lead.trello_card_id;
return [{ json: { ...e, messages: undefined, tools: undefined, texto, lead: { ...e.lead, trello_card_id: card } } }];
