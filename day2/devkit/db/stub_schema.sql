-- Minimal stand-in for the live schema, matching migrations 001 and 006.
create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;
create schema auth;
create table auth.users (id uuid primary key);
create function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
create type public.player_role as enum ('player','admin');
create type public.game_status as enum ('draft','published','closed');
create type public.submission_status as enum ('submitted','under_review','verified','rejected');
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  role public.player_role not null default 'player',
  status text not null default 'active' check (status in ('pending','active','suspended'))
);
create table public.games (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique, title text not null, category text not null, description text,
  day_number smallint not null check (day_number between 1 and 7),
  status public.game_status not null default 'draft',
  opens_at timestamptz, closes_at timestamptz,
  max_points integer not null default 100 check (max_points between 1 and 100),
  config jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create table public.submissions (
  id uuid primary key default gen_random_uuid(),
  game_id uuid not null references public.games(id) on delete cascade,
  player_id uuid not null references public.profiles(id) on delete cascade,
  payload jsonb not null default '{}'::jsonb, evidence_path text,
  status public.submission_status not null default 'submitted',
  submitted_at timestamptz not null default now(),
  unique (game_id, player_id)
);
create table public.scores (
  id uuid primary key default gen_random_uuid(),
  game_id uuid not null references public.games(id) on delete cascade,
  player_id uuid not null references public.profiles(id) on delete cascade,
  points integer not null default 0 check (points between 0 and 100),
  placement integer, verified_by uuid, verified_at timestamptz, notes text,
  created_at timestamptz not null default now(),
  unique (game_id, player_id)
);
insert into public.games (slug, title, category, description, day_number, status, max_points, config)
values ('trivia','The First 20','Trivia','stub',1,'published',20,'{"timer_seconds":900}');
