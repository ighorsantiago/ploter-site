-- =============================================================================
-- Ploter.com · Permissões da API para o backend
-- Projetos novos do Supabase não concedem mais privilégios automáticos às
-- roles da API em tabelas criadas por SQL. Sem isto, a service_role (n8n)
-- recebe "permission denied" pela REST. A service_role ignora RLS, mas
-- precisa dos GRANTs normais do Postgres.
-- anon/authenticated continuam só com SELECT em portfolio (0001).
-- =============================================================================

grant usage on schema public to service_role;
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;
grant execute on all functions in schema public to service_role;

-- Objetos criados depois (pelo mesmo usuário que roda as migrations)
alter default privileges in schema public grant all on tables to service_role;
alter default privileges in schema public grant all on sequences to service_role;
alter default privileges in schema public grant execute on functions to service_role;
