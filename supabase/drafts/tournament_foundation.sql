-- DRAFT ONLY: tournament foundation for JohnAyo Games Season 01.
-- Reconcile this design with the linked project's schema baseline before
-- moving it into supabase/migrations and applying it.

create extension if not exists pgcrypto;

create table if not exists public.seasons (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  name text not null,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  status text not null default 'upcoming' check (status in ('upcoming','active','completed','archived')),
  created_at timestamptz not null default now(),
  check (ends_at > starts_at)
);

insert into public.seasons (slug, name, starts_at, ends_at, status)
values ('season-01', 'Season 01', '2026-12-28 00:00:00+01', '2027-01-04 00:00:00+01', 'upcoming')
on conflict (slug) do nothing;

-- A separate safe catalog prevents public game pages from exposing the legacy
-- games.config JSON column, which is not designed as public presentation data.
create table if not exists public.game_categories (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  slug text not null unique,
  description text not null,
  category text not null check (category in ('Individual','Group','Mixed')),
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

insert into public.game_categories (name, slug, description, category) values
  ('Trivia', 'trivia', 'Knowledge, science, sports, geography and logic.', 'Individual'),
  ('Word Puzzles', 'word-puzzles', 'Decode clues and solve hidden-word challenges.', 'Individual'),
  ('Draw & Guess', 'draw-and-guess', 'Turn prompts into sketches and identify the answer.', 'Mixed'),
  ('Impostor', 'impostor', 'Read the room and identify the outsider.', 'Group'),
  ('Scavenger Hunt', 'scavenger-hunt', 'Follow clues and uncover the answer.', 'Individual'),
  ('Strategy Games', 'strategy-games', 'Plan carefully and outthink the field.', 'Mixed')
on conflict (slug) do nothing;

alter table public.profiles
  add column if not exists player_id text,
  add column if not exists gamer_tag text,
  add column if not exists email text,
  add column if not exists telegram_username text,
  add column if not exists status text not null default 'active',
  add column if not exists updated_at timestamptz not null default now();

update public.profiles p
set gamer_tag = coalesce(p.gamer_tag, p.username),
    email = coalesce(p.email, u.email),
    status = case when coalesce(p.is_active, true) then 'active' else 'suspended' end
from auth.users u
where u.id = p.id;

update public.profiles
set gamer_tag = coalesce(gamer_tag, username),
    status = case when coalesce(is_active, true) then 'active' else 'suspended' end
where gamer_tag is null or status is null;

with ordered_profiles as (
  select id, row_number() over (order by created_at, id) as position
  from public.profiles
  where player_id is null
)
update public.profiles p
set player_id = 'JAG-' || lpad(o.position::text, 4, '0')
from ordered_profiles o
where p.id = o.id;

create sequence if not exists public.player_id_sequence start with 1;
select setval(
  'public.player_id_sequence',
  coalesce(max(substring(player_id from '^JAG-([0-9]+)$')::bigint), 0) + 1,
  false
)
from public.profiles;

alter table public.profiles
  alter column player_id set not null,
  alter column gamer_tag set not null,
  alter column status set default 'active',
  alter column updated_at set default now();

alter table public.profiles
  add constraint profiles_status_check check (status in ('pending','active','suspended'));

create unique index if not exists profiles_player_id_unique_idx on public.profiles (player_id);
create unique index if not exists profiles_gamer_tag_unique_idx on public.profiles (gamer_tag);
create index if not exists profiles_gamer_tag_idx on public.profiles (gamer_tag);

create table if not exists public.challenges (
  id uuid primary key default gen_random_uuid(),
  season_id uuid not null references public.seasons(id) on delete restrict,
  game_id uuid not null references public.game_categories(id) on delete restrict,
  title text not null check (char_length(title) between 1 and 160),
  description text not null default '',
  instructions text not null default '',
  submission_type text not null default 'text' check (submission_type in ('multiple_choice','text','file','image','group')),
  maximum_points integer not null check (maximum_points > 0),
  opens_at timestamptz not null,
  closes_at timestamptz not null,
  status text not null default 'draft' check (status in ('draft','upcoming','active','closed','archived')),
  allow_multiple_attempts boolean not null default false,
  time_limit_seconds integer check (time_limit_seconds is null or time_limit_seconds > 0),
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (closes_at > opens_at)
);

create index if not exists challenges_season_status_idx on public.challenges (season_id, status);
create index if not exists challenges_game_idx on public.challenges (game_id);
create index if not exists challenges_deadline_idx on public.challenges (closes_at);

create table if not exists public.challenge_questions (
  id uuid primary key default gen_random_uuid(),
  challenge_id uuid not null references public.challenges(id) on delete cascade,
  position integer not null check (position > 0),
  category text not null check (category in ('general_knowledge','technology_science','sports','geography','logic_reasoning')),
  prompt text not null,
  options jsonb not null check (jsonb_typeof(options) = 'array'),
  points integer not null default 1 check (points > 0),
  created_at timestamptz not null default now(),
  unique (challenge_id, position)
);
create index if not exists challenge_questions_challenge_position_idx
  on public.challenge_questions (challenge_id, position);

-- Answer keys are kept outside all tables readable by browser sessions.
create table if not exists public.challenge_answer_keys (
  challenge_id uuid primary key references public.challenges(id) on delete cascade,
  answer_key jsonb not null,
  updated_at timestamptz not null default now()
);
alter table public.challenge_answer_keys enable row level security;
revoke all on public.challenge_answer_keys from public, anon, authenticated;
grant select, insert, update, delete on public.challenge_answer_keys to service_role;

create table if not exists public.challenge_attempts (
  id uuid primary key default gen_random_uuid(),
  challenge_id uuid not null references public.challenges(id) on delete restrict,
  player_id uuid not null references public.profiles(id) on delete restrict,
  attempt_number integer not null check (attempt_number > 0),
  status text not null default 'started' check (status in ('started','submitted','expired')),
  started_at timestamptz not null default now(),
  expires_at timestamptz not null,
  finished_at timestamptz,
  unique (challenge_id, player_id, attempt_number)
);
create index if not exists challenge_attempts_player_idx on public.challenge_attempts (player_id, started_at desc);

alter table public.submissions
  alter column game_id drop not null,
  add column if not exists challenge_id uuid references public.challenges(id) on delete restrict,
  add column if not exists attempt_id uuid references public.challenge_attempts(id) on delete restrict,
  add column if not exists response jsonb,
  add column if not exists attempt_number integer not null default 1,
  add column if not exists reviewed_by uuid references public.profiles(id) on delete set null,
  add column if not exists reviewed_at timestamptz,
  add column if not exists feedback text;

alter table public.submissions drop constraint if exists submissions_game_id_player_id_key;
alter table public.submissions alter column status drop default;
alter table public.submissions alter column status type text
  using case when status::text = 'verified' then 'approved' else status::text end;
alter table public.submissions alter column status set default 'submitted';
alter table public.submissions
  add constraint submissions_status_check check (status in ('submitted','under_review','approved','rejected')),
  add constraint submissions_attempt_number_check check (attempt_number > 0);
create unique index if not exists submissions_challenge_player_attempt_idx
  on public.submissions (challenge_id, player_id, attempt_number)
  where challenge_id is not null;
create index if not exists submissions_challenge_status_idx on public.submissions (challenge_id, status);
create index if not exists submissions_player_idx on public.submissions (player_id, submitted_at desc);

alter table public.scores
  alter column game_id drop not null,
  add column if not exists season_id uuid references public.seasons(id) on delete restrict,
  add column if not exists challenge_id uuid references public.challenges(id) on delete restrict,
  add column if not exists awarded_by uuid references public.profiles(id) on delete set null,
  add column if not exists reason text;

alter table public.scores drop constraint if exists scores_game_id_player_id_key;
alter table public.scores drop constraint if exists scores_points_check;
alter table public.scores add constraint scores_points_nonnegative_check check (points >= 0);
update public.scores
set season_id = coalesce(season_id, (select id from public.seasons where slug = 'season-01')),
    awarded_by = coalesce(awarded_by, verified_by),
    reason = coalesce(nullif(trim(reason), ''), nullif(trim(notes), ''), 'Existing verified score');
alter table public.scores alter column season_id set not null;
create unique index if not exists scores_challenge_player_unique_idx
  on public.scores (challenge_id, player_id)
  where challenge_id is not null;
create index if not exists scores_player_challenge_idx on public.scores (player_id, challenge_id);
create index if not exists scores_season_player_idx on public.scores (season_id, player_id);

create table if not exists public.score_audit_logs (
  id uuid primary key default gen_random_uuid(),
  score_id uuid not null references public.scores(id) on delete restrict,
  player_id uuid not null references public.profiles(id) on delete restrict,
  challenge_id uuid references public.challenges(id) on delete restrict,
  previous_points integer,
  new_points integer not null,
  changed_by uuid references public.profiles(id) on delete set null,
  reason text not null,
  created_at timestamptz not null default now()
);
create index if not exists score_audit_score_time_idx on public.score_audit_logs (score_id, created_at desc);
create index if not exists score_audit_player_time_idx on public.score_audit_logs (player_id, created_at desc);

alter table public.announcements
  add column if not exists content text,
  add column if not exists created_by uuid references public.profiles(id) on delete set null,
  add column if not exists is_published boolean not null default false,
  add column if not exists published_at timestamptz,
  add column if not exists season_id uuid references public.seasons(id) on delete restrict,
  add column if not exists challenge_id uuid references public.challenges(id) on delete set null;
update public.announcements
set content = coalesce(content, body),
    is_published = published,
    season_id = coalesce(season_id, (select id from public.seasons where slug = 'season-01')),
    published_at = case when published then coalesce(published_at, created_at) else published_at end;
alter table public.announcements alter column content set not null;
alter table public.announcements alter column season_id set not null;

create table if not exists public.achievements (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  name text not null,
  description text not null,
  criteria jsonb not null default '{}'::jsonb,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

insert into public.achievements (slug, name, description, criteria) values
  ('first-blood', 'FIRST BLOOD', 'Complete your first verified challenge.', '{"type":"verified_submission_count","minimum":1}'),
  ('perfect-round', 'PERFECT ROUND', 'Earn full points in a challenge.', '{"type":"perfect_challenge_score"}'),
  ('consistent', 'CONSISTENT', 'Complete multiple verified challenges.', '{"type":"verified_submission_count","minimum":3}'),
  ('top-three', 'TOP THREE', 'Finish the season in the top three.', '{"type":"season_rank","maximum":3}'),
  ('champion', 'CHAMPION', 'Win the season.', '{"type":"season_rank","maximum":1}')
on conflict (slug) do nothing;

create table if not exists public.player_achievements (
  id uuid primary key default gen_random_uuid(),
  player_id uuid not null references public.profiles(id) on delete cascade,
  achievement_id uuid not null references public.achievements(id) on delete restrict,
  season_id uuid references public.seasons(id) on delete restrict,
  awarded_at timestamptz not null default now(),
  unique (player_id, achievement_id, season_id)
);
create index if not exists player_achievements_player_idx on public.player_achievements (player_id, awarded_at desc);
create index if not exists announcements_publication_idx on public.announcements (is_published, published_at desc);

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and role = 'admin' and status = 'active'
  );
$$;
revoke all on function public.is_admin() from public, anon;
grant execute on function public.is_admin() to authenticated, service_role;

create or replace function public.start_challenge_attempt(p_challenge_id uuid)
returns table (attempt_id uuid, started_at timestamptz, expires_at timestamptz, attempt_number integer)
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  challenge_row public.challenges%rowtype;
  player uuid := auth.uid();
  next_attempt integer;
  start_time timestamptz := now();
  expiry timestamptz;
  result_id uuid;
begin
  if player is null or not exists (
    select 1 from public.profiles p where p.id = player and p.role = 'player' and p.status = 'active'
  ) then
    raise exception 'An active player account is required.';
  end if;
  perform pg_advisory_xact_lock(hashtext(p_challenge_id::text), hashtext(player::text));
  select * into challenge_row from public.challenges where id = p_challenge_id for share;
  if not found or challenge_row.status <> 'active' or start_time < challenge_row.opens_at or start_time >= challenge_row.closes_at then
    raise exception 'This challenge is not accepting attempts.';
  end if;
  update public.challenge_attempts
  set status = 'expired', finished_at = expires_at
  where challenge_id = p_challenge_id and player_id = player
    and status = 'started' and expires_at <= start_time;
  select coalesce(max(a.attempt_number), 0) + 1 into next_attempt
  from public.challenge_attempts a
  where a.challenge_id = p_challenge_id and a.player_id = player;
  if next_attempt > 1 and not challenge_row.allow_multiple_attempts then
    raise exception 'This challenge allows one attempt per player.';
  end if;
  expiry := least(
    challenge_row.closes_at,
    case when challenge_row.time_limit_seconds is null
      then challenge_row.closes_at
      else start_time + make_interval(secs => challenge_row.time_limit_seconds)
    end
  );
  insert into public.challenge_attempts (challenge_id, player_id, attempt_number, started_at, expires_at)
  values (p_challenge_id, player, next_attempt, start_time, expiry)
  returning id into result_id;
  return query select result_id, start_time, expiry, next_attempt;
end;
$$;
revoke all on function public.start_challenge_attempt(uuid) from public, anon;
grant execute on function public.start_challenge_attempt(uuid) to authenticated;

create or replace function public.assign_profile_identity()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  if tg_op = 'INSERT' then
    if new.player_id is null then
      new.player_id := 'JAG-' || lpad(nextval('public.player_id_sequence')::text, 4, '0');
    end if;
    if new.gamer_tag is null then new.gamer_tag := new.username; end if;
    if new.email is null then
      select u.email into new.email from auth.users u where u.id = new.id;
    end if;
    new.is_active := new.status = 'active';
  else
    if new.player_id is distinct from old.player_id then
      raise exception 'Player IDs are permanent and cannot be changed.';
    end if;
    if new.gamer_tag is distinct from old.gamer_tag then
      new.username := new.gamer_tag;
    end if;
    if new.status is distinct from old.status then
      new.is_active := new.status = 'active';
    elsif new.is_active is distinct from old.is_active then
      new.status := case when new.is_active then 'active' else 'suspended' end;
    end if;
    if auth.uid() = old.id and not public.is_admin() and (
      new.role is distinct from old.role or
      new.status is distinct from old.status or
      new.is_active is distinct from old.is_active or
      new.full_name is distinct from old.full_name or
      new.email is distinct from old.email or
      new.telegram_username is distinct from old.telegram_username or
      new.age_range is distinct from old.age_range or
      new.country is distinct from old.country or
      new.whatsapp_number is distinct from old.whatsapp_number
    ) then
      raise exception 'Only permitted profile fields may be updated by the player.';
    end if;
  end if;
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists assign_profile_identity on public.profiles;
create trigger assign_profile_identity
before insert or update on public.profiles
for each row execute function public.assign_profile_identity();
revoke all on function public.assign_profile_identity() from public, anon, authenticated;

create or replace function public.prepare_challenge_submission()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  challenge_row public.challenges%rowtype;
  attempt_row public.challenge_attempts%rowtype;
begin
  if new.challenge_id is null then return new; end if;
  perform pg_advisory_xact_lock(hashtext(new.challenge_id::text), hashtext(new.player_id::text));
  select * into challenge_row from public.challenges where id = new.challenge_id for share;
  if not found then raise exception 'Challenge not found.'; end if;
  if challenge_row.status <> 'active' or now() < challenge_row.opens_at or now() >= challenge_row.closes_at then
    raise exception 'This challenge is not accepting submissions.';
  end if;
  if current_user not in ('service_role','postgres') and (
    auth.uid() is null or auth.uid() <> new.player_id or not exists (
      select 1 from public.profiles p where p.id = auth.uid() and p.role = 'player' and p.status = 'active'
    )
  ) then
    raise exception 'An active player may submit only for their own account.';
  end if;
  select * into attempt_row
  from public.challenge_attempts a
  where a.id = new.attempt_id and a.challenge_id = new.challenge_id and a.player_id = new.player_id
  for update;
  if not found or attempt_row.status <> 'started' or now() >= attempt_row.expires_at then
    raise exception 'This attempt is missing or has expired.';
  end if;
  new.attempt_number := attempt_row.attempt_number;
  new.game_id := null;
  new.submitted_at := now();
  new.status := 'submitted';
  new.reviewed_by := null;
  new.reviewed_at := null;
  new.feedback := null;
  update public.challenge_attempts set status = 'submitted', finished_at = now() where id = attempt_row.id;
  return new;
end;
$$;

drop trigger if exists prepare_challenge_submission on public.submissions;
create trigger prepare_challenge_submission
before insert on public.submissions
for each row execute function public.prepare_challenge_submission();
revoke all on function public.prepare_challenge_submission() from public, anon, authenticated;

create or replace function public.prepare_score_audit()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  maximum integer;
begin
  if new.challenge_id is not null then
    select maximum_points into maximum from public.challenges where id = new.challenge_id;
    if maximum is null then raise exception 'Challenge not found.'; end if;
    select season_id into new.season_id from public.challenges where id = new.challenge_id;
    if new.points < 0 or new.points > maximum then
      raise exception 'Score must be between zero and the challenge maximum.';
    end if;
  elsif new.season_id is null then
    select id into new.season_id from public.seasons where slug = 'season-01';
  end if;
  new.awarded_by := coalesce(auth.uid(), new.awarded_by, new.verified_by);
  new.verified_by := coalesce(new.awarded_by, new.verified_by);
  new.reason := coalesce(nullif(trim(new.reason), ''), nullif(trim(new.notes), ''), 'Administrator score entry');
  return new;
end;
$$;

create or replace function public.write_score_audit()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  insert into public.score_audit_logs (
    score_id, player_id, challenge_id, previous_points, new_points, changed_by, reason
  ) values (
    new.id, new.player_id, new.challenge_id,
    case when tg_op = 'UPDATE' then old.points else null end,
    new.points, new.awarded_by, new.reason
  );
  return new;
end;
$$;

drop trigger if exists prepare_score_audit on public.scores;
create trigger prepare_score_audit
before insert or update on public.scores
for each row execute function public.prepare_score_audit();
drop trigger if exists write_score_audit on public.scores;
create trigger write_score_audit
after insert or update on public.scores
for each row execute function public.write_score_audit();
revoke all on function public.prepare_score_audit() from public, anon, authenticated;
revoke all on function public.write_score_audit() from public, anon, authenticated;

insert into public.score_audit_logs (score_id, player_id, challenge_id, previous_points, new_points, changed_by, reason, created_at)
select s.id, s.player_id, s.challenge_id, null, s.points, s.awarded_by, coalesce(nullif(trim(s.reason), ''), 'Existing verified score'), s.created_at
from public.scores s
where not exists (select 1 from public.score_audit_logs a where a.score_id = s.id);

-- The legacy view includes display_name (currently populated from full_name).
-- Revoke its API access and publish a deliberately limited replacement.
revoke all on public.leaderboard from anon, authenticated;

create or replace view public.season_leaderboard as
with totals as (
  select
    season.id as season_id,
    season.slug as season_slug,
    p.player_id,
    p.gamer_tag,
    coalesce(sum(s.points), 0)::integer as total_points,
    count(*) filter (where s.placement = 1)::integer as first_place_finishes,
    count(distinct s.challenge_id)::integer as completed_challenges
  from public.profiles p
  cross join public.seasons season
  left join public.scores s on s.player_id = p.id and s.season_id = season.id
  where p.role = 'player' and p.status = 'active'
  group by season.id, season.slug, p.id, p.player_id, p.gamer_tag
)
select
  season_id,
  season_slug,
  player_id,
  gamer_tag,
  total_points,
  first_place_finishes,
  dense_rank() over (partition by season_id order by total_points desc)::integer as current_rank,
  completed_challenges
from totals;
grant select on public.season_leaderboard to anon, authenticated;

alter table public.seasons enable row level security;
alter table public.game_categories enable row level security;
alter table public.challenges enable row level security;
alter table public.challenge_questions enable row level security;
alter table public.challenge_attempts enable row level security;
alter table public.score_audit_logs enable row level security;
alter table public.achievements enable row level security;
alter table public.player_achievements enable row level security;

drop policy if exists "Players read own profile" on public.profiles;
drop policy if exists "Players update own profile" on public.profiles;
drop policy if exists "Admins read all profiles" on public.profiles;
drop policy if exists "Admins update profiles" on public.profiles;
create policy profiles_read_self_or_admin on public.profiles
for select to authenticated using (id = auth.uid() or public.is_admin());
create policy profiles_update_self_or_admin on public.profiles
for update to authenticated
using (id = auth.uid() or public.is_admin())
with check ((id = auth.uid() and role = 'player' and status = 'active') or public.is_admin());

create policy seasons_read_public on public.seasons
for select to anon, authenticated using (status in ('upcoming','active','completed'));
create policy seasons_admin_manage on public.seasons
for all to authenticated using (public.is_admin()) with check (public.is_admin());

create policy game_categories_read_active on public.game_categories
for select to anon, authenticated using (is_active);
create policy game_categories_admin_manage on public.game_categories
for all to authenticated using (public.is_admin()) with check (public.is_admin());

create policy challenges_read_published on public.challenges
for select to authenticated using (status in ('upcoming','active','closed') and exists (
  select 1 from public.profiles p where p.id = auth.uid() and p.role = 'player' and p.status = 'active'
));
create policy challenges_admin_manage on public.challenges
for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy challenge_questions_read_available on public.challenge_questions
for select to authenticated using (exists (
  select 1 from public.challenges c
  where c.id = challenge_id and c.status = 'active'
    and now() >= c.opens_at and now() < c.closes_at
));
create policy challenge_questions_admin_manage on public.challenge_questions
for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy challenge_attempts_read_self_or_admin on public.challenge_attempts
for select to authenticated using (player_id = auth.uid() or public.is_admin());

drop policy if exists "Players read published games" on public.games;
drop policy if exists "Admins insert games" on public.games;
drop policy if exists "Admins update games" on public.games;
create policy legacy_games_read_published on public.games
for select to authenticated using (status in ('published','closed'));
create policy legacy_games_admin_manage on public.games
for all to authenticated using (public.is_admin()) with check (public.is_admin());

drop policy if exists "Players read own submissions" on public.submissions;
drop policy if exists "Players submit own entries" on public.submissions;
drop policy if exists "Admins read submissions" on public.submissions;
create policy submissions_read_self_or_admin on public.submissions
for select to authenticated using (player_id = auth.uid() or public.is_admin());
create policy submissions_insert_self on public.submissions
for insert to authenticated with check (
  player_id = auth.uid() and exists (
    select 1 from public.profiles p
    where p.id = auth.uid() and p.role = 'player' and p.status = 'active'
  )
);
create policy submissions_admin_update on public.submissions
for update to authenticated using (public.is_admin()) with check (public.is_admin());

drop policy if exists "Players read scores" on public.scores;
drop policy if exists "Admins insert scores" on public.scores;
drop policy if exists "Admins update scores" on public.scores;
create policy scores_read_self_or_admin on public.scores
for select to authenticated using (player_id = auth.uid() or public.is_admin());
create policy scores_admin_insert on public.scores
for insert to authenticated with check (public.is_admin());
create policy scores_admin_update on public.scores
for update to authenticated using (public.is_admin()) with check (public.is_admin());

drop policy if exists "Players read published announcements" on public.announcements;
drop policy if exists "Admins manage announcements" on public.announcements;
create policy announcements_read_published on public.announcements
for select to anon, authenticated using (is_published);
create policy announcements_admin_manage on public.announcements
for all to authenticated using (public.is_admin()) with check (public.is_admin());

create policy score_audit_read_admin on public.score_audit_logs
for select to authenticated using (public.is_admin());
create policy achievements_read_active on public.achievements
for select to anon, authenticated using (is_active);
create policy achievements_admin_manage on public.achievements
for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy player_achievements_read_self_or_admin on public.player_achievements
for select to authenticated using (player_id = auth.uid() or public.is_admin());
create policy player_achievements_admin_manage on public.player_achievements
for all to authenticated using (public.is_admin()) with check (public.is_admin());

grant select on public.seasons, public.game_categories, public.achievements to anon, authenticated;
grant insert, update, delete on public.seasons, public.game_categories, public.challenges, public.achievements, public.player_achievements to authenticated;
grant select, insert, update on public.challenges, public.challenge_questions to authenticated;
grant select on public.challenge_attempts to authenticated;
grant select, insert, update on public.submissions to authenticated;
grant select, insert, update on public.scores to authenticated;
grant select on public.score_audit_logs, public.player_achievements to authenticated;
