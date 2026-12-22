// Classifica a resposta do Groq. saida: 0 = terminou, 1 = tentar de novo.
// A reserva da OpenAI entra aqui (saida 2) quando a chave existir.
const audio = $('Entrada').first().json.operacao === 'transcricao';
const cfg = Object.fromEntries($('Ler config').all().map((i) => [i.json.chave, i.json.valor]));
const r = $input.first().json;
const status = r.statusCode ?? 0;
const body = r.body ?? {};
const recuperada = recuperar(body.error?.failed_generation);
if (!audio && status === 400 && recuperada) body.choices = [{ message: recuperada }];
const erro = body.error?.message ?? r.error?.message ?? null;
const ok = audio ? status === 200 && typeof body.text === 'string' : !!body.choices?.[0]?.message;

const motivo = ok ? null : status === 429 ? '429' : status >= 500 ? '5xx' : status === 0 ? 'timeout' : `erro ${status}`;
const espera = Math.ceil(Number(r.headers?.['retry-after'] ?? 1)) + 1;
// 429 por minuto passa em segundos; 400 costuma ser tool call malformada pelo modelo.
// Timeout já custou 20s ao cliente: só uma nova tentativa.
const limite = motivo === 'timeout' ? 1 : 4;
if (!ok && $runIndex < limite && espera <= 25 && ['429', '5xx', 'timeout', 'erro 400'].includes(motivo)) {
  return [{ json: { saida: 1, espera }, binary: audio ? $('Preparar áudio').first().binary : undefined }];
}

return [{ json: {
  saida: 0,
  ia: ok
    ? { ok, provedor: 'groq', ...(audio ? { texto: body.text } : { message: body.choices[0].message }) }
    : { ok, motivo: `Groq: ${motivo}${erro ? ' (' + String(erro).slice(0, 200) + ')' : ''}` },
  uso: {
    provedor: 'groq', modelo: audio ? cfg.GROQ_STT_MODEL : cfg.GROQ_LLM_MODEL, tipo: audio ? 'transcricao' : 'llm',
    workflow: $('Entrada').first().json.workflow ?? null,
    tokens_entrada: body.usage?.prompt_tokens ?? null, tokens_saida: body.usage?.completion_tokens ?? null,
    segundos_audio: audio ? (body.duration ?? null) : null, custo_estimado_usd: 0,
    motivo_fallback: ['429', '5xx', 'timeout'].includes(motivo) ? motivo : null,
  },
} }];

// Quando o modelo erra o formato da ferramenta, o Groq responde 400 mas devolve o que
// ele escreveu, ex.: '[registrar_dados_lead {"produto":"banner"}] Quantas unidades?' ou
// '{"name": "registrar_dados_lead", "arguments": {...}}'. Dá para aproveitar a chamada.
function recuperar(texto) {
  if (!texto) return null;
  const nomes = ($('Entrada').first().json.tools ?? []).map((t) => t.function.name);
  const chamada = (name, args) => ({ role: 'assistant', content: '', tool_calls: [{ id: `rec_${$runIndex}_${Date.now()}`, type: 'function', function: { name, arguments: JSON.stringify(args) } }] });
  const nome = nomes.find((n) => texto.includes(n));
  // Respondeu só em texto porque não havia dado novo. Insistir gera sempre o mesmo erro:
  // registra "nada novo", e no próximo passo ele responde já sabendo se o dono foi avisado.
  if (!nome) return /tool choice is required/i.test(body.error?.message ?? '') && nomes.includes('registrar_dados_lead')
    ? chamada('registrar_dados_lead', { pediu_orcamento: false }) : null;
  const depois = texto.slice(texto.indexOf(nome) + nome.length);
  const ini = depois.indexOf('{');
  for (let fim = depois.indexOf('}', ini); ini >= 0 && fim > 0; fim = depois.indexOf('}', fim + 1)) {
    try {
      const args = JSON.parse(depois.slice(ini, fim + 1));
      return chamada(nome, args);
    } catch { /* tenta a próxima chave */ }
  }
  return null;
}
