-- =============================================================================
-- Ploter.com · Configuração não secreta lida pelos workflows do n8n
-- Decisão: segredos ficam em Credentials do n8n; o resto (IDs, horários,
-- números, nomes) fica aqui, editável pelo Table Editor sem mexer no servidor.
-- Preenchida/atualizada por automacao/scripts/sync-config.mjs a partir do .env.
-- =============================================================================

create table if not exists config (
  chave text primary key,
  valor text,                             -- null = ainda não definido ([PREENCHER])
  descricao text,
  atualizado_em timestamptz default now()
);

drop trigger if exists config_atualizado_em on config;
create trigger config_atualizado_em
  before update on config
  for each row execute function set_atualizado_em();

alter table config enable row level security;
grant all on config to service_role;
