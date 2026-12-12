#!/usr/bin/env node
// Ploter.com · Etapa 0: descobre o chat id do Telegram para
// APPROVER_TELEGRAM_CHAT_ID / ADMIN_TELEGRAM_CHAT_ID.
//
// 1. Crie o bot no @BotFather e ponha o token em TELEGRAM_BOT_TOKEN (automacao/.env).
// 2. Mande qualquer mensagem para o bot pelo seu Telegram.
// 3. Rode:  node automacao/scripts/telegram-chat-id.mjs
//
// Use antes de configurar o webhook no n8n: com webhook ativo o getUpdates não funciona.

import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const envPath = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../.env');
if (existsSync(envPath)) process.loadEnvFile(envPath);

const token = process.env.TELEGRAM_BOT_TOKEN;
if (!token) {
  console.error('Falta TELEGRAM_BOT_TOKEN em automacao/.env');
  process.exit(1);
}

const res = await fetch(`https://api.telegram.org/bot${token}/getUpdates`);
const data = await res.json();
if (!data.ok) {
  console.error(`Erro do Telegram: ${data.description}`);
  process.exit(1);
}

const chats = new Map();
for (const u of data.result) {
  const msg = u.message ?? u.edited_message ?? u.callback_query?.message;
  if (msg?.chat) chats.set(msg.chat.id, msg.chat);
}

if (!chats.size) {
  console.log('Nenhuma mensagem encontrada. Mande um "oi" para o bot e rode de novo.');
  process.exit(0);
}

for (const [id, chat] of chats) {
  const nome = chat.title ?? [chat.first_name, chat.last_name].filter(Boolean).join(' ');
  console.log(`${id}\t${chat.type}\t${nome}${chat.username ? ` (@${chat.username})` : ''}`);
}
