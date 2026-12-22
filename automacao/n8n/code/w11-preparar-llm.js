const cfg = Object.fromEntries($('Ler config').all().map((i) => [i.json.chave, i.json.valor]));
const e = $('Entrada').first().json;
return [{ json: {
  timeout: Number(cfg.IA_TIMEOUT_SEGUNDOS || 20) * 1000,
  body: {
    model: cfg.GROQ_LLM_MODEL, messages: e.messages, temperature: 0.3, max_completion_tokens: 1000, reasoning_effort: 'low',
    ...(e.tools ? { tools: e.tools, tool_choice: e.passo === 0 ? 'required' : (e.passo ?? 0) >= 3 ? 'none' : 'auto' } : {}),
    ...(e.json ? { response_format: { type: 'json_object' } } : {}),
  },
} }];
