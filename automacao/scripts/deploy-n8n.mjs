#!/usr/bin/env node
// Ploter.com · Publica os workflows de automacao/n8n/workflows no n8n (pela API).
//
// - Cria ou atualiza pelo nome (todos começam com "Ploter -"); nunca toca em outros workflows.
// - Credentials são referenciadas por nome no JSON e resolvidas para o id aqui.
//   Credential que ainda não existe (ex.: Evolution antes do chip) → o nó vai desativado.
// - Placeholders substituídos a partir do .env:
//     __SUPABASE_URL__  __WEBHOOK_TOKEN__  __ADMIN_TELEGRAM_CHAT_ID__  __WF_ID:<nome do workflow>__
// - "@file:code/x.js" num parâmetro é trocado pelo conteúdo de automacao/n8n/code/x.js.
// - "ativar": true no JSON → workflow fica ativo.
//
// Uso:  node automacao/scripts/deploy-n8n.mjs [w01-recepcao ...]   (sem argumentos = todos, na ordem abaixo)

import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const envPath = path.join(root, '.env');
if (existsSync(envPath)) process.loadEnvFile(envPath);
const env = (k) => (process.env[k] ?? '').trim();

// Ordem importa: o W10 precisa existir antes de quem o usa como errorWorkflow.
const ORDEM = ['w10-alertas-erro', 'enviar-whatsapp', 'w11-roteador-ia', 'w02-aviso-dono', 'w01-recepcao', 'manutencao'];
const alvo = process.argv.slice(2).length ? process.argv.slice(2) : ORDEM;

const base = env('N8N_URL').replace(/\/+$/, '');
const headers = { 'X-N8N-API-KEY': env('N8N_API_KEY'), 'Content-Type': 'application/json', accept: 'application/json' };
for (const k of ['N8N_URL', 'N8N_API_KEY', 'SUPABASE_URL', 'N8N_WEBHOOK_TOKEN', 'ADMIN_TELEGRAM_CHAT_ID']) {
  if (!env(k)) { console.error(`Falta ${k} em automacao/.env`); process.exit(1); }
}

async function api(method, pathname, body) {
  const res = await fetch(`${base}/api/v1${pathname}`, { method, headers, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text();
  if (!res.ok) throw new Error(`${method} ${pathname} → ${res.status}: ${text.slice(0, 400)}`);
  return text ? JSON.parse(text) : null;
}
async function listAll(pathname) {
  const out = [];
  let cursor;
  do {
    const page = await api('GET', `${pathname}${pathname.includes('?') ? '&' : '?'}limit=100${cursor ? `&cursor=${cursor}` : ''}`);
    out.push(...page.data);
    cursor = page.nextCursor;
  } while (cursor);
  return out;
}

const creds = new Map((await listAll('/credentials')).map((c) => [c.name, c]));
const workflows = new Map((await listAll('/workflows')).map((w) => [w.name, w]));

for (const nome of alvo) {
  const file = path.join(root, 'n8n/workflows', `${nome}.json`);
  let raw = readFileSync(file, 'utf8')
    .replaceAll('__SUPABASE_URL__', env('SUPABASE_URL').replace(/\/+$/, ''))
    .replaceAll('__WEBHOOK_TOKEN__', env('N8N_WEBHOOK_TOKEN'))
    .replaceAll('__ADMIN_TELEGRAM_CHAT_ID__', env('ADMIN_TELEGRAM_CHAT_ID'))
    .replace(/__WF_ID:([^_]+?)__/g, (_, wf) => {
      const w = workflows.get(wf);
      if (!w) throw new Error(`${nome}: workflow "${wf}" não existe no n8n (publique antes)`);
      return w.id;
    });
  const wf = JSON.parse(raw);
  const { ativar, name } = wf; // chaves extras (ativar, _nota) não vão para a API

  for (const node of wf.nodes) {
    for (const [k, v] of Object.entries(node.parameters)) {
      if (typeof v === 'string' && v.startsWith('@file:')) node.parameters[k] = readFileSync(path.join(root, 'n8n', v.slice(6)), 'utf8');
    }
    for (const [tipo, ref] of Object.entries(node.credentials ?? {})) {
      const c = creds.get(ref.name);
      if (c) node.credentials[tipo] = { id: c.id, name: c.name };
      else {
        delete node.credentials[tipo];
        node.disabled = true;
        console.log(`  aviso: "${node.name}" desativado (falta a credential "${ref.name}")`);
      }
    }
    if (node.credentials && !Object.keys(node.credentials).length) delete node.credentials;
  }

  const payload = { name, nodes: wf.nodes, connections: wf.connections, settings: wf.settings ?? {} };
  const existente = workflows.get(name);
  let id;
  if (existente) {
    id = existente.id;
    await api('PUT', `/workflows/${id}`, payload);
    console.log(`atualizado: ${name} (${id})`);
  } else {
    id = (await api('POST', '/workflows', payload)).id;
    console.log(`criado:     ${name} (${id})`);
  }
  workflows.set(name, { id, name });

  if (ativar) {
    await api('POST', `/workflows/${id}/activate`);
    console.log('  ativo');
  }
  for (const node of wf.nodes.filter((n) => n.type === 'n8n-nodes-base.webhook')) {
    console.log(`  webhook: ${base}/webhook/${node.parameters.path.replace(env('N8N_WEBHOOK_TOKEN'), '<N8N_WEBHOOK_TOKEN>')}`);
  }
}
