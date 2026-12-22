# Automação Ploter.com

Recepção no WhatsApp, kanban no Trello, conteúdo e avaliações. A especificação completa está em [SPEC.md](SPEC.md).

```
automacao/
├── SPEC.md                         especificação
├── .env.example                    variáveis (copiar para .env, fora do git)
├── supabase/migrations/
│   ├── 0001_schema.sql             tabelas, RLS, templates T0..T5
│   ├── 0002_storage.sql            buckets portfolio (público) e arquivos-clientes (privado)
│   ├── 0003_grants.sql             permissões da service_role na API
│   ├── 0004_config.sql             tabela config (configuração não secreta)
│   ├── 0005_w1_receber.sql         função do W1: dedup + filtros + upsert do lead
│   ├── 0006_agente.sql             memória da conversa, ferramentas do agente, horário e lembretes
│   ├── 0007_interesse_no_banco.sql critério de interesse aplicado no banco
│   └── 0008_avisar_de_novo.sql     novo aviso em reclamação, transferência ou pedido novo
├── n8n/workflows/                  workflows versionados (publicados pelo deploy-n8n.mjs)
│   ├── w10-alertas-erro.json       erro em qualquer workflow → Telegram do admin
│   ├── w01-recepcao.json           recepção do WhatsApp com o agente
│   ├── w02-aviso-dono.json         T1 ao dono + lembrete (cron de 30 min)
│   ├── w11-roteador-ia.json        todas as chamadas de IA (texto e transcrição)
│   ├── enviar-whatsapp.json        único ponto de envio (Evolution ou simulado)
│   └── manutencao.json             limpeza diária
├── n8n/code/                       código dos nós Code e o prompt (w01-montar-prompt.js)
└── scripts/
    ├── setup-trello.mjs            cria/ajusta board, colunas e custom field lead_id
    ├── telegram-chat-id.mjs        descobre o chat id do Telegram
    ├── sync-config.mjs             .env → tabela config (só chaves não secretas)
    ├── setup-n8n-credentials.mjs   .env → Credentials "Ploter - *" no n8n
    ├── deploy-n8n.mjs              publica/atualiza os workflows no n8n
    ├── test-agente.mjs             os 9 cenários da SPEC + Groq fora do ar
    └── test-w1.mjs                 mensagens simuladas da Evolution → confere banco, Trello e execuções
```

## Etapa 0: infraestrutura

Critério de aceite: tabelas criadas e IDs das listas no `.env`.

### 1. Variáveis

```bash
cp automacao/.env.example automacao/.env
```

### 2. Supabase

1. Criar o projeto no Supabase (região São Paulo, `sa-east-1`).
2. No **SQL Editor**, rodar `0001_schema.sql`, `0002_storage.sql` e `0003_grants.sql`, nessa ordem.
   O aviso "Potential issue detected" é esperado (são só `drop ... if exists`): confirmar em **Run query**.
   Sem a `0003`, a REST responde `permission denied` mesmo com a chave secret: projetos novos não dão mais grants automáticos.
3. Em **Project Settings → API**, copiar `URL` e `service_role` para `SUPABASE_URL` e `SUPABASE_SERVICE_ROLE_KEY`.
   A chave `anon` fica para a etapa 6a (galeria do site).

A memória do agente fica na tabela `conversas` (`0006_agente.sql`).

O plano gratuito pausa o projeto após cerca de 1 semana sem uso (o endereço some do DNS). Os crons do n8n mantêm o banco em uso; se pausar mesmo assim, reativar no painel.

### 3. Trello

1. Gerar API key em <https://trello.com/power-ups/admin> e, na mesma página, o token. Preencher `TRELLO_API_KEY` e `TRELLO_TOKEN`.
2. Rodar:
   ```bash
   node automacao/scripts/setup-trello.mjs
   ```
   Se `TRELLO_BOARD_ID` estiver vazio, cria o board "Gráfica - Pedidos". Pode rodar de novo sem duplicar nada.
3. Colar no `.env` as linhas que o script imprime (`TRELLO_LIST_IDS_JSON` entre aspas simples).
   O campo `lead_id` é opcional e só é criado se o Power-Up oficial **Custom Fields** (autor Trello) estiver ligado.
   Não ligar o "Custom Fields With External Data": é de terceiros.
4. Compartilhar o board com a conta Trello do dono e instalar o app no celular dele.

### 4. Telegram

1. No @BotFather: `/newbot`, copiar o token para `TELEGRAM_BOT_TOKEN`.
2. Mandar um "oi" para o bot e rodar:
   ```bash
   node automacao/scripts/telegram-chat-id.mjs
   ```
3. Usar o id do seu chat em `APPROVER_TELEGRAM_CHAT_ID` e `ADMIN_TELEGRAM_CHAT_ID`.

### 5. n8n: Credentials e config

Onde fica cada coisa:
- **Segredos** (chaves do Supabase, Trello, Telegram, Groq, OpenAI, Evolution): Credentials do n8n chamadas `Ploter - <serviço>`, criptografadas no servidor e restritas ao domínio do serviço. Nunca entram no JSON dos workflows.
- **Resto** (IDs, horários, números, nomes, modelos, preços): tabela `config` do Supabase, editável no Table Editor. Os workflows leem dela.
- O n8n não recebe variáveis de ambiente da Ploter (a licença gratuita não tem *Variables* e o servidor é compartilhado com outros projetos).

1. Preencher `N8N_URL` (só o domínio, sem `/projects/...`) e `N8N_API_KEY` (Settings → n8n API).
2. Rodar `0004_config.sql` no SQL Editor.
3. Rodar:
   ```bash
   node automacao/scripts/sync-config.mjs
   node automacao/scripts/setup-n8n-credentials.mjs
   ```
   Os dois podem rodar de novo sempre que o `.env` mudar. Credential que já existe não é alterada: para trocar uma chave, apagar no n8n e rodar de novo. Groq, OpenAI e Evolution são criadas quando as chaves forem preenchidas.

Todo workflow da Ploter no servidor tem o nome começando com `Ploter -`.

### 6. Já pedir agora (demora)

- Acesso à Google Business Profile API (etapas 7 e 8 dependem disso).
- Comprar o chip da empresa e começar a aquecer no WhatsApp Business (1 a 2 semanas antes de conectar a Evolution).

## Etapa 1: W1 sem agente + W10

Critério de aceite: mensagem de teste cria lead e card em `Novo contato`; duplicata não cria 2.

```bash
node automacao/scripts/deploy-n8n.mjs      # publica W10 e W1 (cria ou atualiza pelo nome)
node automacao/scripts/test-w1.mjs         # 6 mensagens simuladas + 8 verificações
node automacao/scripts/test-w1.mjs --limpar
```

- O webhook do W1 é `https://<n8n>/webhook/ploter/w1/<N8N_WEBHOOK_TOKEN>`. O token fica só no `.env` e no n8n; é ele que vai na configuração de webhook da Evolution (evento `MESSAGES_UPSERT`).
- O W1 responde 200 na hora (a Evolution não reenvia) e segue processando.
- Dedup, `contatos_ignorados`, `pausas` e upsert do lead acontecem numa única chamada atômica (`w1_receber`), então webhook duplicado nunca cria dois leads/cards.
- Grupos, `fromMe` e mensagens do `OWNER_WHATSAPP` param no nó "Definir rota"; viram W3 e W5 nas etapas 3 e 4.
- O W10 precisa ficar **ativo**: nesta versão do n8n, um errorWorkflow inativo não dispara.
- Falta do W10 para depois do chip: checar a cada 10 min o status da instância na Evolution.

## Etapa 2: agente + W2 + W11

```bash
node automacao/scripts/deploy-n8n.mjs
node automacao/scripts/test-agente.mjs        # todos os cenários (ou: test-agente.mjs 2 5)
node automacao/scripts/test-agente.mjs --limpar
```

- O laço do agente (IA → ferramentas → IA) é montado com nós comuns, porque o nó AI Agent não permite trocar de provedor no meio nem registrar `uso_ia` por chamada. As ferramentas rodam no banco (`agente_tools`).
- **O modelo registra, o banco decide.** Nos testes ele conversava bem mas esquecia de chamar `marcar_interessado`. Agora é obrigado a chamar uma ferramenta por mensagem, e `agente_tools` aplica o critério de interesse da SPEC. O aviso de fora do horário também é posto por código.
- O Groq às vezes recusa a chamada porque o modelo errou o formato (400 `tool_use_failed`). O W11 aproveita o que veio em `failed_generation`.
- Se o modelo responde só em texto quando era obrigado a usar ferramenta, o W11 registra uma chamada vazia em vez de insistir (insistir repetia o erro e gastava cota).
- **Aviso ao dono repetido (desvio da SPEC 6.2, decidido em 22/12/2026).** O aviso de interesse é único, mas o dono é avisado de novo quando a conversa é transferida (reclamação, pediu uma pessoa, pagamento...) ou há pedido novo. O mesmo motivo não repete em menos de 2h (`leads.avisos`). O pedido novo fica em `leads.pedido_novo` e na descrição do card, sem alterar o original; se for o caso, o dono cria outro card.
- Mensagens do Telegram vão em HTML com escape: no Markdown padrão do nó, um `_` solto faz o Telegram recusar o envio.
- Se o teste for interrompido no meio, rodar `sync-config.mjs`: ele altera horário e modelo na `config` e só restaura no fim.
- Mensagens seguidas: o W1 espera 6s e só a execução da última mensagem responde, com todas no contexto.
- **Antes do chip** nada sai pelo WhatsApp: a resposta ao cliente fica em `conversas` e o aviso ao dono vai para o Telegram do admin marcado `[simulado]`. Ao preencher `EVOLUTION_*` e rodar `sync-config`, `setup-n8n-credentials` e `deploy-n8n`, o envio real liga sozinho.
- Na Evolution, ligar **webhookBase64**: áudio e arquivos são lidos do próprio webhook.
- Groq gratuito: 100 requisições/dia e 8.000 tokens/min por modelo nesta conta (medido em 22/12/2026). Cada mensagem de cliente usa de 1 a 3. Em 429 por minuto o W11 espera e tenta de novo (até 2 vezes).
- **Pendente: reserva da OpenAI**, alertas 🟡🟢🟠🔴, disjuntor e resumo mensal. Entram no W11 (`w11-avaliar.js`) quando a `OPENAI_API_KEY` existir. Até lá, se o Groq falhar o cliente recebe o T0 e o admin é avisado.

## Desvios em relação à SPEC

- `marcar_interessado` deixou de ser ferramenta do modelo; virou regra no banco, a partir de `pediu_orcamento` e dos dados gravados.
- Memória em `conversas` em vez do Postgres Chat Memory, que exigiria a senha do banco no servidor.
- Arquivo do cliente vai para o card como link assinado válido por 1 ano (o bucket é privado).

- `leads` ganhou `interessado_em`, `orcamento_em`, `aguardando_em`, `em_producao_em` e `perdido_em` (o W4 grava o timestamp de cada coluna; a SPEC só listava `pronto_em` e `entregue_em`).
- Nova tabela `acoes_trello_processadas` para a deduplicação por `action.id` do W4.
- `conteudos.aprovado_em` para ordenar a fila de publicação.
- `check` nos campos de status, para o banco recusar valores fora da lista.
- **Sem custom field `lead_id` no Trello** (SPEC seção 4). O vínculo card ↔ lead é `leads.trello_card_id`: o W1 grava o id ao criar o card e o W4 busca o lead pelo `action.data.card.id` do webhook. `TRELLO_CUSTOM_FIELD_LEAD_ID` fica vazio.
- **Configuração fora de variáveis de ambiente** (SPEC seção 9): segredos em Credentials do n8n e o resto na tabela `config` (`0004_config.sql`). A seção 9 continua valendo como lista do que precisa existir; o `.env` local é a fonte e os scripts levam cada item para o lugar certo.
- **Card sem custom field mostra o `lead_id` na descrição** (linha `Lead: <uuid>`), para o vínculo ficar visível no app do Trello.
- `0003_grants.sql`: grants explícitos para a `service_role` (não estava na SPEC; necessário em projetos Supabase novos).
- Funções `limpar_dedup()` (TTL de 7 dias; chamar por cron no n8n) e `gasto_openai_mes()` (W11).
