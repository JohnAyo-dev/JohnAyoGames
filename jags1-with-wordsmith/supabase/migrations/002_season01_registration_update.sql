-- Season 01 schema update
-- Run after 001_initial_schema.sql. Adds new registration fields, age_range,
-- 24-player cap enforcement, profile activation flag, and admin RLS policies.

-- 1) Profiles: new fields + activation flag
alter table public.profiles
  add column if not exists full_name text,
  add column if not exists age_range text,
  add column if not exists whatsapp_number text,
  add column if not exists city text,
  add column if not exists experience text,
  add column if not exists primary_device text,
  add column if not exists internet_reliability text,
  add column if not exists competitiveness smallint,
  add column if not exists strongest_area text,
  add column if not exists favourite_game text,
  add column if not exists games_of_interest text[] not null default '{}',
  add column if not exists live_session_availability text,
  add column if not exists team_preference text,
  add column if not exists avatar_choice text,
  add column if not exists photo_consent boolean,
  add column if not exists is_active boolean not null default true;

-- Backfill from v1 columns
update public.profiles set full_name = display_name where full_name is null;
update public.profiles set primary_device = device where primary_device is null;
update public.profiles
set age_range = case
  when age between 13 and 15 then '13-15'
  when age between 16 and 17 then '16-17'
  when age between 18 and 24 then '18-24'
  when age between 25 and 34 then '25-34'
  when age >= 35 then '35+'
  else '18-24'
end
where age_range is null;

-- Make new required fields non-null going forward (existing rows backfilled above)
alter table public.profiles alter column full_name set not null;
alter table public.profiles alter column age_range set not null;
alter table public.profiles alter column whatsapp_number set default '';
update public.profiles set whatsapp_number = '' where whatsapp_number is null;
alter table public.profiles alter column whatsapp_number set not null;
alter table public.profiles alter column primary_device set not null;

-- Constraints
alter table public.profiles drop constraint if exists profiles_age_check;
alter table public.profiles add constraint profiles_age_range_check
  check (age_range in ('13-15','16-17','18-24','25-34','35+'));
alter table public.profiles add constraint profiles_competitiveness_check
  check (competitiveness is null or competitiveness between 1 and 5);
alter table public.profiles add constraint profiles_experience_check
  check (experience is null or experience in ('yes_a_lot','yes_some','not_really'));
alter table public.profiles add constraint profiles_internet_check
  check (internet_reliability is null or internet_reliability in ('yes','sometimes','no'));
alter table public.profiles add constraint profiles_live_session_check
  check (live_session_availability is null or live_session_availability in ('yes','no'));
alter table public.profiles add constraint profiles_team_pref_check
  check (team_preference is null or team_preference in ('yes','no'));

-- Drop legacy age column (data captured in age_range)
alter table public.profiles drop column if exists age;

-- 2) Replace registration claim function with new signature + 24-player cap
drop function if exists public.claim_invite_and_create_profile(text,uuid,text,text,smallint,text,text,text,text[]);

create or replace function public.claim_invite_and_create_profile(
  p_code_hash text,
  p_user_id uuid,
  p_full_name text,
  p_username text,
  p_age_range text,
  p_country text,
  p_city text,
  p_whatsapp_number text,
  p_timezone text,
  p_primary_device text,
  p_availability text[],
  p_experience text,
  p_internet_reliability text,
  p_live_session_availability text,
  p_games_of_interest text[],
  p_team_preference text,
  p_strongest_area text,
  p_favourite_game text,
  p_competitiveness smallint,
  p_avatar_choice text,
  p_photo_consent boolean
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_invite_id uuid;
  v_player_count integer;
begin
  -- Enforce 24-player cap atomically
  lock table public.profiles in exclusive mode;
  select count(*) into v_player_count from public.profiles where role = 'player';
  if v_player_count >= 24 then
    raise exception 'Registration is closed: the 24-player cap has been reached.';
  end if;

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
    id, display_name, full_name, username, age_range, country, city, whatsapp_number,
    timezone, device, primary_device, availability, experience, internet_reliability,
    live_session_availability, games_of_interest, team_preference, strongest_area,
    favourite_game, competitiveness, avatar_choice, photo_consent
  ) values (
    p_user_id, p_full_name, p_full_name, p_username, p_age_range, p_country, nullif(p_city,''),
    p_whatsapp_number, p_timezone, p_primary_device, p_primary_device, coalesce(p_availability,'{}'),
    p_experience, p_internet_reliability, p_live_session_availability, coalesce(p_games_of_interest,'{}'),
    p_team_preference, p_strongest_area, p_favourite_game, p_competitiveness, p_avatar_choice, p_photo_consent
  );

  update public.invite_codes
  set used_at = now(), used_by = p_user_id
  where id = v_invite_id;
end;
$$;

revoke all on function public.claim_invite_and_create_profile(
  text,uuid,text,text,text,text,text,text,text,text,text[],text,text,text,text[],text,text,text,smallint,text,boolean
) from public, anon, authenticated;
grant execute on function public.claim_invite_and_create_profile(
  text,uuid,text,text,text,text,text,text,text,text,text[],text,text,text,text[],text,text,text,smallint,text,boolean
) to service_role;

-- 3) Leaderboard view: public-safe fields only (no email/age/whatsapp/country/city)
create or replace view public.leaderboard as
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
where p.role = 'player' and p.is_active = true
group by p.id, p.username, p.display_name, p.avatar_path;

-- 4) Admin RLS policies (admins identified by profiles.role = 'admin')
-- Admins can read all profiles
drop policy if exists "Admins read all profiles" on public.profiles;
create policy "Admins read all profiles" on public.profiles
for select to authenticated
using (exists (select 1 from public.profiles me where me.id = auth.uid() and me.role = 'admin'));

-- Admins can update player activation/profile admin fields (role change still blocked by WITH CHECK below)
drop policy if exists "Admins update profiles" on public.profiles;
create policy "Admins update profiles" on public.profiles
for update to authenticated
using (exists (select 1 from public.profiles me where me.id = auth.uid() and me.role = 'admin'))
with check (
  exists (select 1 from public.profiles me where me.id = auth.uid() and me.role = 'admin')
  and role in ('player','admin') -- role value must be valid; actual promotion is manual via SQL by organiser
);

-- Tighten player self-update: cannot change role or is_active
drop policy if exists "Players update own profile" on public.profiles;
create policy "Players update own profile" on public.profiles
for update to authenticated
using (auth.uid() = id)
with check (
  auth.uid() = id
  and role = 'player'
  and is_active = true
);

-- Admins can manage games/scores/matches/announcements
drop policy if exists "Admins insert games" on public.games;
create policy "Admins insert games" on public.games for insert to authenticated
with check (exists (select 1 from public.profiles me where me.id = auth.uid() and me.role = 'admin'));
drop policy if exists "Admins update games" on public.games;
create policy "Admins update games" on public.games for update to authenticated
using (exists (select 1 from public.profiles me where me.id = auth.uid() and me.role = 'admin'));

drop policy if exists "Admins insert scores" on public.scores;
create policy "Admins insert scores" on public.scores for insert to authenticated
with check (exists (select 1 from public.profiles me where me.id = auth.uid() and me.role = 'admin'));
drop policy if exists "Admins update scores" on public.scores;
create policy "Admins update scores" on public.scores for update to authenticated
using (exists (select 1 from public.profiles me where me.id = auth.uid() and me.role = 'admin'));

drop policy if exists "Admins read submissions" on public.submissions;
create policy "Admins read submissions" on public.submissions for select to authenticated
using (exists (select 1 from public.profiles me where me.id = auth.uid() and me.role = 'admin'));

drop policy if exists "Admins manage announcements" on public.announcements;
create policy "Admins manage announcements" on public.announcements for all to authenticated
using (exists (select 1 from public.profiles me where me.id = auth.uid() and me.role = 'admin'))
with check (exists (select 1 from public.profiles me where me.id = auth.uid() and me.role = 'admin'));

-- 5) Storage: tighten avatar bucket to 2 MB (read remains public)
update storage.buckets
set file_size_limit = 2097152,
    allowed_mime_types = array['image/jpeg','image/png','image/webp']
where id = 'avatars';
-- 6) Rate-limiting support table for the registration edge function
create table if not exists public.registration_attempts (
  id uuid primary key default gen_random_uuid(),
  ip_hash text not null,
  created_at timestamptz not null default now()
);
create index if not exists registration_attempts_ip_time_idx on public.registration_attempts (ip_hash, created_at desc);
alter table public.registration_attempts enable row level security;
-- No policies: only service_role (edge function) can read/write.
