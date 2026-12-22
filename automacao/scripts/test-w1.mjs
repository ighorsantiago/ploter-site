#!/usr/bin/env node
// Ploter.com · Teste da etapa 1: manda ao webhook do W1 mensagens no formato
// da Evolution API (messages.upsert) e confere banco, Trello e execuções.
//
// Casos: mensagem nova, a MESMA mensagem de novo (duplicada), segunda mensagem
// do mesmo número, grupo, fromMe e reação (estes três não podem criar nada).
//
// Roda com um modelo inexistente na config (restaurado no fim): testa o encanamento
// sem gastar cota do Groq. O admin recebe um alerta de IA fora do ar, é esperado.
//
// Uso:  node automacao/scripts/test-w1.mjs            roda e confere (mantém os dados)
//       node automacao/scripts/test-w1.mjs --limpar   apaga lead, card e mensagens de teste

import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const envPath = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../.env');
if (existsSync(envPath)) process.loadEnvFile(envPath);
const env = (k) => (process.env[k] ?? '').trim();

const TEL = '5521900009999'; // número fictício só de teste
const sb = { url: env('SUPABASE_URL').replace(/\/+$/, ''), key: env('SUPABASE_SERVICE_ROLE_KEY') };
const n8n = { url: env('N8N_URL').replace(/\/+$/, ''), key: env('N8N_API_KEY') };
const trello = (p) => `https://api.trello.com/1${p}${p.includes('?') ? '&' : '?'}key=${env('TRELLO_API_KEY')}&token=${env('TRELLO_TOKEN')}`;
const webhook = `${n8n.url}/webhook/ploter/w1/${env('N8N_WEBHOOK_TOKEN')}`;

const rest = async (method, p, body) => {
  const r = await fetch(`${sb.url}/rest/v1${p}`, {
    method,
    headers: { apikey: sb.key, Authorization: `Bearer ${sb.key}`, 'Content-Type': 'application/json', Prefer: 'return=representation' },
    body: body ? JSON.stringify(body) : undefined,
  });
  const t = await r.text();
  if (!r.ok) throw new Error(`${method} ${p} → ${r.status} ${t}`);
  return t ? JSON.parse(t) : null;
};

async function limpar() {
  const leads = await rest('GET', `/leads?telefone=eq.${TEL}&select=id,trello_card_id`);
  for (const l of leads) {
    if (l.trello_card_id) await fetch(trello(`/cards/${l.trello_card_id}`), { method: 'DELETE' });
    await rest('DELETE', `/arquivos?lead_id=eq.${l.id}`);
    await rest('DELETE', `/leads?id=eq.${l.id}`);
  }
  await rest('DELETE', '/mensagens_processadas?message_id=like.TESTE-*');
  await rest('DELETE', `/mensagens_bot?telefone=eq.${TEL}`);
  console.log(`limpo: ${leads.length} lead(s) de teste, cards e mensagens TESTE-*`);
}

if (process.argv.includes('--limpar')) {
  await limpar();
  process.exit(0);
}

const run = Date.now().toString(36);
const msg = (id, { jid = `${TEL}@s.whatsapp.net`, fromMe = false, message = { conversation: 'oi, quero um orçamento' } } = {}) => ({
  event: 'messages.upsert',
  instance: 'teste',
  data: { key: { remoteJid: jid, fromMe, id }, pushName: 'Teste Claude', message, messageType: Object.keys(message)[0], messageTimestamp: Math.floor(Date.now() / 1000) },
});
const post = async (label, payload) => {
  const r = await fetch(webhook, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
  console.log(`  enviado: ${label.padEnd(28)} → HTTP ${r.status}`);
};

await limpar(); // começa do zero
const [{ valor: modelo }] = await rest('GET', '/config?chave=eq.GROQ_LLM_MODEL');
const trocarModelo = (valor) => rest('PATCH', '/config?chave=eq.GROQ_LLM_MODEL', { valor });
const inicio = new Date().toISOString();
await trocarModelo('modelo-inexistente');
try {
console.log('\nEnviando:');
const id1 = `TESTE-${run}-1`;
await post('mensagem nova', msg(id1));
await new Promise((r) => setTimeout(r, 300));
await post('mesma mensagem (duplicada)', msg(id1));
await new Promise((r) => setTimeout(r, 4000)); // deixa o card ser criado antes da 2ª mensagem
await post('2ª mensagem, mesmo número', msg(`TESTE-${run}-2`, { message: { extendedTextMessage: { text: 'é um banner' } } }));
await post('grupo', msg(`TESTE-${run}-3`, { jid: '120363000000000000@g.us' }));
await post('fromMe (dono/bot)', msg(`TESTE-${run}-4`, { fromMe: true }));
await post('reação', msg(`TESTE-${run}-5`, { message: { reactionMessage: { text: '👍' } } }));
await new Promise((r) => setTimeout(r, 25000)); // o W1 espera 6s antes de responder
} finally { await trocarModelo(modelo); }

console.log('\nConferindo:');
let falhas = 0;
const check = (ok, txt) => { console.log(`  ${ok ? 'ok   ' : 'FALHA'} ${txt}`); if (!ok) falhas++; };

const leads = await rest('GET', `/leads?telefone=eq.${TEL}&select=id,nome,status,trello_card_id`);
check(leads.length === 1, `1 lead para o número de teste (achei ${leads.length})`);
const lead = leads[0];
check(lead?.status === 'novo', `status do lead = novo (${lead?.status})`);
check(!!lead?.trello_card_id, 'lead tem trello_card_id');

const procs = await rest('GET', `/mensagens_processadas?message_id=like.TESTE-${run}-*&select=message_id`);
const ids = procs.map((p) => p.message_id).sort();
check(ids.length === 2 && ids[0].endsWith('-1') && ids[1].endsWith('-2'), `só as 2 mensagens do cliente foram processadas (${ids.map((i) => i.split('-').pop()).join(',') || 'nenhuma'})`);

const resp = lead ? await rest('GET', `/conversas?lead_id=eq.${lead.id}&papel=eq.assistant`) : [];
check(resp.length === 1, `2 mensagens seguidas, 1 resposta (${resp.length})`);

if (lead?.trello_card_id) {
  const card = await (await fetch(trello(`/cards/${lead.trello_card_id}?fields=name,idList,desc`))).json();
  const listas = JSON.parse(env('TRELLO_LIST_IDS_JSON'));
  check(card.idList === listas.novo, `card na coluna Novo contato ("${card.name}")`);
  check(card.desc?.includes(`Lead: ${lead.id}`), 'descrição do card tem o lead_id');
  const cards = await (await fetch(trello(`/lists/${listas.novo}/cards?fields=name`))).json();
  check(cards.filter((c) => c.name.startsWith('Teste Claude')).length === 1, 'só 1 card de teste na coluna');
}

const wfs = await (await fetch(`${n8n.url}/api/v1/workflows?limit=100`, { headers: { 'X-N8N-API-KEY': n8n.key } })).json();
const w1 = wfs.data.find((w) => w.name === 'Ploter - W1 Recepção WhatsApp');
const ex = await (await fetch(`${n8n.url}/api/v1/executions?workflowId=${w1.id}&limit=20`, { headers: { 'X-N8N-API-KEY': n8n.key } })).json();
const recentes = ex.data.filter((e) => e.startedAt >= inicio);
const erros = recentes.filter((e) => e.status === 'error');
check(recentes.length === 6 && erros.length === 0, `execuções do W1: ${recentes.length} (esperado 6), com erro: ${erros.length}`);
for (const e of erros) console.log(`        execução com erro: ${n8n.url}/workflow/${w1.id}/executions/${e.id}`);

console.log(falhas ? `\n${falhas} verificação(ões) falharam.` : '\nTudo certo. Para apagar os dados de teste: node automacao/scripts/test-w1.mjs --limpar');
process.exit(falhas ? 1 : 0);
