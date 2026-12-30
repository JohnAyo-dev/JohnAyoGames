-- Minimal stand-in for the parts of Supabase the migration depends on.
-- Only used for local testing. Never applied to the hosted project.
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
end $$;
create schema if not exists auth;
create or replace function auth.uid() returns uuid
language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;

create table public.profiles (
  id uuid primary key,
  player_id text,
  username text,
  role text not null default 'player'
);

create table public.games (
  id uuid primary key default gen_random_uuid(),
  slug text unique not null,
  title text not null,
  category text,
  description text,
  day_number smallint,
  status text not null default 'draft',
  max_points integer,
  config jsonb not null default '{}'::jsonb
);

create table public.scores (
  id uuid primary key default gen_random_uuid(),
  game_id uuid not null references public.games(id),
  player_id uuid not null references public.profiles(id),
  points integer not null default 0 check(points between 0 and 100),
  verified_at timestamptz,
  notes text,
  unique(game_id,player_id)
);

create or replace function public.current_user_is_admin()
returns boolean language sql stable security definer set search_path=public as $$
  select exists(select 1 from public.profiles where id=auth.uid() and role='admin')
$$;

grant usage on schema public to anon, authenticated;
