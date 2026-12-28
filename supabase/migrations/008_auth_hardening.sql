-- Authentication and account-provisioning hardening.
-- Apply after 006_auth_system.sql and 007_restore_supabase_grants.sql.

-- Ensure the sequences continue above any IDs that already exist.
-- Administrative accounts do not need player demographic or device fields.
alter table public.profiles alter column age_range drop not null;
alter table public.profiles alter column country drop not null;
alter table public.profiles alter column primary_device drop not null;

select setval(
  'public.jag_player_id_seq',
  coalesce((
    select max(substring(player_id from '^JAG-([0-9]+)$')::bigint)
    from public.profiles
    where player_id ~ '^JAG-[0-9]{4}$'
  ), 0) + 1,
  false
);

select setval(
  'public.jag_admin_id_seq',
  coalesce((
    select max(substring(player_id from '^ADM-([0-9]+)$')::bigint)
    from public.profiles
    where player_id ~ '^ADM-[0-9]{4}$'
  ), 0) + 1,
  false
);

-- Reserve the one-time bootstrap operation atomically. Service-role only.
create table if not exists public.admin_bootstrap (
  bootstrap_key text primary key check (bootstrap_key = 'initial-admin'),
  auth_user_id uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);
alter table public.admin_bootstrap enable row level security;
revoke all on public.admin_bootstrap from public, anon, authenticated;
grant all on public.admin_bootstrap to service_role;

-- Migration 007 grants broad table privileges. Restore least-privilege API grants;
-- RLS remains the row-level authorization boundary for authenticated users.
revoke all on all tables in schema public from public, anon, authenticated;
revoke all on all sequences in schema public from public, anon, authenticated;
grant usage on schema public to anon, authenticated, service_role;
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;

-- Rebuild the public view without full names, avatars, or auth identifiers.
drop view if exists public.leaderboard;
create view public.leaderboard as
select
  standings.username,
  standings.total_points,
  standings.games_scored,
  standings.first_place_finishes,
  rank() over (order by standings.total_points desc)::integer as rank
from (
  select
    p.username,
    coalesce(sum(s.points), 0)::integer as total_points,
    count(s.id)::integer as games_scored,
    count(*) filter (where s.placement = 1)::integer as first_place_finishes
  from public.profiles p
  left join public.scores s on s.player_id = p.id and s.verified_at is not null
  where p.role = 'player' and p.status = 'active'
  group by p.id, p.username
) as standings;

grant select on public.leaderboard to anon, authenticated;
grant select on public.profiles to authenticated;
grant update on public.profiles to authenticated;
grant select on public.players to authenticated;
grant select on public.games to authenticated;
grant select, insert on public.submissions to authenticated;
grant select on public.scores to authenticated;
grant select on public.teams to authenticated;
grant select on public.team_members to authenticated;
grant select on public.matches to authenticated;
grant select on public.announcements to authenticated;

-- New tables are closed to browser roles by default. Future migrations must
-- grant only the operations their RLS policies require.
alter default privileges in schema public revoke all on tables from public, anon, authenticated;
alter default privileges in schema public revoke all on sequences from public, anon, authenticated;
alter default privileges in schema public grant all on tables to service_role;
alter default privileges in schema public grant all on sequences to service_role;

revoke all on function public.clear_must_change_password() from public, anon;
grant execute on function public.clear_must_change_password() to authenticated;
revoke all on function public.submit_trivia_score(integer[]) from public, anon;
grant execute on function public.submit_trivia_score(integer[]) to authenticated;
revoke all on function public.claim_invite_and_create_profile(
  text,uuid,text,text,text,text,text,text,text,text,text[],text,text,text,text[],text,text,text,smallint,text,boolean
) from public, anon, authenticated;
grant execute on function public.claim_invite_and_create_profile(
  text,uuid,text,text,text,text,text,text,text,text,text[],text,text,text,text[],text,text,text,smallint,text,boolean
) to service_role;
