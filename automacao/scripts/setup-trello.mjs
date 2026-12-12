#!/usr/bin/env node
// Ploter.com · Etapa 0: prepara o board do Trello (SPEC seção 4).
//
// - Usa TRELLO_BOARD_ID se existir; senão cria o board "Gráfica - Pedidos".
// - Garante as 8 colunas na ordem certa (não duplica as que já existem).
// - Tenta criar o custom field de texto "lead_id" (opcional: o vínculo
//   card ↔ lead é leads.trello_card_id; o campo só exige o Power-Up oficial).
// - Imprime as linhas para colar no .env.
//
// Uso:  node automacao/scripts/setup-trello.mjs
// Lê automacao/.env (TRELLO_API_KEY, TRELLO_TOKEN, TRELLO_BOARD_ID opcional).

import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const envPath = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../.env');
if (existsSync(envPath)) process.loadEnvFile(envPath);

const { TRELLO_API_KEY, TRELLO_TOKEN } = process.env;
let boardId = process.env.TRELLO_BOARD_ID?.trim();

if (!TRELLO_API_KEY || !TRELLO_TOKEN) {
  console.error('Faltam TRELLO_API_KEY e/ou TRELLO_TOKEN em automacao/.env');
  console.error('Gere em https://trello.com/power-ups/admin (API key) e no link de token da mesma página.');
  process.exit(1);
}

const BOARD_NAME = 'Gráfica - Pedidos';
// chave (= leads.status) → nome da coluna, na ordem do board
const LISTS = [
  ['novo', 'Novo contato'],
  ['interessado', 'Interessado'],
  ['orcamento', 'Orçamento enviado'],
  ['aguardando', 'Aguardando sinal/arquivo'],
  ['producao', 'Em produção'],
  ['pronto', 'Pronto para retirada'],
  ['entregue', 'Entregue'],
  ['perdido', 'Perdido'],
];
const CUSTOM_FIELD = 'lead_id';

async function trello(method, pathname, params = {}) {
  const url = new URL(`https://api.trello.com/1${pathname}`);
  url.searchParams.set('key', TRELLO_API_KEY);
  url.searchParams.set('token', TRELLO_TOKEN);
  const isBody = method !== 'GET';
  if (!isBody) for (const [k, v] of Object.entries(params)) url.searchParams.set(k, String(v));
  const res = await fetch(url, {
    method,
    headers: isBody ? { 'Content-Type': 'application/json' } : undefined,
    body: isBody ? JSON.stringify(params) : undefined,
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${method} ${pathname} → ${res.status}: ${text}`);
  return text ? JSON.parse(text) : null;
}

// 1. Board
if (boardId) {
  const board = await trello('GET', `/boards/${boardId}`, { fields: 'name,url' });
  boardId = board.id; // aceita shortLink e normaliza para o id completo
  console.log(`Board existente: ${board.name} (${board.url})`);
} else {
  const board = await trello('POST', '/boards/', { name: BOARD_NAME, defaultLists: false, prefs_permissionLevel: 'private' });
  boardId = board.id;
  console.log(`Board criado: ${board.name} (${board.url})`);
}

// 2. Colunas: reaproveita pelo nome, cria as que faltam, acerta a ordem
const existing = await trello('GET', `/boards/${boardId}/lists`, { filter: 'open', fields: 'name,pos' });
const byName = new Map(existing.map((l) => [l.name.trim().toLowerCase(), l]));
const listIds = {};
for (const [i, [key, name]] of LISTS.entries()) {
  const pos = (i + 1) * 1024;
  const found = byName.get(name.toLowerCase());
  if (found) {
    if (found.pos !== pos) await trello('PUT', `/lists/${found.id}`, { pos });
    listIds[key] = found.id;
    console.log(`  coluna ok:     ${name}`);
  } else {
    const list = await trello('POST', '/lists', { name, idBoard: boardId, pos });
    listIds[key] = list.id;
    console.log(`  coluna criada: ${name}`);
  }
}
const extras = existing.filter((l) => !LISTS.some(([, n]) => n.toLowerCase() === l.name.trim().toLowerCase()));
if (extras.length) console.log(`  aviso: colunas fora da SPEC no board: ${extras.map((l) => l.name).join(', ')}`);

// 3. Custom field lead_id
let fieldId;
const fields = await trello('GET', `/boards/${boardId}/customFields`);
const field = fields.find((f) => f.name === CUSTOM_FIELD);
if (field) {
  fieldId = field.id;
  console.log(`  custom field ok: ${CUSTOM_FIELD}`);
} else {
  try {
    const created = await trello('POST', '/customFields', {
      idModel: boardId,
      modelType: 'board',
      name: CUSTOM_FIELD,
      type: 'text',
      pos: 'bottom',
      display_cardFront: false,
    });
    fieldId = created.id;
    console.log(`  custom field criado: ${CUSTOM_FIELD}`);
  } catch (err) {
    // Opcional: o vínculo card ↔ lead usa leads.trello_card_id. O campo só
    // deixa o lead_id visível no card, se o Power-Up oficial estiver ligado.
    console.log(`  custom field "${CUSTOM_FIELD}" não criado (opcional): ${err.message.split('→').pop().trim()}`);
  }
}

// 4. Saída para o .env
console.log('\nCole no automacao/.env:\n');
console.log(`TRELLO_BOARD_ID=${boardId}`);
console.log(`TRELLO_LIST_IDS_JSON=${JSON.stringify(listIds)}`);
console.log(`TRELLO_CUSTOM_FIELD_LEAD_ID=${fieldId ?? ''}`);
