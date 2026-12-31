-- 021_reflex.sql
-- JAGS Season 01 Game 04: REFLEX (shared engine + Stage 01: Quick Trigger).
-- Requires migrations 001-016 only. Safe to apply before 017-020.
-- Stage 01 mechanics are approved (with 45s inactivity warning revision).
-- Stages 02-06 are NOT implemented and cannot be started until their own migrations.
-- No benchmark values are seeded: B and C stay NULL/unset until calibration is complete.
-- Benchmark lock and games.status='published' are both required before an attempt can start.
-- Competition has no deadline: closes_at is never checked for REFLEX.

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- 1) Game registration. Arena 04 (day_number = 4), draft, max_points = 100.
--    Re-runs never change status, opens_at or closes_at and never store secrets in config.
-- ---------------------------------------------------------------------------
insert into public.games (slug, title, category, description, day_number, status, max_points, opens_at, closes_at, config)
values (
  'reflex', 'REFLEX', 'Reaction',
  'Six sequential reaction stages. Two official attempts per stage; mistakes add 2 seconds.',
  4, 'draft', 100, null, null,
  '{"stage_count":6,"max_attempts":2,"penalty_ms":2000,"stages_implemented":[1],"rules_version":1}'::jsonb
)
on conflict (slug) do update
set title = excluded.title,
    category = excluded.category,
    description = excluded.description,
    day_number = excluded.day_number,
    max_points = excluded.max_points;

-- ---------------------------------------------------------------------------
-- 2) Tables
-- ---------------------------------------------------------------------------

create table if not exists public.reflex_benchmark_sets (
  id uuid primary key default gen_random_uuid(),
  label text not null check (char_length(btrim(label)) between 1 and 120),
  notes text not null default '',
  calibration_meta jsonb not null default '{}'::jsonb,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

create table if not exists public.reflex_benchmarks (
  set_id uuid not null references public.reflex_benchmark_sets(id) on delete restrict,
  stage smallint not null check (stage between 1 and 6),
  gold_ms integer not null check (gold_ms > 0),
  cutoff_ms integer not null,
  calibration_meta jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  primary key (set_id, stage),
  check (cutoff_ms > gold_ms)
);

create table if not exists public.reflex_competition (
  id smallint primary key default 1 check (id = 1),
  game_id uuid not null unique references public.games(id) on delete cascade,
  benchmark_set_id uuid references public.reflex_benchmark_sets(id) on delete restrict,
  max_attempts smallint not null default 2 check (max_attempts = 2),
  penalty_ms integer not null default 2000 check (penalty_ms = 2000),
  max_recredits_per_stage smallint not null default 1 check (max_recredits_per_stage = 1),
  launched_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

insert into public.reflex_competition (id, game_id)
select 1, g.id from public.games g where g.slug = 'reflex'
on conflict (id) do nothing;

create table if not exists public.reflex_player_state (
  player_id uuid not null references public.profiles(id) on delete cascade,
  game_id uuid not null references public.games(id) on delete cascade,
  current_stage smallint not null default 1 check (current_stage between 1 and 7),
  status text not null default 'in_progress' check (status in ('in_progress', 'completed')),
  started_at timestamptz not null default now(),
  completed_at timestamptz,
  updated_at timestamptz not null default now(),
  primary key (player_id, game_id),
  check ((status = 'completed' and current_stage = 7 and completed_at is not null)
      or (status = 'in_progress' and current_stage between 1 and 6 and completed_at is null))
);

create table if not exists public.reflex_attempts (
  id uuid primary key default gen_random_uuid(),
  game_id uuid not null references public.games(id) on delete restrict,
  player_id uuid not null references public.profiles(id) on delete restrict,
  stage smallint not null check (stage between 1 and 6),
  attempt_number smallint not null check (attempt_number between 1 and 2),
  benchmark_set_id uuid not null references public.reflex_benchmark_sets(id) on delete restrict,
  gold_ms integer not null check (gold_ms > 0),
  cutoff_ms integer not null check (cutoff_ms > gold_ms),
  penalty_ms integer not null check (penalty_ms = 2000),
  seed bytea not null check (octet_length(seed) = 32),
  seed_hash text not null check (char_length(seed_hash) = 64),
  challenge_payload jsonb not null,
  supersedes_attempt_id uuid references public.reflex_attempts(id) on delete restrict,
  start_request_id uuid not null,
  submit_idempotency_key uuid,
  status text not null default 'in_progress' check (status in ('in_progress', 'completed', 'failed', 'voided_technical')),
  raw_completion_ms bigint check (raw_completion_ms is null or raw_completion_ms >= 0),
  mistake_count integer not null default 0 check (mistake_count >= 0),
  adjusted_completion_ms bigint generated always as (
    case when raw_completion_ms is null then null
         else raw_completion_ms + penalty_ms * mistake_count end
  ) stored,
  score numeric(5, 2) check (score is null or (score >= 0 and score <= 100)),
  failure_reason text,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  completed_at timestamptz,
  voided_by uuid references public.profiles(id) on delete restrict,
  voided_at timestamptz,
  void_reason text,
  progress_valid_taps smallint not null default 0 check (progress_valid_taps between 0 and 1000),
  progress_mistakes integer not null default 0 check (progress_mistakes >= 0),
  last_event_client_t bigint,
  last_event_server_at timestamptz,
  flagged boolean not null default false,
  flag_reasons jsonb not null default '[]'::jsonb,
  flag_reviewed_by uuid references public.profiles(id) on delete set null,
  flag_reviewed_at timestamptz,
  flag_review_note text,
  check ((status = 'in_progress' and finished_at is null)
      or (status = 'completed' and raw_completion_ms is not null and score is not null and finished_at is not null and failure_reason is null)
      or (status = 'failed' and failure_reason is not null and raw_completion_ms is null and score is null and finished_at is not null)
      or (status = 'voided_technical' and void_reason is not null and voided_by is not null and voided_at is not null
          and raw_completion_ms is null and score is null and finished_at is not null))
);

create unique index if not exists reflex_attempts_official_slot_uidx
  on public.reflex_attempts (player_id, stage, attempt_number)
  where status <> 'voided_technical';
create unique index if not exists reflex_attempts_one_open_uidx
  on public.reflex_attempts (player_id)
  where status = 'in_progress';
create unique index if not exists reflex_attempts_start_req_uidx
  on public.reflex_attempts (player_id, start_request_id);
create unique index if not exists reflex_attempts_submit_key_uidx
  on public.reflex_attempts (player_id, submit_idempotency_key)
  where submit_idempotency_key is not null;
create index if not exists reflex_attempts_game_stage_idx
  on public.reflex_attempts (game_id, stage, status);

create table if not exists public.reflex_attempt_arms (
  attempt_id uuid not null references public.reflex_attempts(id) on delete cascade,
  arm_seq integer not null check (arm_seq >= 1),
  foreperiod_ms integer not null check (foreperiod_ms between 1 and 600000),
  issued_at timestamptz not null default now(),
  primary key (attempt_id, arm_seq)
);

create table if not exists public.reflex_attempt_events (
  id uuid primary key default gen_random_uuid(),
  attempt_id uuid not null references public.reflex_attempts(id) on delete cascade,
  event_id text not null check (char_length(event_id) between 1 and 64),
  seq integer not null check (seq >= 1),
  event_type text not null check (event_type in ('arm', 'signal', 'tap', 'visibility', 'heartbeat', 'resume')),
  t_ms bigint not null,
  payload jsonb not null default '{}'::jsonb,
  server_received_at timestamptz not null default now(),
  unique (attempt_id, event_id),
  unique (attempt_id, seq)
);
create index if not exists reflex_attempt_events_attempt_seq_idx
  on public.reflex_attempt_events (attempt_id, seq);

create table if not exists public.reflex_recovery_requests (
  id uuid primary key default gen_random_uuid(),
  attempt_id uuid not null references public.reflex_attempts(id) on delete restrict,
  player_id uuid not null references public.profiles(id) on delete restrict,
  stage smallint not null check (stage between 1 and 6),
  category text not null check (category in ('device_fault', 'browser_crash', 'network_outage', 'other')),
  description text not null check (char_length(btrim(description)) between 3 and 1000),
  client_checkpoint jsonb,
  status text not null default 'pending' check (status in ('pending', 'approved_resume', 'approved_recredit', 'denied')),
  requested_at timestamptz not null default now(),
  resolved_by uuid references public.profiles(id) on delete restrict,
  resolved_at timestamptz,
  resolution_note text,
  replacement_attempt_id uuid references public.reflex_attempts(id) on delete restrict
);
create unique index if not exists reflex_recovery_one_pending_uidx
  on public.reflex_recovery_requests (attempt_id)
  where status = 'pending';
create index if not exists reflex_recovery_status_idx
  on public.reflex_recovery_requests (status, requested_at desc);

create table if not exists public.reflex_audit_log (
  id uuid primary key default gen_random_uuid(),
  game_id uuid references public.games(id) on delete restrict,
  player_id uuid references public.profiles(id) on delete restrict,
  attempt_id uuid references public.reflex_attempts(id) on delete restrict,
  actor_id uuid references public.profiles(id) on delete restrict,
  action text not null check (char_length(action) between 1 and 80),
  detail jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists reflex_audit_created_idx on public.reflex_audit_log (created_at desc);
create index if not exists reflex_audit_player_idx on public.reflex_audit_log (player_id, created_at desc);

-- ---------------------------------------------------------------------------
-- 3) Triggers: immutability, append-only audit/history, benchmark locking
-- ---------------------------------------------------------------------------

create or replace function public._reflex_deny_mutation()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  raise exception 'REFLEX records in % are append-only.', tg_table_name;
end;
$$;

drop trigger if exists reflex_audit_append_only on public.reflex_audit_log;
create trigger reflex_audit_append_only
before update or delete on public.reflex_audit_log
for each row execute function public._reflex_deny_mutation();

drop trigger if exists reflex_arms_append_only on public.reflex_attempt_arms;
create trigger reflex_arms_append_only
before update or delete on public.reflex_attempt_arms
for each row execute function public._reflex_deny_mutation();

create or replace function public._reflex_arm_insert_guard()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if not exists (
    select 1 from public.reflex_attempts a
    where a.id = new.attempt_id and a.status = 'in_progress'
  ) then
    raise exception 'Cannot issue an arm on a non-open attempt.';
  end if;
  return new;
end;
$$;

drop trigger if exists reflex_arm_insert_guard on public.reflex_attempt_arms;
create trigger reflex_arm_insert_guard
before insert on public.reflex_attempt_arms
for each row execute function public._reflex_arm_insert_guard();

create or replace function public._reflex_event_guard()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op in ('UPDATE', 'DELETE') then
    raise exception 'REFLEX event log is append-only.';
  end if;
  if not exists (
    select 1 from public.reflex_attempts a
    where a.id = new.attempt_id and a.status = 'in_progress'
  ) then
    raise exception 'Cannot append events to a non-open attempt.';
  end if;
  if new.event_type in ('arm', 'signal') and new.payload ? 'arm_seq' and (new.payload->>'arm_seq') is not null then
    if not exists (
      select 1 from public.reflex_attempt_arms ar
      where ar.attempt_id = new.attempt_id
        and ar.arm_seq = (new.payload->>'arm_seq')::integer
    ) then
      raise exception 'Event references an arm sequence not issued by the server.';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists reflex_event_guard on public.reflex_attempt_events;
create trigger reflex_event_guard
before insert or update or delete on public.reflex_attempt_events
for each row execute function public._reflex_event_guard();

create or replace function public._reflex_benchmark_guard()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_set_id uuid;
begin
  v_set_id := coalesce(old.set_id, new.set_id);
  if exists (select 1 from public.reflex_competition c where c.launched_at is not null)
     or exists (select 1 from public.reflex_competition c where c.benchmark_set_id = v_set_id)
     or exists (select 1 from public.reflex_attempts a where a.benchmark_set_id = v_set_id) then
    raise exception 'Benchmark set is selected or launched and its values are immutable.';
  end if;
  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

drop trigger if exists reflex_benchmark_guard on public.reflex_benchmarks;
create trigger reflex_benchmark_guard
before insert or update or delete on public.reflex_benchmarks
for each row execute function public._reflex_benchmark_guard();

create or replace function public._reflex_benchmark_set_guard()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'DELETE' then
    if exists (select 1 from public.reflex_competition c where c.benchmark_set_id = old.id)
       or exists (select 1 from public.reflex_attempts a where a.benchmark_set_id = old.id) then
      raise exception 'Benchmark set is in use and cannot be deleted.';
    end if;
    return old;
  end if;
  return new;
end;
$$;

drop trigger if exists reflex_benchmark_set_guard on public.reflex_benchmark_sets;
create trigger reflex_benchmark_set_guard
before delete on public.reflex_benchmark_sets
for each row execute function public._reflex_benchmark_set_guard();

create or replace function public._reflex_competition_guard()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'REFLEX competition singleton cannot be deleted.';
  end if;
  if old.launched_at is not null then
    if new.launched_at is distinct from old.launched_at
       or new.benchmark_set_id is distinct from old.benchmark_set_id
       or new.max_attempts is distinct from old.max_attempts
       or new.penalty_ms is distinct from old.penalty_ms
       or new.game_id is distinct from old.game_id then
      raise exception 'REFLEX competition is launched and locked.';
    end if;
  end if;
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists reflex_competition_guard on public.reflex_competition;
create trigger reflex_competition_guard
before update or delete on public.reflex_competition
for each row execute function public._reflex_competition_guard();

create or replace function public._reflex_attempts_guard()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'REFLEX attempts can never be deleted.';
  end if;

  if new.id <> old.id
     or new.game_id <> old.game_id
     or new.player_id <> old.player_id
     or new.stage <> old.stage
     or new.attempt_number <> old.attempt_number
     or new.benchmark_set_id <> old.benchmark_set_id
     or new.gold_ms <> old.gold_ms
     or new.cutoff_ms <> old.cutoff_ms
     or new.penalty_ms <> old.penalty_ms
     or new.seed <> old.seed
     or new.seed_hash <> old.seed_hash
     or new.challenge_payload <> old.challenge_payload
     or new.start_request_id <> old.start_request_id
     or new.started_at <> old.started_at
     or new.supersedes_attempt_id is distinct from old.supersedes_attempt_id then
    raise exception 'REFLEX attempt identity, seed, and benchmark snapshot fields are immutable.';
  end if;

  if old.status <> 'in_progress' then
    if new.status <> old.status
       or new.raw_completion_ms is distinct from old.raw_completion_ms
       or new.mistake_count <> old.mistake_count
       or new.score is distinct from old.score
       or new.failure_reason is distinct from old.failure_reason
       or new.finished_at is distinct from old.finished_at
       or new.completed_at is distinct from old.completed_at
       or new.voided_by is distinct from old.voided_by
       or new.voided_at is distinct from old.voided_at
       or new.void_reason is distinct from old.void_reason
       or new.flag_reasons is distinct from old.flag_reasons
       or new.submit_idempotency_key is distinct from old.submit_idempotency_key
       or new.progress_valid_taps <> old.progress_valid_taps
       or new.progress_mistakes <> old.progress_mistakes
        or new.last_event_client_t is distinct from old.last_event_client_t
        or new.last_event_server_at is distinct from old.last_event_server_at
        or new.flagged is distinct from old.flagged then
      raise exception 'Finalized REFLEX attempts are immutable.';
    end if;
    return new;
  end if;

  if new.status = 'voided_technical' then
    if new.raw_completion_ms is not null or new.score is not null
       or new.void_reason is null or new.voided_by is null or new.voided_at is null then
      raise exception 'Technical void requires audit fields and no score.';
    end if;
  elsif new.status = 'completed' then
    if new.raw_completion_ms is null or new.score is null or new.finished_at is null then
      raise exception 'Completed attempt requires completion time and score.';
    end if;
  elsif new.status = 'failed' then
    if new.failure_reason is null or new.raw_completion_ms is not null or new.score is not null or new.finished_at is null then
      raise exception 'Failed attempt requires failure reason and cannot carry a score.';
    end if;
  elsif new.status <> 'in_progress' then
    raise exception 'Invalid attempt status transition.';
  end if;

  return new;
end;
$$;

drop trigger if exists reflex_attempts_guard on public.reflex_attempts;
create trigger reflex_attempts_guard
before update or delete on public.reflex_attempts
for each row execute function public._reflex_attempts_guard();

-- ---------------------------------------------------------------------------
-- 4) Row level security and table grants
-- ---------------------------------------------------------------------------

alter table public.reflex_benchmark_sets enable row level security;
alter table public.reflex_benchmarks enable row level security;
alter table public.reflex_competition enable row level security;
alter table public.reflex_player_state enable row level security;
alter table public.reflex_attempts enable row level security;
alter table public.reflex_attempt_arms enable row level security;
alter table public.reflex_attempt_events enable row level security;
alter table public.reflex_recovery_requests enable row level security;
alter table public.reflex_audit_log enable row level security;

revoke all on public.reflex_benchmark_sets, public.reflex_benchmarks, public.reflex_competition,
  public.reflex_player_state, public.reflex_attempts, public.reflex_attempt_arms,
  public.reflex_attempt_events, public.reflex_recovery_requests, public.reflex_audit_log
  from public, anon, authenticated;
grant all on public.reflex_benchmark_sets, public.reflex_benchmarks, public.reflex_competition,
  public.reflex_player_state, public.reflex_attempts, public.reflex_attempt_arms,
  public.reflex_attempt_events, public.reflex_recovery_requests, public.reflex_audit_log
  to service_role;

-- ---------------------------------------------------------------------------
-- 5) Pure helpers: scoring, deterministic PRNG, config, Stage 01 classifier
-- ---------------------------------------------------------------------------

create or replace function public.reflex_score_for_time(
  p_adjusted_ms bigint,
  p_gold_ms integer,
  p_cutoff_ms integer
)
returns numeric(5, 2)
language plpgsql
immutable
set search_path = public
as $$
declare
  v_raw numeric;
begin
  if p_gold_ms is null or p_cutoff_ms is null or p_gold_ms <= 0 or p_cutoff_ms <= p_gold_ms then
    raise exception 'Benchmark bounds are invalid.';
  end if;
  if p_adjusted_ms is null then
    return null;
  end if;
  if p_adjusted_ms <= p_gold_ms then
    return 100.00;
  end if;
  if p_adjusted_ms >= p_cutoff_ms then
    return 0.00;
  end if;
  v_raw := 100.0 * (p_cutoff_ms - p_adjusted_ms)::numeric / (p_cutoff_ms - p_gold_ms)::numeric;
  return round(least(100::numeric, greatest(0::numeric, v_raw)), 2);
end;
$$;

create or replace function public._reflex_prng_int(
  p_seed bytea,
  p_stream text,
  p_index integer,
  p_min integer,
  p_max integer
)
returns integer
language sql
immutable
security definer
set search_path = public
as $$
  select (p_min::bigint + (
    ('x' || encode(substring(h.d from 1 for 4), 'hex'))::bit(32)::bigint
    % (p_max - p_min + 1)::bigint
  ))::integer
  from (select digest(p_seed || convert_to(p_stream || ':' || p_index::text, 'UTF8'), 'sha256') as d) h;
$$;

create or replace function public._reflex_s1_config()
returns jsonb
language sql
immutable
set search_path = public
as $$
  select jsonb_build_object(
    'version', 1,
    'trial_count', 8,
    'foreperiod_min_ms', 1000,
    'foreperiod_max_ms', 3000,
    'inter_round_cooldown_ms', 250,
    'false_start_lockout_ms', 600,
    'start_lead_in_ms', 1000,
    'penalty_ms', 2000,
    'spacing_tolerance_ms', 30,
    'min_reaction_ms', 90,
    'flag_median_reaction_ms', 120,
    'multi_pointer_bounce_ms', 80,
    'inactivity_warn_ms', 45000,
    'inactivity_limit_ms', 60000,
    'max_wall_ms', 1800000,
    'clock_skew_allowance_ms', 5000
  );
$$;

create or replace function public._reflex_stage_names()
returns text[]
language sql
immutable
set search_path = public
as $$
  select array['Quick Trigger', 'Colour Rush', 'Rapid Fire', 'Target Hunt', 'Flash Memory', 'Dodge']::text[];
$$;

create or replace function public._reflex_merge_flags(p_a jsonb, p_b jsonb)
returns jsonb
language plpgsql
immutable
set search_path = public
as $$
declare
  v_out jsonb := '[]'::jsonb;
  v_val text;
begin
  if p_a is not null and jsonb_typeof(p_a) = 'array' then
    for v_val in select value from jsonb_array_elements_text(p_a) loop
      if v_val is not null and not exists (select 1 from jsonb_array_elements_text(v_out) x(y) where y = v_val) then
        v_out := v_out || to_jsonb(v_val);
      end if;
    end loop;
  end if;
  if p_b is not null and jsonb_typeof(p_b) = 'array' then
    for v_val in select value from jsonb_array_elements_text(p_b) loop
      if v_val is not null and not exists (select 1 from jsonb_array_elements_text(v_out) x(y) where y = v_val) then
        v_out := v_out || to_jsonb(v_val);
      end if;
    end loop;
  end if;
  return v_out;
end;
$$;

-- Pure Stage 01 event-log classifier.
-- Server is authoritative: it supplies p_arms (server-issued arm_seq -> foreperiod_ms).
-- Reaction-time anomalies only add review flags; they never fail or zero an attempt.
create or replace function public._reflex_classify_s1(
  p_events jsonb,
  p_arms jsonb,
  p_cfg jsonb
)
returns jsonb
language plpgsql
immutable
set search_path = public
as $$
declare
  v_trial_count integer := (p_cfg->>'trial_count')::integer;
  v_cooldown integer := (p_cfg->>'inter_round_cooldown_ms')::integer;
  v_lockout integer := (p_cfg->>'false_start_lockout_ms')::integer;
  v_penalty_ms integer := (p_cfg->>'penalty_ms')::integer;
  v_tol integer := (p_cfg->>'spacing_tolerance_ms')::integer;
  v_min_react integer := (p_cfg->>'min_reaction_ms')::integer;
  v_med_react integer := (p_cfg->>'flag_median_reaction_ms')::integer;
  v_bounce integer := (p_cfg->>'multi_pointer_bounce_ms')::integer;
  v_inactivity integer := (p_cfg->>'inactivity_limit_ms')::integer;
  v_warn integer := (p_cfg->>'inactivity_warn_ms')::integer;
  v_max_wall integer := (p_cfg->>'max_wall_ms')::integer;

  v_phase text := 'lead_in';
  v_expected_round integer := 1;
  v_t0 bigint;
  v_prev_t bigint;
  v_first_t bigint;
  v_last_t bigint;
  v_armed_start bigint;
  v_armed_seq integer;
  v_armed_foreperiod bigint;
  v_signal_at bigint;
  v_lockout_until bigint;
  v_cooldown_until bigint;
  v_last_tap_t bigint;
  v_last_arm_seq integer := 0;
  v_is_hidden boolean := false;
  v_idle_visible_ms bigint := 0;

  v_mistakes integer := 0;
  v_valid_taps integer := 0;
  v_ignored_taps integer := 0;
  v_bounce_taps integer := 0;
  v_reactions jsonb := '[]'::jsonb;
  v_flags jsonb := '[]'::jsonb;
  v_failure_reason text;
  v_raw_completion_ms bigint;
  v_complete boolean := false;
  v_median numeric;

  v_e jsonb;
  v_type text;
  v_t bigint;
  v_rnd integer;
  v_aseq integer;
  v_trusted boolean;
  v_button integer;
  v_reaction bigint;
  v_gap bigint;
begin
  if p_events is null or jsonb_typeof(p_events) <> 'array' then
    return jsonb_build_object('valid', false, 'error', 'events_not_array');
  end if;

  for v_e in select value from jsonb_array_elements(p_events) loop
    if jsonb_typeof(v_e) <> 'object'
       or jsonb_typeof(v_e->'t') is distinct from 'number' then
      return jsonb_build_object('valid', false, 'error', 'bad_event_shape');
    end if;
    if ((v_e->>'t')::numeric) <> floor((v_e->>'t')::numeric) then
      return jsonb_build_object('valid', false, 'error', 'non_integer_time');
    end if;
    v_t := (v_e->>'t')::bigint;
    v_type := v_e->>'type';

    if v_type not in ('arm', 'signal', 'tap', 'visibility', 'heartbeat', 'resume') then
      return jsonb_build_object('valid', false, 'error', 'unknown_event_type');
    end if;

    if v_t < 0 then
      return jsonb_build_object('valid', false, 'error', 'negative_time');
    end if;
    if v_prev_t is not null and v_t < v_prev_t then
      return jsonb_build_object('valid', false, 'error', 'non_monotonic_time');
    end if;

    if v_first_t is null then v_first_t := v_t; end if;
    v_last_t := v_t;

    if v_prev_t is not null and not v_is_hidden then
      v_idle_visible_ms := v_idle_visible_ms + (v_t - v_prev_t);
    end if;

    if (v_last_t - v_first_t) > v_max_wall then
      v_failure_reason := 'wall_time_exceeded';
      exit;
    end if;
    if v_idle_visible_ms > v_inactivity and not v_complete then
      v_failure_reason := 'inactivity_timeout';
      exit;
    end if;

    v_prev_t := v_t;

    if v_type = 'visibility' then
      v_is_hidden := coalesce((v_e->>'hidden')::boolean, false);

    elsif v_type = 'resume' then
      if not v_complete then
        v_phase := 'resume_ready';
        v_signal_at := null;
      end if;
      v_idle_visible_ms := 0;

    elsif v_type = 'heartbeat' then
      null;

    elsif v_type = 'tap' then
      v_trusted := coalesce((v_e->>'trusted')::boolean, false);
      v_button := coalesce((v_e->>'button')::integer, -1);
      if not v_trusted or v_button <> 0 then
        v_ignored_taps := v_ignored_taps + 1;
        continue;
      end if;

      v_idle_visible_ms := 0;
      if v_phase in ('lead_in', 'cooldown', 'lockout', 'resume_ready', 'done') then
        v_ignored_taps := v_ignored_taps + 1;
        continue;
      end if;

      if v_last_tap_t is not null and (v_t - v_last_tap_t) < v_bounce then
        v_bounce_taps := v_bounce_taps + 1;
      end if;
      v_last_tap_t := v_t;

      if v_phase = 'armed' then
        v_mistakes := v_mistakes + 1;
        v_phase := 'lockout';
        v_lockout_until := v_t + v_lockout;
        v_signal_at := null;
        continue;
      end if;

      if v_phase = 'signal' then
        v_reaction := v_t - v_signal_at;
        v_reactions := v_reactions || to_jsonb(v_reaction);
        v_valid_taps := v_valid_taps + 1;
        if v_reaction < v_min_react
           and not exists (select 1 from jsonb_array_elements_text(v_flags) f(x) where x = 'reaction_under_min') then
          v_flags := v_flags || jsonb_build_array('reaction_under_min');
        end if;

        if v_expected_round >= v_trial_count then
          v_complete := true;
          v_raw_completion_ms := v_t - v_t0;
          v_phase := 'done';
        else
          v_expected_round := v_expected_round + 1;
          v_phase := 'cooldown';
          v_cooldown_until := v_t + v_cooldown;
        end if;
      end if;

    elsif v_type = 'arm' then
      if v_complete then
        continue;
      end if;
      v_rnd := coalesce((v_e->>'round')::integer, 0);
      v_aseq := coalesce((v_e->>'arm_seq')::integer, 0);
      if v_rnd <> v_expected_round then
        return jsonb_build_object('valid', false, 'error', 'arm_wrong_round');
      end if;
      if v_aseq < 1 or v_aseq <= v_last_arm_seq then
        return jsonb_build_object('valid', false, 'error', 'arm_seq_not_increasing');
      end if;
      if p_arms is null or not (p_arms ? v_aseq::text) then
        return jsonb_build_object('valid', false, 'error', 'unknown_arm_seq');
      end if;

      if v_phase = 'lead_in' then
        null;
      elsif v_phase = 'cooldown' then
        if v_t < v_cooldown_until - v_tol then
          return jsonb_build_object('valid', false, 'error', 'early_rearm_after_cooldown');
        end if;
      elsif v_phase = 'lockout' then
        if v_t < v_lockout_until - v_tol then
          return jsonb_build_object('valid', false, 'error', 'early_rearm_after_lockout');
        end if;
      elsif v_phase = 'resume_ready' then
        if v_lockout_until is not null and v_t < v_lockout_until - v_tol then
          return jsonb_build_object('valid', false, 'error', 'early_rearm_after_lockout');
        end if;
        if v_cooldown_until is not null and v_t < v_cooldown_until - v_tol then
          return jsonb_build_object('valid', false, 'error', 'early_rearm_after_cooldown');
        end if;
      else
        return jsonb_build_object('valid', false, 'error', 'unexpected_arm_phase');
      end if;

      -- First accepted arm of the run always establishes T0 (even if a resume happened during initial lead-in).
      if v_t0 is null then
        v_t0 := v_t;
      end if;

      v_last_arm_seq := v_aseq;
      v_armed_seq := v_aseq;
      v_armed_foreperiod := (p_arms->>v_aseq::text)::bigint;
      v_armed_start := v_t;
      v_signal_at := null;
      v_phase := 'armed';

    elsif v_type = 'signal' then
      if v_phase <> 'armed' then
        continue;
      end if;
      v_rnd := coalesce((v_e->>'round')::integer, 0);
      v_aseq := coalesce((v_e->>'arm_seq')::integer, 0);
      if v_aseq <> v_armed_seq then
        continue;
      end if;
      if v_rnd <> v_expected_round then
        return jsonb_build_object('valid', false, 'error', 'signal_wrong_round');
      end if;
      v_gap := (v_t - v_armed_start) - v_armed_foreperiod;
      if abs(v_gap) > v_tol then
        return jsonb_build_object('valid', false, 'error', 'signal_spacing_violation');
      end if;
      v_signal_at := v_t;
      v_phase := 'signal';
    end if;
  end loop;

  if v_complete and (v_raw_completion_ms is null or v_t0 is null) then
    return jsonb_build_object('valid', false, 'error', 'missing_start_anchor');
  end if;

  if v_valid_taps > 0 then
    select round((percentile_cont(0.5) within group (order by val))::numeric, 2)
    into v_median
    from (
      select value::numeric as val from jsonb_array_elements_text(v_reactions)
    ) r;

    if v_median < v_med_react
       and not exists (select 1 from jsonb_array_elements_text(v_flags) f(x) where x = 'median_reaction_low') then
      v_flags := v_flags || jsonb_build_array('median_reaction_low');
    end if;
  end if;

  return jsonb_build_object(
    'valid', true,
    'error', null,
    'complete', v_complete,
    'failure_reason', v_failure_reason,
    'raw_completion_ms', v_raw_completion_ms,
    'mistakes', v_mistakes,
    'penalty_total_ms', v_mistakes * v_penalty_ms,
    'adjusted_completion_ms', case when v_raw_completion_ms is not null
                                   then v_raw_completion_ms + v_mistakes * v_penalty_ms else null end,
    'valid_taps', v_valid_taps,
    'reactions_ms', v_reactions,
    'median_reaction_ms', v_median,
    'ignored_taps', v_ignored_taps,
    'bounce_taps', v_bounce_taps,
    'flags', v_flags,
    'expected_round', v_expected_round,
    'phase', v_phase,
    't0', v_t0,
    'last_t', v_last_t,
    'first_t', v_first_t,
    'visible_idle_ms', v_idle_visible_ms,
    'inactivity_warning', (not v_complete and v_idle_visible_ms >= v_warn)
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- 6) Internal helpers (not callable by browser roles)
-- ---------------------------------------------------------------------------

create or replace function public._reflex_require_player()
returns uuid
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'Sign in to play REFLEX.';
  end if;
  if not exists (
    select 1 from public.profiles p
    where p.id = v_uid and p.role = 'player' and p.status = 'active'
  ) then
    raise exception 'Your player profile is not active.';
  end if;
  return v_uid;
end;
$$;

create or replace function public._reflex_require_admin()
returns uuid
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null or not public.current_user_is_admin() then
    raise exception 'Administrator access required.';
  end if;
  return v_uid;
end;
$$;

create or replace function public._reflex_lock_player(p_player uuid)
returns void
language plpgsql
set search_path = public
as $$
begin
  perform pg_advisory_xact_lock(hashtextextended(p_player::text, 41));
end;
$$;

create or replace function public._reflex_audit(
  p_game_id uuid,
  p_player_id uuid,
  p_attempt_id uuid,
  p_action text,
  p_detail jsonb default '{}'::jsonb
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.reflex_audit_log (game_id, player_id, attempt_id, actor_id, action, detail)
  values (p_game_id, p_player_id, p_attempt_id, auth.uid(), p_action, coalesce(p_detail, '{}'::jsonb));
end;
$$;

create or replace function public._reflex_arms_map(p_attempt_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(jsonb_object_agg(ar.arm_seq::text, ar.foreperiod_ms), '{}'::jsonb)
  from public.reflex_attempt_arms ar
  where ar.attempt_id = p_attempt_id;
$$;

create or replace function public._reflex_events_json(p_attempt_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', ev.event_id,
    'seq', ev.seq,
    'type', ev.event_type,
    't', ev.t_ms,
    'round', (ev.payload->>'round')::integer,
    'arm_seq', (ev.payload->>'arm_seq')::integer,
    'hidden', (ev.payload->>'hidden')::boolean,
    'trusted', (ev.payload->>'trusted')::boolean,
    'button', (ev.payload->>'button')::integer
  ) order by ev.seq), '[]'::jsonb)
  from public.reflex_attempt_events ev
  where ev.attempt_id = p_attempt_id;
$$;

create or replace function public._reflex_ingest_events(p_attempt_id uuid, p_events jsonb)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_e jsonb;
  v_id text;
  v_seq integer;
  v_type text;
  v_t bigint;
  v_payload jsonb;
  v_existing record;
  v_max_t bigint;
begin
  if p_events is null then
    return;
  end if;
  if jsonb_typeof(p_events) <> 'array' then
    raise exception 'Events must be a JSON array.';
  end if;
  if jsonb_array_length(p_events) > 2000 then
    raise exception 'Too many events in one batch.';
  end if;

  for v_e in select value from jsonb_array_elements(p_events) loop
    if jsonb_typeof(v_e) <> 'object' then
      raise exception 'Event must be an object.';
    end if;
    v_id := coalesce(v_e->>'id', '');
    if char_length(v_id) < 1 or char_length(v_id) > 64 then
      raise exception 'Event id is invalid.';
    end if;
    v_type := coalesce(v_e->>'type', '');
    if v_type not in ('arm', 'signal', 'tap', 'visibility', 'heartbeat', 'resume') then
      raise exception 'Unsupported event type.';
    end if;
    if jsonb_typeof(v_e->'t') is distinct from 'number'
       or ((v_e->>'t')::numeric) <> floor((v_e->>'t')::numeric) then
      raise exception 'Event timestamp must be an integer.';
    end if;
    v_t := (v_e->>'t')::bigint;
    if v_t < 0 or v_t > 100000000 then
      raise exception 'Event timestamp out of range.';
    end if;
    v_seq := coalesce((v_e->>'seq')::integer, 0);
    if v_seq < 1 then
      raise exception 'Event sequence must be positive.';
    end if;

    v_payload := jsonb_build_object(
      'round', case when jsonb_typeof(v_e->'round') = 'number' then (v_e->>'round')::integer end,
      'arm_seq', case when jsonb_typeof(v_e->'arm_seq') = 'number' then (v_e->>'arm_seq')::integer end,
      'hidden', case when jsonb_typeof(v_e->'hidden') = 'boolean' then (v_e->>'hidden')::boolean end,
      'trusted', case when jsonb_typeof(v_e->'trusted') = 'boolean' then (v_e->>'trusted')::boolean end,
      'button', case when jsonb_typeof(v_e->'button') = 'number' then (v_e->>'button')::integer end
    );

    select ev.seq, ev.event_type, ev.t_ms, ev.payload into v_existing
    from public.reflex_attempt_events ev
    where ev.attempt_id = p_attempt_id and ev.event_id = v_id;

    if found then
      if v_existing.seq <> v_seq or v_existing.event_type <> v_type
         or v_existing.t_ms <> v_t or v_existing.payload <> v_payload then
        raise exception 'Event idempotency conflict.';
      end if;
      continue;
    end if;

    if exists (
      select 1 from public.reflex_attempt_events ev
      where ev.attempt_id = p_attempt_id and ev.seq = v_seq
    ) then
      raise exception 'Event sequence conflict.';
    end if;

    insert into public.reflex_attempt_events
      (attempt_id, event_id, seq, event_type, t_ms, payload, server_received_at)
    values
      (p_attempt_id, v_id, v_seq, v_type, v_t, v_payload, now());
  end loop;

  select max(ev.t_ms) into v_max_t
  from public.reflex_attempt_events ev
  where ev.attempt_id = p_attempt_id;

  if v_max_t is not null then
    update public.reflex_attempts a
    set last_event_client_t = v_max_t,
        last_event_server_at = now()
    where a.id = p_attempt_id;
  end if;
end;
$$;

create or replace function public._reflex_clock_check(p_attempt public.reflex_attempts)
returns text
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_server_ms bigint;
  v_max_t bigint;
  v_first_t bigint;
  v_skew integer := 5000;
begin
  v_server_ms := greatest(0, floor(extract(epoch from (now() - p_attempt.started_at)) * 1000))::bigint;
  select min(ev.t_ms), max(ev.t_ms) into v_first_t, v_max_t
  from public.reflex_attempt_events ev
  where ev.attempt_id = p_attempt.id;

  if v_max_t is null then
    return null;
  end if;
  if v_max_t > v_server_ms + v_skew then
    return 'client_timeline_ahead_of_server';
  end if;
  if v_first_t is not null and (v_max_t - v_first_t) > v_server_ms + v_skew then
    return 'client_span_exceeds_server_wall';
  end if;
  return null;
end;
$$;

create or replace function public._reflex_append_flag(p_attempt_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.reflex_attempts a
  set flagged = true,
      flag_reasons = case
        when exists (select 1 from jsonb_array_elements_text(a.flag_reasons) f(x) where x = p_reason)
        then a.flag_reasons
        else a.flag_reasons || jsonb_build_array(p_reason)
      end
  where a.id = p_attempt_id;
end;
$$;

create or replace function public._reflex_fail_open_attempt(
  p_attempt_id uuid,
  p_reason text,
  p_flags jsonb default '[]'::jsonb,
  p_mistakes integer default null,
  p_valid_taps integer default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_a public.reflex_attempts%rowtype;
  v_merged jsonb;
begin
  select * into v_a from public.reflex_attempts a where a.id = p_attempt_id for update;
  if not found or v_a.status <> 'in_progress' then
    return;
  end if;

  v_merged := public._reflex_merge_flags(v_a.flag_reasons, coalesce(p_flags, '[]'::jsonb));

  update public.reflex_attempts a
  set status = 'failed',
      failure_reason = p_reason,
      raw_completion_ms = null,
      score = null,
      finished_at = now(),
      mistake_count = coalesce(p_mistakes, a.mistake_count),
      progress_mistakes = coalesce(p_mistakes, a.progress_mistakes),
      progress_valid_taps = coalesce(p_valid_taps, a.progress_valid_taps)::smallint,
      flagged = (a.flagged or jsonb_array_length(v_merged) > 0),
      flag_reasons = v_merged
  where a.id = p_attempt_id;

  perform public._reflex_audit(v_a.game_id, v_a.player_id, v_a.id, 'attempt_failed',
    jsonb_build_object('stage', v_a.stage, 'attempt_number', v_a.attempt_number, 'reason', p_reason,
      'mistake_count', coalesce(p_mistakes, v_a.mistake_count), 'progress_valid_taps', coalesce(p_valid_taps, v_a.progress_valid_taps)));
end;
$$;

create or replace function public._reflex_selected_best(p_player_id uuid, p_game_id uuid)
returns table (
  stage smallint,
  attempt_id uuid,
  adjusted_completion_ms bigint,
  score numeric,
  mistake_count integer
)
language sql
stable
security definer
set search_path = public
as $$
  select b.stage, b.id, b.adjusted_completion_ms, b.score, b.mistake_count
  from (
    select distinct on (a.stage)
      a.stage, a.id, a.adjusted_completion_ms, a.score, a.mistake_count
    from public.reflex_attempts a
    where a.player_id = p_player_id
      and a.game_id = p_game_id
      and a.status = 'completed'
      and a.adjusted_completion_ms is not null
    order by a.stage, a.adjusted_completion_ms asc, a.score desc, a.completed_at asc, a.id asc
  ) b
  order by b.stage;
$$;

create or replace function public._reflex_write_final_score(p_game_id uuid, p_player_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_total numeric(6, 2);
  v_jags_exact numeric(5, 2);
  v_points integer;
  v_count integer;
  v_stage_scores jsonb;
  v_prev_points integer;
  v_has_score boolean;
  v_changed_rows integer;
begin
  select count(*), round(coalesce(sum(s.score), 0), 2)
  into v_count, v_total
  from public._reflex_selected_best(p_player_id, p_game_id) s;

  if v_count <> 6 then
    raise exception 'All six stages must be completed before writing a final REFLEX score.';
  end if;

  v_jags_exact := round(v_total / 6.0, 2);
  v_points := least(100, greatest(0, round(v_total / 6.0)))::integer;

  select jsonb_agg(coalesce(to_jsonb(x.score), 'null'::jsonb) order by g.stage)
  into v_stage_scores
  from generate_series(1, 6) g(stage)
  left join lateral (
    select s.score from public._reflex_selected_best(p_player_id, p_game_id) s where s.stage = g.stage
  ) x on true;

  insert into public.submissions (game_id, player_id, payload, status, submitted_at)
  values (
    p_game_id, p_player_id,
    jsonb_build_object(
      'source', 'reflex_auto',
      'total_score', v_total,
      'jags_score', v_jags_exact,
      'season_points', v_points,
      'max_stage_score', 100,
      'max_total_score', 600,
      'stage_scores', v_stage_scores
    ),
    'verified', now()
  )
  on conflict (game_id, player_id) do update
    set payload = excluded.payload,
        status = 'verified',
        submitted_at = excluded.submitted_at
    where public.submissions.payload->>'source' = 'reflex_auto'
       or public.submissions.status in ('submitted', 'under_review');

  select sc.points into v_prev_points
  from public.scores sc
  where sc.game_id = p_game_id and sc.player_id = p_player_id
  for update;
  v_has_score := found;

  insert into public.scores as sc (game_id, player_id, points, verified_at, notes)
  values (p_game_id, p_player_id, v_points, now(), 'Automatic scoring - REFLEX')
  on conflict (game_id, player_id) do update
    set points = excluded.points,
        verified_at = excluded.verified_at,
        notes = excluded.notes
    where sc.notes like 'Automatic scoring - REFLEX%'
       or sc.verified_at is null;

  get diagnostics v_changed_rows = row_count;

  if v_changed_rows = 1 and (not v_has_score or v_prev_points is distinct from v_points) then
    insert into public.score_audit_logs (player_id, game_id, previous_points, new_points, changed_by, reason)
    values (p_player_id, p_game_id, v_prev_points, v_points, auth.uid(),
            'Automatic REFLEX score write (total ' || v_total || '/600)');
  end if;
end;
$$;

create or replace function public._reflex_advance_progress(p_game_id uuid, p_player_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_st public.reflex_player_state%rowtype;
  v_s integer;
  v_final_count integer;
  v_completed_count integer;
begin
  loop
    insert into public.reflex_player_state (player_id, game_id)
    values (p_player_id, p_game_id)
    on conflict (player_id, game_id) do nothing;

    select * into v_st from public.reflex_player_state st
    where st.player_id = p_player_id and st.game_id = p_game_id
    for update;

    exit when v_st.status = 'completed' or v_st.current_stage > 6;
    v_s := v_st.current_stage;

    select count(*) filter (where a.status in ('completed', 'failed')),
           count(*) filter (where a.status = 'completed')
    into v_final_count, v_completed_count
    from public.reflex_attempts a
    where a.player_id = p_player_id
      and a.game_id = p_game_id
      and a.stage = v_s
      and a.status <> 'voided_technical';

    exit when v_final_count < 2;
    exit when v_completed_count < 1;

    if v_s < 6 then
      update public.reflex_player_state st
      set current_stage = v_s + 1, updated_at = now()
      where st.player_id = p_player_id and st.game_id = p_game_id;
    else
      update public.reflex_player_state st
      set current_stage = 7, status = 'completed', completed_at = now(), updated_at = now()
      where st.player_id = p_player_id and st.game_id = p_game_id;
      perform public._reflex_write_final_score(p_game_id, p_player_id);
      perform public._reflex_audit(p_game_id, p_player_id, null, 'player_completed_reflex', '{}'::jsonb);
    end if;
  end loop;
end;
$$;

create or replace function public._reflex_attempt_public(p_a public.reflex_attempts)
returns jsonb
language sql
stable
set search_path = public
as $$
  select jsonb_build_object(
    'attempt_id', p_a.id,
    'stage', p_a.stage,
    'attempt_number', p_a.attempt_number,
    'status', p_a.status,
    'score', p_a.score,
    'raw_completion_ms', p_a.raw_completion_ms,
    'mistake_count', p_a.mistake_count,
    'adjusted_completion_ms', p_a.adjusted_completion_ms,
    'penalty_ms', p_a.penalty_ms,
    'gold_ms', p_a.gold_ms,
    'cutoff_ms', p_a.cutoff_ms,
    'failure_reason', p_a.failure_reason,
    'void_reason', p_a.void_reason,
    'supersedes_attempt_id', p_a.supersedes_attempt_id,
    'seed_hash', p_a.seed_hash,
    'seed_reveal', case when p_a.status = 'in_progress' then null else encode(p_a.seed, 'hex') end,
    'flagged', p_a.flagged,
    'flag_reasons', p_a.flag_reasons,
    'started_at', p_a.started_at,
    'finished_at', p_a.finished_at,
    'completed_at', p_a.completed_at
  );
$$;

create or replace function public._reflex_state(p_player_id uuid, p_game_id uuid, p_include_events boolean default true)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_game public.games%rowtype;
  v_comp public.reflex_competition%rowtype;
  v_st public.reflex_player_state%rowtype;
  v_open public.reflex_attempts%rowtype;
  v_open_json jsonb;
  v_stages jsonb := '[]'::jsonb;
  v_names text[] := public._reflex_stage_names();
  v_s integer;
  v_status text;
  v_attempts jsonb;
  v_best record;
  v_points_so_far numeric := 0;
  v_total_score numeric;
  v_jags_score numeric;
  v_season_points integer;
  v_rules_ready boolean := false;
  v_arm_cursor integer;
begin
  select * into v_game from public.games g where g.id = p_game_id;
  select * into v_comp from public.reflex_competition c where c.id = 1;

  v_rules_ready := v_comp.launched_at is not null
    and v_comp.benchmark_set_id is not null
    and (select count(*) from public.reflex_benchmarks b
         where b.set_id = v_comp.benchmark_set_id
           and b.gold_ms > 0 and b.cutoff_ms > b.gold_ms) = 6;

  select * into v_st from public.reflex_player_state st
  where st.player_id = p_player_id and st.game_id = p_game_id;

  for v_s in 1..6 loop
    select coalesce(jsonb_agg(public._reflex_attempt_public(a) order by a.attempt_number asc, a.started_at asc), '[]'::jsonb)
    into v_attempts
    from (
      select a.* from public.reflex_attempts a
      where a.player_id = p_player_id and a.game_id = p_game_id and a.stage = v_s
      order by (a.status = 'voided_technical'), a.attempt_number, a.started_at
      limit 12
    ) a;

    select * into v_best from public._reflex_selected_best(p_player_id, p_game_id) s where s.stage = v_s;
    if v_best.attempt_id is not null then
      v_points_so_far := v_points_so_far + v_best.score;
    end if;

    if v_st.status = 'completed' or v_s < coalesce(v_st.current_stage, 1) then
      v_status := 'passed';
    elsif v_s > coalesce(v_st.current_stage, 1) then
      v_status := 'locked';
    elsif exists (
      select 1 from public.reflex_attempts a
      where a.player_id = p_player_id and a.game_id = p_game_id and a.stage = v_s and a.status = 'in_progress'
    ) then
      v_status := 'in_progress';
    elsif (
      select count(*) from public.reflex_attempts a
      where a.player_id = p_player_id and a.game_id = p_game_id and a.stage = v_s and a.status in ('completed', 'failed')
    ) >= 2 and (
      select count(*) from public.reflex_attempts a
      where a.player_id = p_player_id and a.game_id = p_game_id and a.stage = v_s and a.status = 'completed'
    ) = 0 then
      v_status := 'blocked';
    else
      v_status := 'available';
    end if;

    v_stages := v_stages || jsonb_build_array(jsonb_build_object(
      'stage', v_s,
      'name', v_names[v_s],
      'implemented', (v_s = 1),
      'mechanics_status', case when v_s = 1 then 'approved' else 'pending_approval' end,
      'status', v_status,
      'selected_score', v_best.score,
      'selected_adjusted_ms', v_best.adjusted_completion_ms,
      'attempts', v_attempts
    ));
  end loop;

  if v_st.status = 'completed' then
    v_total_score := round(v_points_so_far, 2);
    v_jags_score := round(v_total_score / 6.0, 2);
  end if;
  select sc.points into v_season_points
  from public.scores sc
  where sc.game_id = p_game_id and sc.player_id = p_player_id and sc.verified_at is not null;

  select * into v_open from public.reflex_attempts a
  where a.player_id = p_player_id and a.status = 'in_progress'
  limit 1;

  if found then
    select count(*)::integer into v_arm_cursor
    from public.reflex_attempt_arms ar where ar.attempt_id = v_open.id;

    v_open_json := public._reflex_attempt_public(v_open) || jsonb_build_object(
      'config', v_open.challenge_payload,
      'arm_cursor', coalesce(v_arm_cursor, 0),
      'server_now', now(),
      'server_elapsed_ms', greatest(0, floor(extract(epoch from (now() - v_open.started_at)) * 1000))::bigint,
      'resume_base_ms', case
        when v_open.last_event_client_t is not null
          then v_open.last_event_client_t + greatest(0, floor(extract(epoch from (now() - coalesce(v_open.last_event_server_at, now()))) * 1000))::bigint
        else greatest(0, floor(extract(epoch from (now() - v_open.started_at)) * 1000))::bigint
      end,
      'progress_valid_taps', v_open.progress_valid_taps,
      'progress_mistakes', v_open.progress_mistakes,
      'events', case when p_include_events then public._reflex_events_json(v_open.id) else null end
    );
  else
    v_open_json := null;
  end if;

  return jsonb_build_object(
    'game', jsonb_build_object(
      'id', v_game.id, 'slug', v_game.slug, 'title', v_game.title,
      'status', v_game.status, 'is_open', (v_game.status = 'published'), 'max_points', v_game.max_points
    ),
    'competition', jsonb_build_object(
      'launched', (v_comp.launched_at is not null),
      'launched_at', v_comp.launched_at,
      'benchmarks_ready', v_rules_ready,
      'penalty_ms', v_comp.penalty_ms,
      'max_attempts', v_comp.max_attempts,
      'max_recredits_per_stage', v_comp.max_recredits_per_stage
    ),
    'player', jsonb_build_object(
      'current_stage', coalesce(v_st.current_stage, 1),
      'status', coalesce(v_st.status, 'in_progress'),
      'completed', (v_st.status = 'completed'),
      'started_at', v_st.started_at,
      'completed_at', v_st.completed_at
    ),
    'points_so_far', round(v_points_so_far, 2),
    'total_score', v_total_score,
    'jags_score', v_jags_score,
    'season_points', v_season_points,
    'stages', v_stages,
    'open_attempt', v_open_json
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- 7) REFLEX leaderboard view (server-ordered; clients must not re-sort)
-- ---------------------------------------------------------------------------

create or replace view public.reflex_leaderboard as
with best as (
  select distinct on (a.player_id, a.stage)
    a.player_id, a.stage, a.score, a.adjusted_completion_ms, a.mistake_count
  from public.reflex_attempts a
  join public.games g on g.id = a.game_id and g.slug = 'reflex'
  where a.status = 'completed' and a.adjusted_completion_ms is not null
  order by a.player_id, a.stage, a.adjusted_completion_ms asc, a.score desc, a.completed_at asc, a.id asc
),
per_player as (
  select
    p.id as player_id,
    p.username,
    coalesce(st.status = 'completed' and st.current_stage = 7, false) as is_completed,
    count(b.stage)::integer as stages_completed,
    coalesce(round(sum(b.score), 2), 0.00)::numeric(5, 2) as points_sum,
    sum(b.adjusted_completion_ms)::bigint as combined_adjusted_ms,
    coalesce(sum(b.mistake_count), 0)::integer as total_mistakes,
    max(b.score) filter (where g.stage = 6) as stage06_score,
    jsonb_agg(case when b.score is null then 'null'::jsonb else to_jsonb(b.score) end order by g.stage) as stage_scores
  from public.profiles p
  left join public.reflex_player_state st
    on st.player_id = p.id
   and st.game_id = (select g.id from public.games g where g.slug = 'reflex')
  cross join generate_series(1, 6) as g(stage)
  left join best b on b.player_id = p.id and b.stage = g.stage
  where p.role = 'player' and p.status = 'active'
  group by p.id, p.username, st.status, st.current_stage
),
completed_ranked as (
  select
    pp.*,
    rank() over (
      order by pp.points_sum desc,
               coalesce(pp.combined_adjusted_ms, 0) asc,
               pp.total_mistakes asc,
               coalesce(pp.stage06_score, 0) desc
    )::integer as rank
  from per_player pp
  where pp.is_completed
)
select
  c.username,
  'completed'::text as status,
  c.rank,
  c.points_sum::numeric(5, 2) as total_score,
  round(c.points_sum / 6.0, 2)::numeric(5, 2) as jags_score,
  c.combined_adjusted_ms,
  c.total_mistakes,
  c.stage06_score,
  c.stages_completed,
  c.stage_scores,
  c.points_sum as points_so_far,
  0 as board_section
from completed_ranked c
union all
select
  pp.username,
  'in_progress'::text as status,
  null::integer as rank,
  null::numeric(5, 2) as total_score,
  null::numeric(5, 2) as jags_score,
  null::bigint as combined_adjusted_ms,
  null::integer as total_mistakes,
  null::numeric(5, 2) as stage06_score,
  pp.stages_completed,
  pp.stage_scores,
  pp.points_sum as points_so_far,
  1 as board_section
from per_player pp
where not pp.is_completed
order by board_section asc, rank asc nulls last, stages_completed desc, points_so_far desc, username asc;

revoke all on public.reflex_leaderboard from public, anon, authenticated;
grant select on public.reflex_leaderboard to anon, authenticated;

-- ---------------------------------------------------------------------------
-- 8) Player RPCs
-- ---------------------------------------------------------------------------

create or replace function public.reflex_get_state()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_uid uuid := public._reflex_require_player();
  v_game_id uuid;
begin
  select g.id into v_game_id from public.games g where g.slug = 'reflex';
  if v_game_id is null then
    raise exception 'REFLEX game is not registered.';
  end if;
  return public._reflex_state(v_uid, v_game_id, true);
end;
$$;

create or replace function public.reflex_start_attempt(p_stage integer, p_start_request_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := public._reflex_require_player();
  v_game public.games%rowtype;
  v_comp public.reflex_competition%rowtype;
  v_st public.reflex_player_state%rowtype;
  v_open public.reflex_attempts%rowtype;
  v_bench record;
  v_attempt_number integer;
  v_seed bytea;
  v_payload jsonb;
  v_attempt_id uuid;
begin
  if p_start_request_id is null then
    raise exception 'start_request_id is required.';
  end if;

  perform public._reflex_lock_player(v_uid);

  select * into v_game from public.games g where g.slug = 'reflex' for update;
  if not found then raise exception 'REFLEX game is not registered.'; end if;

  select * into v_open from public.reflex_attempts a
  where a.player_id = v_uid and a.start_request_id = p_start_request_id;
  if found then
    return public._reflex_state(v_uid, v_game.id, true);
  end if;

  if v_game.status <> 'published' then
    raise exception 'REFLEX is not open.';
  end if;

  select * into v_comp from public.reflex_competition c where c.id = 1 for update;
  if v_comp.launched_at is null or v_comp.benchmark_set_id is null then
    raise exception 'REFLEX benchmarks are not calibrated and locked yet.';
  end if;
  if (select count(*) from public.reflex_benchmarks b
      where b.set_id = v_comp.benchmark_set_id and b.gold_ms > 0 and b.cutoff_ms > b.gold_ms) <> 6 then
    raise exception 'All six stage benchmarks must be set before starting.';
  end if;

  if p_stage is null or p_stage < 1 or p_stage > 6 then
    raise exception 'Invalid stage.';
  end if;
  if p_stage <> 1 then
    raise exception 'Stage % mechanics are not yet approved or enabled.', p_stage;
  end if;

  insert into public.reflex_player_state (player_id, game_id)
  values (v_uid, v_game.id)
  on conflict (player_id, game_id) do nothing;

  select * into v_st from public.reflex_player_state st
  where st.player_id = v_uid and st.game_id = v_game.id
  for update;

  if v_st.status = 'completed' or v_st.current_stage > 6 then
    raise exception 'REFLEX is already completed for this player.';
  end if;
  if p_stage <> v_st.current_stage then
    raise exception 'Stage % is not the current unlocked stage (%).', p_stage, v_st.current_stage;
  end if;

  select * into v_open from public.reflex_attempts a
  where a.player_id = v_uid and a.status = 'in_progress'
  for update;
  if found then
    if v_open.stage = p_stage then
      return public._reflex_state(v_uid, v_game.id, true);
    end if;
    raise exception 'An earlier attempt is still open and must be resolved first.';
  end if;

  select count(*) into v_attempt_number
  from public.reflex_attempts a
  where a.player_id = v_uid and a.stage = p_stage and a.status <> 'voided_technical'
    and a.attempt_number = 1;
  if v_attempt_number >= 1 then
    if exists (
      select 1 from public.reflex_attempts a
      where a.player_id = v_uid and a.stage = p_stage and a.status <> 'voided_technical'
        and a.attempt_number = 2
    ) then
      raise exception 'Maximum two official attempts reached for this stage.';
    end if;
    v_attempt_number := 2;
  else
    v_attempt_number := 1;
  end if;

  select b.gold_ms, b.cutoff_ms into v_bench
  from public.reflex_benchmarks b
  where b.set_id = v_comp.benchmark_set_id and b.stage = p_stage;
  if not found then
    raise exception 'Benchmark for stage % is not set.', p_stage;
  end if;

  v_seed := gen_random_bytes(32);
  v_payload := public._reflex_s1_config();

  insert into public.reflex_attempts (
    game_id, player_id, stage, attempt_number, benchmark_set_id,
    gold_ms, cutoff_ms, penalty_ms, seed, seed_hash, challenge_payload, start_request_id
  ) values (
    v_game.id, v_uid, p_stage, v_attempt_number, v_comp.benchmark_set_id,
    v_bench.gold_ms, v_bench.cutoff_ms, v_comp.penalty_ms,
    v_seed, encode(digest(v_seed, 'sha256'), 'hex'), v_payload, p_start_request_id
  )
  returning id into v_attempt_id;

  perform public._reflex_audit(v_game.id, v_uid, v_attempt_id, 'attempt_started',
    jsonb_build_object('stage', p_stage, 'attempt_number', v_attempt_number, 'seed_hash', encode(digest(v_seed, 'sha256'), 'hex')));

  return public._reflex_state(v_uid, v_game.id, true);
end;
$$;

create or replace function public.reflex_arm_round(p_attempt_id uuid, p_arm_seq integer)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := public._reflex_require_player();
  v_a public.reflex_attempts%rowtype;
  v_existing_ms integer;
  v_next_expected integer;
  v_ms integer;
  v_server_elapsed_ms bigint;
  v_max_wall integer;
begin
  perform public._reflex_lock_player(v_uid);
  select * into v_a from public.reflex_attempts a where a.id = p_attempt_id for update;
  if not found or v_a.player_id <> v_uid then
    raise exception 'Attempt not found.';
  end if;
  if v_a.status <> 'in_progress' then
    return jsonb_build_object('ok', false, 'code', 'ATTEMPT_CLOSED', 'status', v_a.status);
  end if;
  if v_a.stage <> 1 then
    raise exception 'Only Stage 01 arms are supported.';
  end if;
  if p_arm_seq is null or p_arm_seq < 1 then
    raise exception 'Invalid arm sequence.';
  end if;

  v_server_elapsed_ms := floor(extract(epoch from (now() - v_a.started_at)) * 1000)::bigint;
  v_max_wall := (v_a.challenge_payload->>'max_wall_ms')::integer;
  if v_server_elapsed_ms > v_max_wall then
    perform public._reflex_fail_open_attempt(v_a.id, 'wall_time_exceeded', '[]'::jsonb, null, v_a.progress_valid_taps);
    perform public._reflex_advance_progress(v_a.game_id, v_a.player_id);
    return jsonb_build_object('ok', false, 'code', 'WALL_TIME_EXCEEDED', 'failed', true, 'state', public._reflex_state(v_uid, v_a.game_id, false));
  end if;

  select ar.foreperiod_ms into v_existing_ms
  from public.reflex_attempt_arms ar
  where ar.attempt_id = v_a.id and ar.arm_seq = p_arm_seq;

  if found then
    return jsonb_build_object('ok', true, 'arm_seq', p_arm_seq, 'foreperiod_ms', v_existing_ms,
      'server_now', now(), 'duplicate', true);
  end if;

  select coalesce(max(ar.arm_seq), 0) + 1 into v_next_expected
  from public.reflex_attempt_arms ar where ar.attempt_id = v_a.id;
  if p_arm_seq <> v_next_expected then
    raise exception 'Arm sequence out of order (expected %).', v_next_expected;
  end if;

  v_ms := public._reflex_prng_int(
    v_a.seed, 's1:fp', p_arm_seq - 1,
    (v_a.challenge_payload->>'foreperiod_min_ms')::integer,
    (v_a.challenge_payload->>'foreperiod_max_ms')::integer
  );

  insert into public.reflex_attempt_arms (attempt_id, arm_seq, foreperiod_ms)
  values (v_a.id, p_arm_seq, v_ms);

  return jsonb_build_object('ok', true, 'arm_seq', p_arm_seq, 'foreperiod_ms', v_ms,
    'server_now', now(), 'duplicate', false);
end;
$$;

create or replace function public.reflex_record_events(p_attempt_id uuid, p_events jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := public._reflex_require_player();
  v_a public.reflex_attempts%rowtype;
  v_class jsonb;
  v_clock_err text;
  v_flag_reason text;
begin
  perform public._reflex_lock_player(v_uid);
  select * into v_a from public.reflex_attempts a where a.id = p_attempt_id for update;
  if not found or v_a.player_id <> v_uid then
    raise exception 'Attempt not found.';
  end if;

  if v_a.status <> 'in_progress' then
    return jsonb_build_object('ok', true, 'already_finalized', true, 'status', v_a.status,
      'state', public._reflex_state(v_uid, v_a.game_id, false));
  end if;

  -- Sub-block rolls back rejected event inserts so a bad batch never poisons future syncs.
  begin
    perform public._reflex_ingest_events(p_attempt_id, p_events);
    select * into v_a from public.reflex_attempts a where a.id = p_attempt_id;

    v_clock_err := public._reflex_clock_check(v_a);
    if v_clock_err is not null then
      raise exception '%', v_clock_err using errcode = 'RF101';
    end if;

    v_class := public._reflex_classify_s1(public._reflex_events_json(p_attempt_id), public._reflex_arms_map(p_attempt_id), v_a.challenge_payload);
    if not (v_class->>'valid')::boolean then
      raise exception '%', 'invalid_event_log:' || coalesce(v_class->>'error', 'unknown') using errcode = 'RF102';
    end if;
  exception
    when sqlstate 'RF101' or sqlstate 'RF102' then
      v_flag_reason := sqlerrm;
      perform public._reflex_append_flag(p_attempt_id, v_flag_reason);
      perform public._reflex_audit(v_a.game_id, v_a.player_id, v_a.id, 'integrity_rejected',
        jsonb_build_object('reason', v_flag_reason, 'context', 'record_events'));
      return jsonb_build_object('ok', false, 'code', 'INTEGRITY_REJECTED', 'reason', v_flag_reason,
        'state', public._reflex_state(v_uid, v_a.game_id, false));
  end;

  update public.reflex_attempts a
  set progress_valid_taps = (v_class->>'valid_taps')::smallint,
      progress_mistakes = (v_class->>'mistakes')::integer
  where a.id = p_attempt_id and a.status = 'in_progress';

  if (v_class->>'failure_reason') is not null then
    perform public._reflex_fail_open_attempt(
      p_attempt_id, v_class->>'failure_reason', v_class->'flags',
      (v_class->>'mistakes')::integer, (v_class->>'valid_taps')::integer
    );
    perform public._reflex_advance_progress(v_a.game_id, v_a.player_id);
    return jsonb_build_object(
      'ok', true, 'failed', true, 'failure_reason', v_class->>'failure_reason',
      'progress', jsonb_build_object('valid_taps', (v_class->>'valid_taps')::integer, 'mistakes', (v_class->>'mistakes')::integer),
      'state', public._reflex_state(v_uid, v_a.game_id, false)
    );
  end if;

  return jsonb_build_object(
    'ok', true,
    'failed', false,
    'progress', jsonb_build_object(
      'valid_taps', (v_class->>'valid_taps')::integer,
      'mistakes', (v_class->>'mistakes')::integer,
      'expected_round', (v_class->>'expected_round')::integer,
      'phase', v_class->>'phase'
    ),
    'state', public._reflex_state(v_uid, v_a.game_id, false)
  );
end;
$$;

create or replace function public.reflex_submit_attempt(
  p_attempt_id uuid,
  p_outcome text default 'complete',
  p_idempotency_key uuid default null,
  p_final_events jsonb default null,
  p_reason text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := public._reflex_require_player();
  v_a public.reflex_attempts%rowtype;
  v_class jsonb;
  v_clock_err text;
  v_score numeric(5, 2);
  v_adjusted bigint;
  v_flags jsonb;
  v_server_elapsed_ms bigint;
  v_max_wall integer;
  v_flag_reason text;
begin
  if p_outcome not in ('complete', 'failed') then
    raise exception 'Invalid submission outcome.';
  end if;

  perform public._reflex_lock_player(v_uid);
  select * into v_a from public.reflex_attempts a where a.id = p_attempt_id for update;
  if not found or v_a.player_id <> v_uid then
    raise exception 'Attempt not found.';
  end if;

  if v_a.status <> 'in_progress' then
    return jsonb_build_object(
      'ok', true, 'duplicate', true, 'outcome', v_a.status,
      'attempt', public._reflex_attempt_public(v_a),
      'state', public._reflex_state(v_uid, v_a.game_id, false)
    );
  end if;

  if v_a.stage <> 1 then
    raise exception 'Stage % is not enabled.', v_a.stage;
  end if;

  if p_idempotency_key is not null and exists (
    select 1 from public.reflex_attempts a
    where a.player_id = v_uid and a.submit_idempotency_key = p_idempotency_key and a.id <> v_a.id
  ) then
    raise exception 'Idempotency key already used for another attempt.';
  end if;

  begin
    if p_final_events is not null then
      perform public._reflex_ingest_events(p_attempt_id, p_final_events);
    end if;
    select * into v_a from public.reflex_attempts a where a.id = p_attempt_id for update;

    v_clock_err := public._reflex_clock_check(v_a);
    if v_clock_err is not null then
      raise exception '%', v_clock_err using errcode = 'RF101';
    end if;

    v_class := public._reflex_classify_s1(public._reflex_events_json(p_attempt_id), public._reflex_arms_map(p_attempt_id), v_a.challenge_payload);
    if not (v_class->>'valid')::boolean then
      raise exception '%', 'invalid_event_log:' || coalesce(v_class->>'error', 'unknown') using errcode = 'RF102';
    end if;
  exception
    when sqlstate 'RF101' or sqlstate 'RF102' then
      v_flag_reason := sqlerrm;
      perform public._reflex_append_flag(p_attempt_id, v_flag_reason);
      perform public._reflex_audit(v_a.game_id, v_a.player_id, v_a.id, 'integrity_rejected',
        jsonb_build_object('reason', v_flag_reason, 'context', 'submit_attempt'));
      return jsonb_build_object('ok', false, 'code', 'INTEGRITY_REJECTED', 'reason', v_flag_reason,
        'state', public._reflex_state(v_uid, v_a.game_id, false));
  end;

  update public.reflex_attempts a
  set progress_valid_taps = (v_class->>'valid_taps')::smallint,
      progress_mistakes = (v_class->>'mistakes')::integer
  where a.id = p_attempt_id and a.status = 'in_progress';

  v_max_wall := (v_a.challenge_payload->>'max_wall_ms')::integer;
  v_server_elapsed_ms := floor(extract(epoch from (now() - v_a.started_at)) * 1000)::bigint;

  if (v_class->>'failure_reason') is not null then
    perform public._reflex_fail_open_attempt(
      p_attempt_id, v_class->>'failure_reason', v_class->'flags',
      (v_class->>'mistakes')::integer, (v_class->>'valid_taps')::integer
    );
  elsif v_server_elapsed_ms > v_max_wall then
    perform public._reflex_fail_open_attempt(
      p_attempt_id, 'wall_time_exceeded', v_class->'flags',
      (v_class->>'mistakes')::integer, (v_class->>'valid_taps')::integer
    );
  elsif p_outcome = 'failed' then
    if p_reason not in ('inactivity_timeout', 'wall_time_exceeded') then
      raise exception 'Unsupported failure reason.';
    end if;
    if p_reason = 'wall_time_exceeded' and v_server_elapsed_ms <= v_max_wall then
      return jsonb_build_object('ok', false, 'code', 'FAILURE_NOT_VERIFIED', 'reason', 'Wall limit has not elapsed.');
    end if;
    if p_reason = 'inactivity_timeout'
       and (v_class->>'visible_idle_ms')::bigint <= ((v_a.challenge_payload->>'inactivity_limit_ms')::integer - 5000) then
      return jsonb_build_object('ok', false, 'code', 'FAILURE_NOT_VERIFIED', 'reason', 'Visible inactivity limit has not elapsed.');
    end if;
    perform public._reflex_fail_open_attempt(
      p_attempt_id, p_reason, v_class->'flags',
      (v_class->>'mistakes')::integer, (v_class->>'valid_taps')::integer
    );
  elsif not (v_class->>'complete')::boolean then
    return jsonb_build_object('ok', false, 'code', 'INCOMPLETE_RUN', 'reason', 'All 8 signals must be tapped to complete Quick Trigger.',
      'valid_taps', (v_class->>'valid_taps')::integer,
      'state', public._reflex_state(v_uid, v_a.game_id, false));
  else
    v_adjusted := (v_class->>'adjusted_completion_ms')::bigint;
    v_score := public.reflex_score_for_time(v_adjusted, v_a.gold_ms, v_a.cutoff_ms);
    v_flags := public._reflex_merge_flags(v_a.flag_reasons, coalesce(v_class->'flags', '[]'::jsonb));

    update public.reflex_attempts a
    set status = 'completed',
        raw_completion_ms = (v_class->>'raw_completion_ms')::bigint,
        mistake_count = (v_class->>'mistakes')::integer,
        score = v_score,
        finished_at = now(),
        completed_at = now(),
        submit_idempotency_key = coalesce(p_idempotency_key, a.submit_idempotency_key),
        progress_valid_taps = (v_class->>'valid_taps')::smallint,
        progress_mistakes = (v_class->>'mistakes')::integer,
        flagged = (a.flagged or jsonb_array_length(v_flags) > 0),
        flag_reasons = v_flags
    where a.id = p_attempt_id;

    perform public._reflex_audit(v_a.game_id, v_a.player_id, v_a.id, 'attempt_completed',
      jsonb_build_object(
        'stage', v_a.stage, 'attempt_number', v_a.attempt_number,
        'raw_completion_ms', (v_class->>'raw_completion_ms')::bigint,
        'mistake_count', (v_class->>'mistakes')::integer,
        'adjusted_completion_ms', v_adjusted, 'score', v_score,
        'server_wall_elapsed_ms', v_server_elapsed_ms
      ));
  end if;

  select * into v_a from public.reflex_attempts a where a.id = p_attempt_id;
  perform public._reflex_advance_progress(v_a.game_id, v_a.player_id);

  return jsonb_build_object(
    'ok', true, 'duplicate', false, 'outcome', v_a.status,
    'attempt', public._reflex_attempt_public(v_a),
    'classification', v_class,
    'state', public._reflex_state(v_uid, v_a.game_id, false)
  );
end;
$$;

create or replace function public.reflex_report_recovery(
  p_attempt_id uuid,
  p_category text,
  p_description text,
  p_client_checkpoint jsonb default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := public._reflex_require_player();
  v_a public.reflex_attempts%rowtype;
  v_req public.reflex_recovery_requests%rowtype;
  v_desc text := btrim(coalesce(p_description, ''));
begin
  if p_category not in ('device_fault', 'browser_crash', 'network_outage', 'other') then
    raise exception 'Invalid recovery category.';
  end if;
  if char_length(v_desc) < 3 or char_length(v_desc) > 1000 then
    raise exception 'Describe the technical problem (3-1000 characters).';
  end if;

  perform public._reflex_lock_player(v_uid);
  select * into v_a from public.reflex_attempts a where a.id = p_attempt_id for update;
  if not found or v_a.player_id <> v_uid then
    raise exception 'Attempt not found.';
  end if;
  if v_a.status <> 'in_progress' then
    raise exception 'Technical recovery can only be requested for an open attempt.';
  end if;

  select * into v_req from public.reflex_recovery_requests r
  where r.attempt_id = p_attempt_id and r.status = 'pending';
  if found then
    return jsonb_build_object('ok', true, 'request_id', v_req.id, 'status', v_req.status, 'duplicate', true);
  end if;

  insert into public.reflex_recovery_requests (attempt_id, player_id, stage, category, description, client_checkpoint)
  values (v_a.id, v_uid, v_a.stage, p_category, v_desc, p_client_checkpoint)
  returning * into v_req;

  perform public._reflex_audit(v_a.game_id, v_uid, v_a.id, 'recovery_requested',
    jsonb_build_object('request_id', v_req.id, 'category', p_category));

  return jsonb_build_object('ok', true, 'request_id', v_req.id, 'status', v_req.status, 'duplicate', false);
end;
$$;

-- ---------------------------------------------------------------------------
-- 9) Admin RPCs
-- ---------------------------------------------------------------------------

create or replace function public.reflex_admin_create_benchmark_set(
  p_label text,
  p_notes text default '',
  p_calibration_meta jsonb default '{}'::jsonb
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := public._reflex_require_admin();
  v_id uuid;
begin
  if char_length(btrim(coalesce(p_label, ''))) < 1 or char_length(btrim(p_label)) > 120 then
    raise exception 'Benchmark set label is required (1-120 characters).';
  end if;
  insert into public.reflex_benchmark_sets (label, notes, calibration_meta, created_by)
  values (btrim(p_label), left(coalesce(p_notes, ''), 2000), coalesce(p_calibration_meta, '{}'::jsonb), v_uid)
  returning id into v_id;

  perform public._reflex_audit(null, null, null, 'benchmark_set_created',
    jsonb_build_object('set_id', v_id, 'label', btrim(p_label)));
  return v_id;
end;
$$;

create or replace function public.reflex_admin_set_benchmark(
  p_set_id uuid,
  p_stage integer,
  p_gold_ms integer,
  p_cutoff_ms integer,
  p_calibration_meta jsonb default '{}'::jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := public._reflex_require_admin();
begin
  if p_stage is null or p_stage < 1 or p_stage > 6 then
    raise exception 'Stage must be between 1 and 6.';
  end if;
  if p_gold_ms is null or p_cutoff_ms is null or p_gold_ms <= 0 or p_cutoff_ms <= p_gold_ms then
    raise exception 'Benchmark values must satisfy 0 < B < C in milliseconds.';
  end if;
  if not exists (select 1 from public.reflex_benchmark_sets s where s.id = p_set_id) then
    raise exception 'Benchmark set not found.';
  end if;

  insert into public.reflex_benchmarks (set_id, stage, gold_ms, cutoff_ms, calibration_meta)
  values (p_set_id, p_stage, p_gold_ms, p_cutoff_ms, coalesce(p_calibration_meta, '{}'::jsonb))
  on conflict (set_id, stage) do update
    set gold_ms = excluded.gold_ms,
        cutoff_ms = excluded.cutoff_ms,
        calibration_meta = excluded.calibration_meta;

  perform public._reflex_audit(null, null, null, 'benchmark_set_stage_updated',
    jsonb_build_object('set_id', p_set_id, 'stage', p_stage, 'gold_ms', p_gold_ms, 'cutoff_ms', p_cutoff_ms));
  return jsonb_build_object('ok', true);
end;
$$;

create or replace function public.reflex_admin_select_benchmark_set(p_set_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := public._reflex_require_admin();
  v_comp public.reflex_competition%rowtype;
begin
  select * into v_comp from public.reflex_competition c where c.id = 1 for update;
  if v_comp.launched_at is not null then
    raise exception 'REFLEX is already launched; benchmark set cannot be changed.';
  end if;
  if not exists (select 1 from public.reflex_benchmark_sets s where s.id = p_set_id) then
    raise exception 'Benchmark set not found.';
  end if;

  update public.reflex_competition c
  set benchmark_set_id = p_set_id
  where c.id = 1;

  perform public._reflex_audit(null, null, null, 'competition_benchmark_selected',
    jsonb_build_object('set_id', p_set_id));
  return jsonb_build_object('ok', true);
end;
$$;

create or replace function public.reflex_admin_launch()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := public._reflex_require_admin();
  v_comp public.reflex_competition%rowtype;
  v_count integer;
begin
  select * into v_comp from public.reflex_competition c where c.id = 1 for update;
  if v_comp.launched_at is not null then
    return jsonb_build_object('ok', true, 'already_launched', true, 'launched_at', v_comp.launched_at);
  end if;
  if v_comp.benchmark_set_id is null then
    raise exception 'Select a calibrated benchmark set before launching.';
  end if;

  select count(*) into v_count from public.reflex_benchmarks b
  where b.set_id = v_comp.benchmark_set_id and b.gold_ms > 0 and b.cutoff_ms > b.gold_ms;
  if v_count <> 6 then
    raise exception 'All six stage benchmarks must be set before launch lock.';
  end if;

  update public.reflex_competition c
  set launched_at = now()
  where c.id = 1
  returning * into v_comp;

  perform public._reflex_audit(v_comp.game_id, null, null, 'competition_launched',
    jsonb_build_object('benchmark_set_id', v_comp.benchmark_set_id));
  return jsonb_build_object('ok', true, 'already_launched', false, 'launched_at', v_comp.launched_at);
end;
$$;

create or replace function public.reflex_admin_resolve_recovery(
  p_request_id uuid,
  p_decision text,
  p_reason text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := public._reflex_require_admin();
  v_req public.reflex_recovery_requests%rowtype;
  v_a public.reflex_attempts%rowtype;
  v_player uuid;
  v_reason text := btrim(coalesce(p_reason, ''));
  v_used integer;
  v_cap integer;
  v_seed bytea;
  v_new_id uuid;
  v_comp public.reflex_competition%rowtype;
begin
  if p_decision not in ('approved_resume', 'approved_recredit', 'denied') then
    raise exception 'Invalid recovery decision.';
  end if;
  if char_length(v_reason) < 3 or char_length(v_reason) > 500 then
    raise exception 'Resolution reason must be 3-500 characters.';
  end if;

  select * into v_req from public.reflex_recovery_requests r where r.id = p_request_id;
  if not found then raise exception 'Recovery request not found.'; end if;
  v_player := v_req.player_id;
  perform public._reflex_lock_player(v_player);

  select * into v_req from public.reflex_recovery_requests r where r.id = p_request_id for update;
  if v_req.status <> 'pending' then
    raise exception 'Recovery request is already resolved.';
  end if;

  select * into v_a from public.reflex_attempts a where a.id = v_req.attempt_id for update;

  if p_decision = 'approved_resume' then
    if v_a.status <> 'in_progress' then
      raise exception 'Attempt is no longer open; cannot approve resume.';
    end if;
    update public.reflex_recovery_requests r
    set status = 'approved_resume', resolved_by = v_uid, resolved_at = now(), resolution_note = v_reason
    where r.id = v_req.id;

  elsif p_decision = 'denied' then
    update public.reflex_recovery_requests r
    set status = 'denied', resolved_by = v_uid, resolved_at = now(), resolution_note = v_reason
    where r.id = v_req.id;

  else
    if v_a.status <> 'in_progress' then
      raise exception 'Only an open attempt can be voided for technical recredit.';
    end if;
    select c.max_recredits_per_stage into v_cap from public.reflex_competition c where c.id = 1;
    select count(*) into v_used
    from public.reflex_recovery_requests r
    where r.player_id = v_player and r.stage = v_req.stage and r.status = 'approved_recredit';
    if v_used >= coalesce(v_cap, 1) then
      raise exception 'Recredit cap of % reached for this stage.', coalesce(v_cap, 1);
    end if;

    update public.reflex_attempts a
    set status = 'voided_technical',
        voided_by = v_uid,
        voided_at = now(),
        void_reason = v_reason,
        finished_at = now()
    where a.id = v_a.id;

    v_seed := gen_random_bytes(32);
    select * into v_comp from public.reflex_competition c where c.id = 1;

    insert into public.reflex_attempts (
      game_id, player_id, stage, attempt_number, benchmark_set_id,
      gold_ms, cutoff_ms, penalty_ms, seed, seed_hash, challenge_payload,
      supersedes_attempt_id, start_request_id
    ) values (
      v_a.game_id, v_a.player_id, v_a.stage, v_a.attempt_number, v_a.benchmark_set_id,
      v_a.gold_ms, v_a.cutoff_ms, v_a.penalty_ms, v_seed,
      encode(digest(v_seed, 'sha256'), 'hex'), v_a.challenge_payload,
      v_a.id, gen_random_uuid()
    )
    returning id into v_new_id;

    update public.reflex_recovery_requests r
    set status = 'approved_recredit', resolved_by = v_uid, resolved_at = now(),
        resolution_note = v_reason, replacement_attempt_id = v_new_id
    where r.id = v_req.id;
  end if;

  perform public._reflex_audit(v_a.game_id, v_player, v_a.id,
    case p_decision
      when 'approved_resume' then 'recovery_approved_resume'
      when 'approved_recredit' then 'recovery_approved_recredit'
      else 'recovery_denied'
    end,
    jsonb_build_object('request_id', v_req.id, 'decision', p_decision, 'reason', v_reason, 'replacement_attempt_id', v_new_id));

  return jsonb_build_object('ok', true, 'decision', p_decision, 'replacement_attempt_id', v_new_id);
end;
$$;

create or replace function public.reflex_admin_review_flag(p_attempt_id uuid, p_note text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := public._reflex_require_admin();
  v_note text := left(btrim(coalesce(p_note, '')), 1000);
  v_a public.reflex_attempts%rowtype;
begin
  select * into v_a from public.reflex_attempts a where a.id = p_attempt_id for update;
  if not found then raise exception 'Attempt not found.'; end if;

  update public.reflex_attempts a
  set flag_reviewed_by = v_uid, flag_reviewed_at = now(), flag_review_note = v_note
  where a.id = p_attempt_id;

  perform public._reflex_audit(v_a.game_id, v_a.player_id, v_a.id, 'flag_reviewed',
    jsonb_build_object('note', v_note));

  return jsonb_build_object('ok', true);
end;
$$;

create or replace function public.reflex_admin_get_overview()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_uid uuid := public._reflex_require_admin();
  v_comp public.reflex_competition%rowtype;
begin
  select * into v_comp from public.reflex_competition c where c.id = 1;

  return jsonb_build_object(
    'competition', jsonb_build_object(
      'benchmark_set_id', v_comp.benchmark_set_id,
      'launched_at', v_comp.launched_at,
      'max_attempts', v_comp.max_attempts,
      'penalty_ms', v_comp.penalty_ms,
      'max_recredits_per_stage', v_comp.max_recredits_per_stage
    ),
    'benchmark_sets', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', s.id, 'label', s.label, 'notes', s.notes, 'calibration_meta', s.calibration_meta,
        'created_at', s.created_at,
        'benchmarks', coalesce((
          select jsonb_agg(jsonb_build_object(
            'stage', b.stage, 'gold_ms', b.gold_ms, 'cutoff_ms', b.cutoff_ms, 'calibration_meta', b.calibration_meta
          ) order by b.stage)
          from public.reflex_benchmarks b where b.set_id = s.id
        ), '[]'::jsonb)
      ) order by s.created_at desc)
      from public.reflex_benchmark_sets s
    ), '[]'::jsonb),
    'pending_recoveries', coalesce((
      select jsonb_agg(jsonb_build_object(
        'request_id', r.id, 'attempt_id', r.attempt_id, 'player_id', r.player_id,
        'username', p.username, 'stage', r.stage, 'category', r.category,
        'description', r.description, 'client_checkpoint', r.client_checkpoint,
        'requested_at', r.requested_at,
        'attempt_number', a.attempt_number, 'raw_progress_taps', a.progress_valid_taps,
        'progress_mistakes', a.progress_mistakes
      ) order by r.requested_at asc)
      from public.reflex_recovery_requests r
      join public.profiles p on p.id = r.player_id
      join public.reflex_attempts a on a.id = r.attempt_id
      where r.status = 'pending'
    ), '[]'::jsonb),
    'recent_recoveries', coalesce((
      select jsonb_agg(x.obj order by (x.obj->>'resolved_at') desc) from (
        select jsonb_build_object(
          'request_id', r.id, 'username', p.username, 'stage', r.stage, 'status', r.status,
          'resolution_note', r.resolution_note, 'resolved_at', r.resolved_at
        ) as obj
        from public.reflex_recovery_requests r
        join public.profiles p on p.id = r.player_id
        where r.status <> 'pending'
        order by r.resolved_at desc nulls last
        limit 30
      ) x
    ), '[]'::jsonb),
    'flagged_attempts', coalesce((
      select jsonb_agg(x.obj order by (x.obj->>'started_at') desc) from (
        select jsonb_build_object(
          'attempt_id', a.id, 'username', p.username, 'stage', a.stage, 'attempt_number', a.attempt_number,
          'status', a.status, 'adjusted_completion_ms', a.adjusted_completion_ms, 'score', a.score,
          'raw_completion_ms', a.raw_completion_ms, 'mistake_count', a.mistake_count,
          'flag_reasons', a.flag_reasons, 'started_at', a.started_at,
          'flag_reviewed_at', a.flag_reviewed_at, 'flag_review_note', a.flag_review_note
        ) as obj
        from public.reflex_attempts a
        join public.profiles p on p.id = a.player_id
        where a.flagged
        order by a.started_at desc
        limit 60
      ) x
    ), '[]'::jsonb),
    'recent_attempts', coalesce((
      select jsonb_agg(x.obj order by (x.obj->>'started_at') desc) from (
        select jsonb_build_object(
          'attempt_id', a.id, 'username', p.username, 'stage', a.stage, 'attempt_number', a.attempt_number,
          'status', a.status, 'adjusted_completion_ms', a.adjusted_completion_ms,
          'raw_completion_ms', a.raw_completion_ms, 'mistake_count', a.mistake_count,
          'score', a.score, 'failure_reason', a.failure_reason, 'seed_hash', a.seed_hash,
          'seed_reveal', case when a.status = 'in_progress' then null else encode(a.seed, 'hex') end,
          'started_at', a.started_at
        ) as obj
        from public.reflex_attempts a
        join public.profiles p on p.id = a.player_id
        order by a.started_at desc
        limit 100
      ) x
    ), '[]'::jsonb),
    'audit', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', l.id, 'action', l.action, 'player_id', l.player_id, 'username', p.username,
        'attempt_id', l.attempt_id, 'actor_id', l.actor_id, 'detail', l.detail, 'created_at', l.created_at
      ) order by l.created_at desc)
      from (
        select * from public.reflex_audit_log al order by al.created_at desc limit 100
      ) l
      left join public.profiles p on p.id = l.player_id
    ), '[]'::jsonb)
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- 10) Function permissions
--     Revoke PUBLIC/anon/authenticated everywhere by default (including _helpers).
-- ---------------------------------------------------------------------------

revoke all on function
  public.reflex_score_for_time(bigint, integer, integer),
  public._reflex_prng_int(bytea, text, integer, integer, integer),
  public._reflex_s1_config(),
  public._reflex_stage_names(),
  public._reflex_classify_s1(jsonb, jsonb, jsonb),
  public._reflex_merge_flags(jsonb, jsonb),
  public._reflex_require_player(),
  public._reflex_require_admin(),
  public._reflex_lock_player(uuid),
  public._reflex_audit(uuid, uuid, uuid, text, jsonb),
  public._reflex_arms_map(uuid),
  public._reflex_events_json(uuid),
  public._reflex_ingest_events(uuid, jsonb),
  public._reflex_clock_check(public.reflex_attempts),
  public._reflex_append_flag(uuid, text),
  public._reflex_fail_open_attempt(uuid, text, jsonb, integer, integer),
  public._reflex_selected_best(uuid, uuid),
  public._reflex_write_final_score(uuid, uuid),
  public._reflex_advance_progress(uuid, uuid),
  public._reflex_attempt_public(public.reflex_attempts),
  public._reflex_state(uuid, uuid, boolean),
  public._reflex_deny_mutation(),
  public._reflex_event_guard(),
  public._reflex_arm_insert_guard(),
  public._reflex_benchmark_guard(),
  public._reflex_benchmark_set_guard(),
  public._reflex_competition_guard(),
  public._reflex_attempts_guard()
from public, anon, authenticated;

grant execute on function
  public.reflex_score_for_time(bigint, integer, integer),
  public._reflex_prng_int(bytea, text, integer, integer, integer),
  public._reflex_s1_config(),
  public._reflex_classify_s1(jsonb, jsonb, jsonb)
to service_role;

revoke all on function
  public.reflex_get_state(),
  public.reflex_start_attempt(integer, uuid),
  public.reflex_arm_round(uuid, integer),
  public.reflex_record_events(uuid, jsonb),
  public.reflex_submit_attempt(uuid, text, uuid, jsonb, text),
  public.reflex_report_recovery(uuid, text, text, jsonb),
  public.reflex_admin_create_benchmark_set(text, text, jsonb),
  public.reflex_admin_set_benchmark(uuid, integer, integer, integer, jsonb),
  public.reflex_admin_select_benchmark_set(uuid),
  public.reflex_admin_launch(),
  public.reflex_admin_resolve_recovery(uuid, text, text),
  public.reflex_admin_review_flag(uuid, text),
  public.reflex_admin_get_overview()
from public, anon;

grant execute on function
  public.reflex_get_state(),
  public.reflex_start_attempt(integer, uuid),
  public.reflex_arm_round(uuid, integer),
  public.reflex_record_events(uuid, jsonb),
  public.reflex_submit_attempt(uuid, text, uuid, jsonb, text),
  public.reflex_report_recovery(uuid, text, text, jsonb),
  public.reflex_admin_create_benchmark_set(text, text, jsonb),
  public.reflex_admin_set_benchmark(uuid, integer, integer, integer, jsonb),
  public.reflex_admin_select_benchmark_set(uuid),
  public.reflex_admin_launch(),
  public.reflex_admin_resolve_recovery(uuid, text, text),
  public.reflex_admin_review_flag(uuid, text),
  public.reflex_admin_get_overview()
to authenticated;
