# Automação Ploter.com

Recepção no WhatsApp, kanban no Trello, conteúdo e avaliações. A especificação completa está em [SPEC.md](SPEC.md).

```
automacao/
├── SPEC.md                         especificação
├── .env.example                    variáveis (copiar para .env, fora do git)
├── supabase/migrations/
│   ├── 0001_schema.sql             tabelas, RLS, templates T0..T5
│   ├── 0002_storage.sql            buckets portfolio (público) e arquivos-clientes (privado)
│   └── 0003_grants.sql             permissões da service_role na API
└── scripts/
    ├── setup-trello.mjs            cria/ajusta board, colunas e custom field lead_id
    └── telegram-chat-id.mjs        descobre o chat id do Telegram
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

A tabela de memória do agente (`n8n_chat_histories`) é criada pelo próprio nó Postgres Chat Memory do n8n na etapa 2.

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

### 5. Já pedir agora (demora)

- Acesso à Google Business Profile API (etapas 7 e 8 dependem disso).
- Comprar o chip da empresa e começar a aquecer no WhatsApp Business (1 a 2 semanas antes de conectar a Evolution).

## Desvios em relação à SPEC

- `leads` ganhou `interessado_em`, `orcamento_em`, `aguardando_em`, `em_producao_em` e `perdido_em` (o W4 grava o timestamp de cada coluna; a SPEC só listava `pronto_em` e `entregue_em`).
- Nova tabela `acoes_trello_processadas` para a deduplicação por `action.id` do W4.
- `conteudos.aprovado_em` para ordenar a fila de publicação.
- `check` nos campos de status, para o banco recusar valores fora da lista.
- **Sem custom field `lead_id` no Trello** (SPEC seção 4). O vínculo card ↔ lead é `leads.trello_card_id`: o W1 grava o id ao criar o card e o W4 busca o lead pelo `action.data.card.id` do webhook. `TRELLO_CUSTOM_FIELD_LEAD_ID` fica vazio.
- `0003_grants.sql`: grants explícitos para a `service_role` (não estava na SPEC; necessário em projetos Supabase novos).
- Funções `limpar_dedup()` (TTL de 7 dias; chamar por cron no n8n) e `gasto_openai_mes()` (W11).
