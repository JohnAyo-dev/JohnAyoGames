-- JohnAyo Games Season 01
-- Run this migration in the Supabase SQL Editor.

create extension if not exists pgcrypto;

create type public.player_role as enum ('player', 'admin');
create type public.game_status as enum ('draft', 'published', 'closed');
create type public.submission_status as enum ('submitted', 'under_review', 'verified', 'rejected');

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null check (char_length(display_name) between 1 and 60),
  username text not null unique check (username ~ '^[A-Za-z0-9_]{3,20}$'),
  age smallint not null check (age between 13 and 110),
  country text not null,
  timezone text not null default 'Africa/Lagos',
  device text not null default 'Smartphone',
  availability text[] not null default '{}',
  avatar_path text,
  role public.player_role not null default 'player',
  created_at timestamptz not null default now()
);

create table public.invite_codes (
  id uuid primary key default gen_random_uuid(),
  code_hash text not null unique,
  label text,
  created_at timestamptz not null default now(),
  expires_at timestamptz,
  used_at timestamptz,
  used_by uuid references auth.users(id) on delete set null,
  is_active boolean not null default true
);

create table public.games (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  title text not null,
  category text not null,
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

create table public.submissions (
  id uuid primary key default gen_random_uuid(),
  game_id uuid not null references public.games(id) on delete cascade,
  player_id uuid not null references public.profiles(id) on delete cascade,
  payload jsonb not null default '{}'::jsonb,
  evidence_path text,
  status public.submission_status not null default 'submitted',
  submitted_at timestamptz not null default now(),
  unique (game_id, player_id)
);

create table public.scores (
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

create table public.teams (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  game_id uuid references public.games(id) on delete set null,
  created_at timestamptz not null default now()
);

create table public.team_members (
  team_id uuid not null references public.teams(id) on delete cascade,
  player_id uuid not null references public.profiles(id) on delete cascade,
  joined_at timestamptz not null default now(),
  primary key (team_id, player_id)
);

create table public.matches (
  id uuid primary key default gen_random_uuid(),
  game_id uuid references public.games(id) on delete set null,
  round_name text not null,
  player_one uuid references public.profiles(id),
  player_two uuid references public.profiles(id),
  winner_id uuid references public.profiles(id),
  status text not null default 'pending' check (status in ('pending','in_progress','completed')),
  result jsonb not null default '{}'::jsonb,
  scheduled_at timestamptz,
  created_at timestamptz not null default now()
);

create table public.announcements (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  body text not null,
  published boolean not null default false,
  created_at timestamptz not null default now()
);

create index submissions_player_idx on public.submissions(player_id);
create index scores_player_idx on public.scores(player_id);
create index games_status_idx on public.games(status, day_number);
create index matches_round_idx on public.matches(round_name, status);

-- Public leaderboard view deliberately excludes email, age, country and availability.
create view public.leaderboard as
select
  p.id as player_id,
  p.username,
  p.display_name,
  p.avatar_path,
  coalesce(sum(s.points), 0)::integer as total_points,
  count(s.id)::integer as games_scored,
  count(*) filter (where s.placement = 1)::integer as first_place_finishes
from public.profiles p
left join public.scores s on s.player_id = p.id
group by p.id, p.username, p.display_name, p.avatar_path;

alter table public.profiles enable row level security;
alter table public.invite_codes enable row level security;
alter table public.games enable row level security;
alter table public.submissions enable row level security;
alter table public.scores enable row level security;
alter table public.teams enable row level security;
alter table public.team_members enable row level security;
alter table public.matches enable row level security;
alter table public.announcements enable row level security;

-- Players can read their own private profile and update selected profile fields.
create policy "Players read own profile" on public.profiles
for select to authenticated using (auth.uid() = id);
create policy "Players update own profile" on public.profiles
for update to authenticated using (auth.uid() = id)
with check (auth.uid() = id and role = 'player');

-- Published game details are visible to authenticated players.
create policy "Players read published games" on public.games
for select to authenticated using (status in ('published','closed'));

-- Players can read and create their own submissions.
create policy "Players read own submissions" on public.submissions
for select to authenticated using (player_id = auth.uid());
create policy "Players submit own entries" on public.submissions
for insert to authenticated with check (player_id = auth.uid());

-- Scores are readable by authenticated participants; writes are server/admin only.
create policy "Players read scores" on public.scores
for select to authenticated using (true);

create policy "Players read teams" on public.teams
for select to authenticated using (true);
create policy "Players read team membership" on public.team_members
for select to authenticated using (true);
create policy "Players read matches" on public.matches
for select to authenticated using (true);
create policy "Players read published announcements" on public.announcements
for select to authenticated using (published = true);

-- Only the registration Edge Function (service role) can claim invite codes.
create or replace function public.claim_invite_and_create_profile(
  p_code_hash text,
  p_user_id uuid,
  p_display_name text,
  p_username text,
  p_age smallint,
  p_country text,
  p_timezone text,
  p_device text,
  p_availability text[]
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_invite_id uuid;
begin
  select id into v_invite_id
  from public.invite_codes
  where code_hash = p_code_hash
    and is_active = true
    and used_at is null
    and (expires_at is null or expires_at > now())
  for update;

  if v_invite_id is null then
    raise exception 'Invitation code is invalid, expired, or already used.';
  end if;

  insert into public.profiles (
    id, display_name, username, age, country, timezone, device, availability
  ) values (
    p_user_id, p_display_name, p_username, p_age, p_country,
    p_timezone, p_device, coalesce(p_availability, '{}')
  );

  update public.invite_codes
  set used_at = now(), used_by = p_user_id
  where id = v_invite_id;
end;
$$;

revoke all on function public.claim_invite_and_create_profile(text,uuid,text,text,smallint,text,text,text,text[]) from public, anon, authenticated;
grant execute on function public.claim_invite_and_create_profile(text,uuid,text,text,smallint,text,text,text,text[]) to service_role;

-- Storage bucket for optional profile avatars.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('avatars', 'avatars', true, 3145728, array['image/jpeg','image/png','image/webp'])
on conflict (id) do nothing;

create policy "Users upload own avatar" on storage.objects
for insert to authenticated
with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "Users update own avatar" on storage.objects
for update to authenticated
using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text)
with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "Public read avatars" on storage.objects
for select to public using (bucket_id = 'avatars');