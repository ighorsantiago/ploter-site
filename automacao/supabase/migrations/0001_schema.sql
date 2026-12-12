-- =============================================================================
-- Ploter.com · Automação (SPEC seção 8)
-- Etapa 0: schema, RLS e templates iniciais.
-- Rodar no SQL Editor do Supabase (ou `supabase db push`).
-- Idempotente onde dá: pode rodar de novo sem quebrar.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Funções auxiliares
-- -----------------------------------------------------------------------------
create or replace function set_atualizado_em()
returns trigger
language plpgsql
as $$
begin
  new.atualizado_em := now();
  return new;
end;
$$;

-- -----------------------------------------------------------------------------
-- leads
-- -----------------------------------------------------------------------------
create table if not exists leads (
  id uuid primary key default gen_random_uuid(),
  telefone text unique not null,
  nome text,
  produto text,
  medidas text,
  quantidade int,
  acabamento text,
  prazo_desejado text,
  tem_arte boolean,
  observacoes text,
  resumo text,
  status text not null default 'novo'
    check (status in ('novo','interessado','orcamento','aguardando','producao','pronto','entregue','perdido')),
  trello_card_id text,
  notificado_em timestamptz,
  lembrete_enviado_em timestamptz,
  dono_assumiu_em timestamptz,
  transferido_motivo text
    check (transferido_motivo is null or transferido_motivo in ('reclamacao','pagamento','projeto_especial','pediu_humano','nao_entendi')),
  -- Timestamp de entrada em cada coluna (W4). A SPEC lista pronto_em/entregue_em
  -- e cita em_producao_em "etc."; os demais completam o conjunto.
  interessado_em timestamptz,
  orcamento_em timestamptz,
  aguardando_em timestamptz,
  em_producao_em timestamptz,
  pronto_em timestamptz,
  entregue_em timestamptz,
  perdido_em timestamptz,
  avaliacao_agendada_para timestamptz,
  avaliacao_pedida_em timestamptz,
  criado_em timestamptz default now(),
  atualizado_em timestamptz default now()
);

create index if not exists leads_status_idx on leads (status);
create index if not exists leads_trello_card_idx on leads (trello_card_id);
-- W7: seleção de avaliações pendentes
create index if not exists leads_avaliacao_idx on leads (avaliacao_agendada_para)
  where avaliacao_pedida_em is null;

drop trigger if exists leads_atualizado_em on leads;
create trigger leads_atualizado_em
  before update on leads
  for each row execute function set_atualizado_em();

-- -----------------------------------------------------------------------------
-- pausas (W3 handoff)
-- -----------------------------------------------------------------------------
create table if not exists pausas (
  telefone text primary key,
  ate timestamptz not null
);

-- -----------------------------------------------------------------------------
-- Idempotência de webhooks
-- -----------------------------------------------------------------------------
-- WhatsApp (W1): TTL de 7 dias, limpo por limpar_dedup().
create table if not exists mensagens_processadas (
  message_id text primary key,
  recebido_em timestamptz default now()
);
create index if not exists mensagens_processadas_recebido_idx on mensagens_processadas (recebido_em);

-- Trello (W4): deduplicar por action.id. A SPEC pede a deduplicação mas não
-- define a tabela; separada para não misturar IDs de origens diferentes.
create table if not exists acoes_trello_processadas (
  action_id text primary key,
  recebido_em timestamptz default now()
);
create index if not exists acoes_trello_processadas_recebido_idx on acoes_trello_processadas (recebido_em);

-- Mensagens enviadas pelo bot (W3: fromMe fora desta tabela = dono digitou)
create table if not exists mensagens_bot (
  message_id text primary key,
  telefone text not null,
  enviado_em timestamptz default now()
);
create index if not exists mensagens_bot_telefone_idx on mensagens_bot (telefone, enviado_em desc);

-- Limpeza periódica (chamar por cron no n8n, ex.: 1x por dia)
create or replace function limpar_dedup(dias int default 7)
returns void
language sql
as $$
  delete from mensagens_processadas where recebido_em < now() - make_interval(days => dias);
  delete from acoes_trello_processadas where recebido_em < now() - make_interval(days => dias);
  delete from pausas where ate < now() - interval '1 day';
$$;

-- -----------------------------------------------------------------------------
-- arquivos enviados por clientes
-- -----------------------------------------------------------------------------
create table if not exists arquivos (
  id uuid primary key default gen_random_uuid(),
  lead_id uuid references leads(id) on delete cascade,
  storage_path text not null,
  mime text,
  nome_original text,
  criado_em timestamptz default now()
);
create index if not exists arquivos_lead_idx on arquivos (lead_id);

-- -----------------------------------------------------------------------------
-- pedidos_foto (W5)
-- -----------------------------------------------------------------------------
create table if not exists pedidos_foto (
  id uuid primary key default gen_random_uuid(),
  lead_id uuid references leads(id) on delete cascade,
  message_id text unique,                 -- mensagem T2 enviada ao dono
  aviso_status text default 'aguardando'
    check (aviso_status in ('aguardando','enviado','cancelado')),
  foto_status text default 'aguardando'
    check (foto_status in ('aguardando','recebido','pulado','expirado')),
  lembrete_aviso_em timestamptz,
  lembrete_foto_em timestamptz,
  criado_em timestamptz default now()
);
create index if not exists pedidos_foto_pendentes_idx on pedidos_foto (criado_em)
  where aviso_status = 'aguardando' or foto_status = 'aguardando';

-- -----------------------------------------------------------------------------
-- conteudos (W6)
-- -----------------------------------------------------------------------------
create table if not exists conteudos (
  id uuid primary key default gen_random_uuid(),
  lead_id uuid references leads(id) on delete set null,
  midias text[] not null,                 -- URLs públicas
  tipo text not null check (tipo in ('imagem','video','carrossel')),
  legenda_instagram text,
  hashtags text[],
  post_google text,
  titulo_portfolio text,
  alt_text text,
  alerta_privacidade text,
  status text default 'rascunho'
    check (status in ('rascunho','em_aprovacao','aprovado','publicado','parcial','descartado')),
  regeneracoes int default 0,
  aprovado_por text,
  aprovado_em timestamptz,                -- ordem da fila de publicação
  ig_media_id text,
  google_post_name text,
  portfolio_id uuid,
  erro text,
  criado_em timestamptz default now()
);
create index if not exists conteudos_fila_idx on conteudos (aprovado_em) where status = 'aprovado';

-- -----------------------------------------------------------------------------
-- portfolio (lido pelo site com a chave anon)
-- -----------------------------------------------------------------------------
create table if not exists portfolio (
  id uuid primary key default gen_random_uuid(),
  titulo text,
  midia_url text,
  alt_text text,
  produto text,
  publicado_em timestamptz default now(),
  ativo boolean default true
);
create index if not exists portfolio_publicado_idx on portfolio (publicado_em desc) where ativo;

-- -----------------------------------------------------------------------------
-- avaliacoes do Google (W8)
-- -----------------------------------------------------------------------------
create table if not exists avaliacoes (
  review_id text primary key,
  nota int check (nota between 1 and 5),
  autor text,
  texto text,
  resposta_sugerida text,
  status text default 'pendente'
    check (status in ('pendente','aprovada','publicada','ignorada')),
  criado_em timestamptz default now()
);

-- -----------------------------------------------------------------------------
-- templates (editáveis sem mexer no n8n)
-- -----------------------------------------------------------------------------
create table if not exists templates (
  chave text primary key,                 -- T0..T5
  texto text not null
);

-- -----------------------------------------------------------------------------
-- IA: uso e controle de custo (W11)
-- -----------------------------------------------------------------------------
create table if not exists uso_ia (
  id bigint generated always as identity primary key,
  provedor text not null check (provedor in ('groq','openai')),
  modelo text not null,
  tipo text not null check (tipo in ('llm','transcricao')),
  workflow text,                          -- W1 | W6 | W8
  tokens_entrada int,
  tokens_saida int,
  segundos_audio numeric,
  custo_estimado_usd numeric(10,6) default 0,
  motivo_fallback text check (motivo_fallback is null or motivo_fallback in ('429','5xx','timeout')),
  criado_em timestamptz default now()
);
create index if not exists uso_ia_provedor_criado_idx on uso_ia (provedor, criado_em);

create table if not exists controle_ia (
  mes text primary key,                   -- 'YYYY-MM' no fuso America/Sao_Paulo
  alerta_80_enviado boolean default false,
  alerta_teto_enviado boolean default false,
  disjuntor_aberto boolean default false,
  episodio_inicio timestamptz,            -- null = fora da reserva
  ultima_chamada_openai timestamptz
);

-- Gasto estimado da OpenAI no mês corrente (fuso de São Paulo)
create or replace function gasto_openai_mes()
returns numeric
language sql
stable
as $$
  select coalesce(sum(custo_estimado_usd), 0)
  from uso_ia
  where provedor = 'openai'
    and criado_em >= (date_trunc('month', now() at time zone 'America/Sao_Paulo') at time zone 'America/Sao_Paulo');
$$;

-- -----------------------------------------------------------------------------
-- contatos_ignorados (opcional, começa vazia)
-- -----------------------------------------------------------------------------
create table if not exists contatos_ignorados (
  telefone text primary key,
  motivo text
);

-- -----------------------------------------------------------------------------
-- RLS: habilitada em tudo. O n8n usa service_role (ignora RLS).
-- O site lê só portfolio ativo.
-- -----------------------------------------------------------------------------
alter table leads                    enable row level security;
alter table pausas                   enable row level security;
alter table mensagens_processadas    enable row level security;
alter table acoes_trello_processadas enable row level security;
alter table mensagens_bot            enable row level security;
alter table arquivos                 enable row level security;
alter table pedidos_foto             enable row level security;
alter table conteudos                enable row level security;
alter table portfolio                enable row level security;
alter table avaliacoes               enable row level security;
alter table templates                enable row level security;
alter table uso_ia                   enable row level security;
alter table controle_ia              enable row level security;
alter table contatos_ignorados       enable row level security;

-- Grant explícito: não depende do grant padrão do Supabase para tabelas novas.
-- A policy abaixo continua limitando a leitura a ativo = true.
grant select on portfolio to anon, authenticated;

drop policy if exists portfolio_leitura_publica on portfolio;
create policy portfolio_leitura_publica on portfolio
  for select
  to anon, authenticated
  using (ativo = true);

-- Funções só para o backend
revoke execute on function limpar_dedup(int) from public;
revoke execute on function gasto_openai_mes() from public;

-- -----------------------------------------------------------------------------
-- Templates iniciais (SPEC seção 7). Não sobrescreve edições feitas depois.
-- -----------------------------------------------------------------------------
insert into templates (chave, texto) values
('T0', 'Oi! Recebi sua mensagem 😊 Já já te respondo por aqui.'),
('T1', E'🔔 Cliente interessado\n{nome} ({telefone})\n{resumo}\nPrazo: {prazo_desejado}\nArte: {tem_arte}\n\nResponder: https://wa.me/{telefone}\nCard: {link_trello}'),
('T2', E'📦 Trabalho do {nome} ({produto}) foi pra "Pronto".\n\n1️⃣ Posso avisar o cliente que tá pronto pra retirar? Responde SIM ou NÃO.\n2️⃣ Depois manda uma foto ou vídeo do trabalho respondendo ESTA mensagem, pra gente postar. Se não der, responde "pular".'),
('T3', E'Bom dia! Resumo da gráfica hoje:\n🆕 Novos contatos: {n_novo}\n🔥 Interessados: {n_interessado}\n📄 Orçamento enviado: {n_orcamento}\n⏳ Aguardando sinal/arquivo: {n_aguardando}\n🖨 Em produção: {n_producao}\n📦 Prontos para retirada: {n_pronto}\n\n{lista_interessados_sem_resposta}'),
('T4', E'Oi, {nome}! Seu pedido ({produto}) já tá pronto 🎉\nPode retirar em {endereco}, {horario_texto}.\n{linha_valor_restante}'),
('T5', E'Oi, {nome}! Aqui é da {NOME_GRAFICA}. Obrigado por fazer seu {produto} com a gente!\nSe puder, conta como foi sua experiência no Google, ajuda demais quem tá começando a nos conhecer:\n{GOOGLE_REVIEW_URL}')
on conflict (chave) do nothing;
