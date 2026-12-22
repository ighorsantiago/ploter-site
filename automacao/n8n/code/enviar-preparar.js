// Entrada: { para: 'cliente' | 'dono', telefone?, texto }. saida: 0 = Evolution, 1 = simulado (Telegram), 2 = nada.
const cfg = Object.fromEntries($('Ler config').all().map((i) => [i.json.chave, i.json.valor]));
const out = [];
for (const { json: e } of $('Entrada').all()) {
  const telefone = e.para === 'dono' ? cfg.OWNER_WHATSAPP : e.telefone;
  if (!cfg.EVOLUTION_API_URL || !cfg.EVOLUTION_INSTANCE) {
    // Antes do chip: aviso ao dono vai para o Telegram do admin; resposta ao cliente fica só em conversas.
    out.push({ json: { saida: e.para === 'dono' ? 1 : 2, texto: `🧪 [simulado, iria para o WhatsApp do dono]\n\n${e.texto}` } });
    continue;
  }
  const url = `${cfg.EVOLUTION_API_URL.replace(/\/+$/, '')}/message/sendText/${encodeURIComponent(cfg.EVOLUTION_INSTANCE)}`;
  const blocos = e.para === 'dono' ? [e.texto] : dividir(e.texto);
  for (const text of blocos) out.push({ json: { saida: 0, url, number: telefone, text } });
}
return out;

// Blocos de até ~300 caracteres, quebrando em parágrafo, frase ou espaço.
function dividir(t, max = 300) {
  const partes = [];
  let resto = t.trim();
  while (resto.length > max) {
    const j = resto.slice(0, max);
    const p = [j.lastIndexOf('\n'), Math.max(j.lastIndexOf('. '), j.lastIndexOf('? '), j.lastIndexOf('! ')) + 1, j.lastIndexOf(' ')].find((i) => i > 80) ?? max;
    partes.push(resto.slice(0, p).trim());
    resto = resto.slice(p).trim();
  }
  if (resto) partes.push(resto);
  return partes;
}
