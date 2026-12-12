#!/usr/bin/env node
// Ploter.com · Cria no n8n (pela API) as Credentials da automação a partir do
// automacao/.env. Os segredos vão direto do .env para o n8n, que os guarda
// criptografados; nada é impresso nem versionado.
//
// - Nome de cada credential: "Ploter - <serviço>".
// - Já existe com esse nome → não mexe (para trocar a chave, apague no n8n e rode de novo).
// - Variável vazia → pula (ex.: Groq/OpenAI antes de ter as chaves).
//
// Uso:  node automacao/scripts/setup-n8n-credentials.mjs

import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const envPath = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../.env');
if (existsSync(envPath)) process.loadEnvFile(envPath);
const env = (k) => (process.env[k] ?? '').trim();

const base = env('N8N_URL').replace(/\/+$/, '');
const apiKey = env('N8N_API_KEY');
if (!base || !apiKey) {
  console.error('Faltam N8N_URL e/ou N8N_API_KEY em automacao/.env');
  process.exit(1);
}
const headers = { 'X-N8N-API-KEY': apiKey, 'Content-Type': 'application/json', accept: 'application/json' };

const host = (u) => { try { return new URL(u).hostname; } catch { return ''; } };
// Restringe cada credential ao domínio do serviço quando usada no nó HTTP Request
// (o schema do n8n exige escolher; "domains" é o mais restrito que funciona).
const only = (...domains) => ({ allowedHttpRequestDomains: 'domains', allowedDomains: domains.filter(Boolean).join(',') });

const CREDENTIALS = [
  { name: 'Ploter - Supabase', type: 'supabaseApi', needs: ['SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY'],
    data: () => ({ host: env('SUPABASE_URL').replace(/\/+$/, ''), serviceRole: env('SUPABASE_SERVICE_ROLE_KEY'), ...only(host(env('SUPABASE_URL'))) }) },
  { name: 'Ploter - Telegram', type: 'telegramApi', needs: ['TELEGRAM_BOT_TOKEN'],
    data: () => ({ accessToken: env('TELEGRAM_BOT_TOKEN') }) },
  { name: 'Ploter - Trello', type: 'trelloApi', needs: ['TRELLO_API_KEY', 'TRELLO_TOKEN'],
    data: () => ({ apiKey: env('TRELLO_API_KEY'), apiToken: env('TRELLO_TOKEN'), ...only('api.trello.com') }) },
  { name: 'Ploter - Groq', type: 'groqApi', needs: ['GROQ_API_KEY'],
    data: () => ({ apiKey: env('GROQ_API_KEY'), ...only('api.groq.com') }) },
  { name: 'Ploter - OpenAI', type: 'openAiApi', needs: ['OPENAI_API_KEY'],
    data: () => ({ apiKey: env('OPENAI_API_KEY'), ...only('api.openai.com') }) },
  // Evolution API: header "apikey" nas chamadas HTTP Request
  { name: 'Ploter - Evolution', type: 'httpHeaderAuth', needs: ['EVOLUTION_API_KEY', 'EVOLUTION_API_URL'],
    data: () => ({ name: 'apikey', value: env('EVOLUTION_API_KEY'), ...only(host(env('EVOLUTION_API_URL'))) }) },
];

async function api(method, pathname, body) {
  const res = await fetch(`${base}/api/v1${pathname}`, { method, headers, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text();
  if (!res.ok) throw new Error(`${method} ${pathname} → ${res.status}: ${text.slice(0, 300)}`);
  return text ? JSON.parse(text) : null;
}

const existing = new Map();
let cursor;
do {
  const page = await api('GET', `/credentials?limit=100${cursor ? `&cursor=${cursor}` : ''}`);
  for (const c of page.data) existing.set(c.name, c);
  cursor = page.nextCursor;
} while (cursor);

const result = {};
for (const c of CREDENTIALS) {
  const missing = c.needs.filter((k) => !env(k));
  if (existing.has(c.name)) {
    result[c.name] = existing.get(c.name).id;
    console.log(`  ok (já existe):  ${c.name}`);
  } else if (missing.length) {
    console.log(`  pulada:          ${c.name} (falta ${missing.join(', ')})`);
  } else {
    const created = await api('POST', '/credentials', { name: c.name, type: c.type, data: c.data() });
    result[c.name] = created.id;
    console.log(`  criada:          ${c.name}`);
  }
}

console.log('\nIDs (usados ao montar os workflows):');
for (const [name, id] of Object.entries(result)) console.log(`  ${id}  ${name}`);
