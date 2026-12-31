-- Minimal stand-in for Supabase / JAGS migrations 001-016 for local disposable testing only.
-- Mirrors table shapes, enums, RLS, and least-privilege default grants from 001, 006, 008, 010, 015.
-- Never apply to any hosted project.

do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin bypassrls; end if;
end $$;

create extension if not exists pgcrypto;

create schema if not exists auth;
create or replace function auth.uid() returns uuid
language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;

do $$ begin
  create type public.player_role as enum ('player', 'admin');
exception when duplicate_object then null; end $$;
do $$ begin
  create type public.game_status as enum ('draft', 'published', 'closed');
exception when duplicate_object then null; end $$;
do $$ begin
  create type public.submission_status as enum ('submitted', 'under_review', 'verified', 'rejected');
exception when duplicate_object then null; end $$;

create table if not exists public.profiles (
  id uuid primary key,
  display_name text not null default 'Player',
  username text not null unique,
  player_id text unique,
  role public.player_role not null default 'player',
  status text not null default 'active' check (status in ('active', 'pending', 'suspended')),
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.games (
  id uuid primary key default gen_random_uuid(),
  slug text unique not null,
  title text not null,
  category text not null default 'General',
  description text,
  day_number smallint not null check (day_number between 1 and 7),
  status public.game_status not null default 'draft',
  opens_at timestamptz,
  closes_at timestamptz,
  max_points integer not null default 100 check (max_points between 1 and 100),
  config jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  check (closes_at is null or opens_at is null or closes_at > opens_at)
);

create table if not exists public.submissions (
  id uuid primary key default gen_random_uuid(),
  game_id uuid not null references public.games(id) on delete cascade,
  player_id uuid not null references public.profiles(id) on delete cascade,
  payload jsonb not null default '{}'::jsonb,
  evidence_path text,
  status public.submission_status not null default 'submitted',
  submitted_at timestamptz not null default now(),
  reviewed_by uuid references public.profiles(id) on delete set null,
  reviewed_at timestamptz,
  feedback text,
  unique (game_id, player_id)
);

create table if not exists public.scores (
  id uuid primary key default gen_random_uuid(),
  game_id uuid not null references public.games(id) on delete cascade,
  player_id uuid not null references public.profiles(id) on delete cascade,
  points integer not null default 0 check (points between 0 and 100),
  placement integer,
  verified_by uuid references public.profiles(id),
  verified_at timestamptz,
  notes text,
  created_at timestamptz not null default now(),
  unique (game_id, player_id)
);

create table if not exists public.score_audit_logs (
  id uuid primary key default gen_random_uuid(),
  player_id uuid references public.profiles(id) on delete set null,
  game_id uuid references public.games(id) on delete set null,
  previous_points integer,
  new_points integer,
  changed_by uuid references public.profiles(id) on delete set null,
  reason text not null check (char_length(reason) between 3 and 500),
  created_at timestamptz not null default now()
);

create or replace view public.leaderboard as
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

create or replace function public.current_user_is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and role = 'admin'::public.player_role and status = 'active'
  );
$$;

alter table public.profiles enable row level security;
alter table public.games enable row level security;
alter table public.submissions enable row level security;
alter table public.scores enable row level security;
alter table public.score_audit_logs enable row level security;

create policy "Players read own profile" on public.profiles
  for select to authenticated using (auth.uid() = id or public.current_user_is_admin());
create policy "Players read published games" on public.games
  for select to authenticated using (status in ('published','closed') or public.current_user_is_admin());
create policy "Players read own submissions" on public.submissions
  for select to authenticated using (player_id = auth.uid());
create policy "Players read scores" on public.scores
  for select to authenticated using (true);

grant usage on schema public, auth to anon, authenticated, service_role;
grant execute on function auth.uid() to anon, authenticated, service_role;
revoke all on function public.current_user_is_admin() from public, anon;
grant execute on function public.current_user_is_admin() to authenticated, service_role;

revoke all on all tables in schema public from public, anon, authenticated;
grant all on all tables in schema public to service_role;
grant select on public.leaderboard to anon, authenticated;
grant select on public.profiles, public.games, public.submissions, public.scores, public.score_audit_logs to authenticated;

-- Mirror migration 008 default privileges: future tables closed to browser roles unless granted.
alter default privileges in schema public revoke all on tables from public, anon, authenticated;
alter default privileges in schema public revoke all on sequences from public, anon, authenticated;
alter default privileges in schema public grant all on tables to service_role;
