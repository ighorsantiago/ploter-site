-- =============================================================================
-- Ploter.com · Buckets do Supabase Storage (SPEC seção 2)
-- portfolio: público (a Instagram API exige URL pública direta da imagem)
-- arquivos-clientes: privado (artes enviadas pelos clientes)
-- Só roda no Supabase (o schema storage não existe num Postgres comum).
-- =============================================================================

insert into storage.buckets (id, name, public)
values
  ('portfolio', 'portfolio', true),
  ('arquivos-clientes', 'arquivos-clientes', false)
on conflict (id) do update set public = excluded.public;

-- Uploads são feitos pelo n8n com a service_role, que ignora RLS.
-- O bucket público já serve leitura por URL sem precisar de policy.
