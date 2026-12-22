// Decide o próximo passo do laço: 0 = executar ferramentas, 1 = finalizar.
const { ia, ...estado } = $input.first().json;
const calls = ia.ok ? (ia.message.tool_calls ?? []) : [];
if (calls.length && estado.passo < 4) {
  return [{ json: { ...estado, saida: 0, calls, messages: [...estado.messages, { role: 'assistant', content: ia.message.content ?? '', tool_calls: calls }] } }];
}
const texto = ia.ok ? limpar(ia.message.content ?? '') : '';
return [{ json: { ...estado, saida: 1, texto, falha: texto ? null : (ia.motivo ?? 'resposta vazia') } }];

// Tira o que não cabe numa mensagem de WhatsApp: markdown, travessão, caracteres
// invisíveis, marcação entre colchetes no fim e palavra repetida em sequência.
function limpar(t) {
  return t.replace(/[\u200B-\u200F\u2060\uFEFF]/g, '').replace(/\u2011/g, '-').replace(/[\u00A0\u2000-\u200A\u202F]/g, ' ')
    .replace(/\*\*/g, '').replace(/\s*—\s*/g, ', ').replace(/\s*\[[^\]]*\]\s*$/, '')
    .replace(/(^|[^\p{L}])(\p{L}{4,})(?: \2)+(?!\p{L})/giu, '$1$2').replace(/ {2,}/g, ' ').trim();
}
