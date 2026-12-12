#!/usr/bin/env node
// Ploter.com · Copia a configuração NÃO secreta do automacao/.env para a
// tabela `config` do Supabase (lida pelos workflows do n8n).
//
// - Só as chaves listadas em CONFIG abaixo; segredos nunca vão para a tabela.
// - Valores vazios ou "[PREENCHER...]" viram null.
// - Upsert: pode rodar sempre que mudar o .env.
//
// Uso:  node automacao/scripts/sync-config.mjs [--dry-run]

import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const envPath = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../.env');
if (existsSync(envPath)) process.loadEnvFile(envPath);
const dryRun = process.argv.includes('--dry-run');

const CONFIG = {
  NOME_GRAFICA: 'Nome da gráfica usado nos prompts e templates',
  NOME_DONO: 'Como os clientes chamam o dono',
  CIDADE_BAIRRO: 'Cidade/bairro da gráfica',
  DADOS_GRAFICA: 'Endereço completo, entrega, formas de pagamento (vai no prompt do agente)',
  HORARIO_ATENDIMENTO: 'Horário comercial, formato: seg-sex 08:00-18:00; sab 08:00-12:00',
  HORARIO_TEXTO: 'Horário por extenso para mensagens ao cliente',
  TZ: 'Fuso horário',
  BOT_WHATSAPP: 'Número da empresa conectado ao bot (E.164 sem +)',
  WHATSAPP_PUBLICO: 'Número divulgado ao público (E.164 sem +)',
  OWNER_WHATSAPP: 'WhatsApp pessoal do dono, recebe avisos (E.164 sem +)',
  APPROVER_TELEGRAM_CHAT_ID: 'Chat do Telegram que aprova conteúdo',
  ADMIN_TELEGRAM_CHAT_ID: 'Chat do Telegram que recebe alertas técnicos',
  PAUSA_BOT_HORAS: 'Horas que o bot fica pausado depois que o dono responde',
  LEMBRETE_DONO_HORAS: 'Horas até lembrar o dono de um lead interessado',
  AVALIACAO_ATRASO_HORAS: 'Horas depois da entrega para pedir avaliação',
  RESUMO_HORARIO: 'Horário do resumo diário ao dono',
  LEMBRETE_AVISO_PRONTO_HORAS: 'Horas até lembrar o dono de confirmar o "pronto"',
  PUBLICAR_HORARIOS: 'Horários da fila de publicação',
  EVOLUTION_API_URL: 'URL da Evolution API',
  EVOLUTION_INSTANCE: 'Nome da instância na Evolution API',
  TRELLO_BOARD_ID: 'ID do board Gráfica - Pedidos',
  TRELLO_LIST_IDS_JSON: 'IDs das colunas do Trello por status (JSON)',
  TRELLO_CUSTOM_FIELD_LEAD_ID: 'ID do custom field lead_id (opcional)',
  GROQ_LLM_MODEL: 'Modelo de texto do Groq',
  GROQ_STT_MODEL: 'Modelo de transcrição do Groq',
  OPENAI_LLM_MODEL: 'Modelo de texto da OpenAI (reserva)',
  OPENAI_STT_MODEL: 'Modelo de transcrição da OpenAI (reserva)',
  OPENAI_BUDGET_USD: 'Teto mensal estimado da OpenAI em US$',
  OPENAI_ALERTA_PCT: 'Percentual do teto para o alerta laranja',
  IA_TIMEOUT_SEGUNDOS: 'Timeout de cada chamada de IA',
  PRECO_OPENAI_LLM_ENTRADA_POR_M: 'US$ por 1M tokens de entrada (estimativa)',
  PRECO_OPENAI_LLM_SAIDA_POR_M: 'US$ por 1M tokens de saída (estimativa)',
  PRECO_OPENAI_STT_POR_MIN: 'US$ por minuto de transcrição (estimativa)',
  IG_USER_ID: 'ID do usuário Instagram',
  GBP_ACCOUNT_ID: 'Google Business Profile: account id',
  GBP_LOCATION_ID: 'Google Business Profile: location id',
  GOOGLE_REVIEW_URL: 'Link curto de avaliação no Google',
};

const clean = (v) => {
  const s = (v ?? '').trim();
  return !s || s.startsWith('[PREENCHER') ? null : s;
};

const rows = Object.entries(CONFIG).map(([chave, descricao]) => ({ chave, valor: clean(process.env[chave]), descricao }));

if (rows.find((r) => r.chave === 'TRELLO_LIST_IDS_JSON')?.valor) {
  JSON.parse(rows.find((r) => r.chave === 'TRELLO_LIST_IDS_JSON').valor); // falha cedo se o JSON estiver quebrado
}

for (const r of rows) console.log(`${r.valor === null ? '  (vazio)' : '         '} ${r.chave}${r.valor === null ? '' : ` = ${r.valor.length > 60 ? r.valor.slice(0, 57) + '...' : r.valor}`}`);
if (dryRun) process.exit(0);

const url = process.env.SUPABASE_URL?.trim().replace(/\/+$/, '');
const key = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
if (!url || !key) {
  console.error('Faltam SUPABASE_URL e/ou SUPABASE_SERVICE_ROLE_KEY em automacao/.env');
  process.exit(1);
}

const res = await fetch(`${url}/rest/v1/config?on_conflict=chave`, {
  method: 'POST',
  headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', Prefer: 'resolution=merge-duplicates,return=minimal' },
  body: JSON.stringify(rows),
});
if (!res.ok) {
  console.error(`Erro ao gravar config: ${res.status} ${await res.text()}`);
  process.exit(1);
}
console.log(`\n${rows.length} chaves gravadas em config (${rows.filter((r) => r.valor === null).length} vazias).`);
