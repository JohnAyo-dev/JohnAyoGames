-- Restore Supabase default privileges for public tables and sequences.
-- Required when migrations are applied via `supabase db push --remote`.

grant usage on schema public to anon, authenticated, service_role;

grant all on all tables in schema public to anon, authenticated, service_role;
grant all on all sequences in schema public to anon, authenticated, service_role;

alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;

revoke all on function public.claim_invite_and_create_profile(
  text,uuid,text,text,text,text,text,text,text,text,text[],text,text,text,text[],text,text,text,smallint,text,boolean
) from public, anon, authenticated;
grant execute on function public.claim_invite_and_create_profile(
  text,uuid,text,text,text,text,text,text,text,text,text[],text,text,text,text[],text,text,text,smallint,text,boolean
) to service_role;

revoke all on function public.clear_must_change_password() from public, anon;
grant execute on function public.clear_must_change_password() to authenticated;

revoke all on function public.submit_trivia_score(integer[]) from public, anon;
grant execute on function public.submit_trivia_score(integer[]) to authenticated;
