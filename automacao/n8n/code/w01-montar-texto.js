// Texto que entra na memória da conversa, conforme o tipo de mensagem.
const m = $('Seguir?').first().json;
let texto = (m.texto ?? '').trim();
if (m.tipo === 'audio') {
  const ia = m.base64 ? $input.first().json.ia : null;
  const t = ia?.ok ? ia.texto.trim() : '';
  texto = t.split(/\s+/).filter(Boolean).length >= 3 ? `[áudio transcrito] ${t}` : '[áudio não compreendido]';
} else if (m.tipo === 'imagem' || m.tipo === 'documento') {
  const salvo = m.base64 && $('Registrar arquivo').isExecuted;
  const nome = m.arquivo ?? 'imagem';
  texto = `${salvo ? '[cliente enviou arquivo: ' : '[falha ao salvar arquivo: '}${nome}] ${texto}`.trim();
} else if (m.tipo !== 'texto') {
  texto = `[cliente enviou mídia] ${texto}`.trim();
}
if (!texto) return [];
return [{ json: { lead_id: m.lead.id, papel: 'user', conteudo: texto, message_id: m.message_id } }];
