-- 018_draw_and_guess.sql
-- JAGS1 Game 03: Draw & Guess, DRAWING STAGE ONLY.
-- Requires 001 (profiles, games). Guessing, eligibility, Clean Sheet, Da Vinci and admin come in later migrations.
--
-- Timing model:
--   * The first stroke batch starts the timer. The server stamps first_stroke_at and deadline_at with its own clock.
--   * The browser countdown is for display and auto-submit only. Refreshing never restarts it.
--   * Strokes arriving after deadline + grace are refused, and the drawing is closed as timed out.
--
-- Browser roles have no table access. They call SECURITY DEFINER functions that check auth.uid().

-- 1) Register the game. Status stays 'draft' until launch. Re-runs never overwrite status.
insert into public.games (slug, title, category, description, day_number, status, max_points, config)
values (
  'draw-and-guess', 'Draw & Guess', 'Mixed',
  'Draw three prompts, then guess the sketches of six other artists.',
  3, 'draft', 100,
  '{"drawing_seconds":{"easy":180,"medium":240,"hard":300},"grace_seconds":5,"speed_bonus_under_seconds":60,"speed_bonus_points":50,"tournament_max":100}'::jsonb
)
on conflict (slug) do update
set title = excluded.title,
    description = excluded.description,
    day_number = excluded.day_number,
    max_points = excluded.max_points,
    config = excluded.config;

-- 2) Prompt bank. Admin-only table. Browser roles read prompts only through functions.
create table if not exists public.draw_prompts (
  id uuid primary key default gen_random_uuid(),
  difficulty text not null check (difficulty in ('easy','medium','hard')),
  prompt text not null check (length(btrim(prompt)) between 1 and 120),
  active boolean not null default true,
  unique (difficulty, prompt)
);

-- 3) One drawing per difficulty per player (three drawings per player).
create table if not exists public.draw_sessions (
  id uuid primary key default gen_random_uuid(),
  game_id uuid not null references public.games(id) on delete cascade,
  player_id uuid not null references public.profiles(id) on delete cascade,
  difficulty text not null check (difficulty in ('easy','medium','hard')),
  prompt_id uuid not null references public.draw_prompts(id),
  first_stroke_at timestamptz,
  deadline_at timestamptz,
  submitted_at timestamptz,
  status text not null default 'waiting' check (status in ('waiting','drawing','submitted')),
  timed_out boolean not null default false,
  unique (game_id, player_id, difficulty),
  check (status <> 'drawing' or (first_stroke_at is not null and deadline_at is not null)),
  check (status <> 'submitted' or submitted_at is not null)
);

-- 4) Stroke batches. Idempotent on (session, seq), so a retried upload cannot duplicate strokes.
create table if not exists public.draw_stroke_batches (
  session_id uuid not null references public.draw_sessions(id) on delete cascade,
  seq integer not null check (seq >= 0),
  strokes jsonb not null check (jsonb_typeof(strokes) = 'array'),
  received_at timestamptz not null,
  primary key (session_id, seq)
);

-- 5) Scoring events. One row per (drawing, kind) prevents duplicate awards.
-- Kept separate from public.scores until the leaderboard step.
create table if not exists public.draw_score_events (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.draw_sessions(id) on delete cascade,
  player_id uuid not null references public.profiles(id) on delete cascade,
  kind text not null check (kind in ('drawing_speed')),
  points integer not null check (points > 0),
  created_at timestamptz not null default now(),
  unique (session_id, kind)
);

alter table public.draw_prompts enable row level security;
alter table public.draw_sessions enable row level security;
alter table public.draw_stroke_batches enable row level security;
alter table public.draw_score_events enable row level security;
revoke all on public.draw_prompts, public.draw_sessions, public.draw_stroke_batches, public.draw_score_events
  from public, anon, authenticated;

-- ---------- internal helpers ----------

-- The single clock every timing decision uses. Tests replace this to simulate time.
create or replace function public._draw_now()
returns timestamptz
language sql
stable
security definer
set search_path = public
as $$ select now() $$;

create or replace function public._draw_require_player()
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
    raise exception 'sign_in_required' using errcode = '42501';
  end if;
  if not exists (select 1 from public.profiles where id = v_uid) then
    raise exception 'no_profile' using errcode = '42501';
  end if;
  return v_uid;
end;
$$;

create or replace function public._draw_seconds(p_config jsonb, p_difficulty text)
returns integer
language sql
immutable
set search_path = public
as $$
  select ((p_config -> 'drawing_seconds') ->> p_difficulty)::integer
$$;

-- Closes any drawing whose timer and grace period have run out. Runs before every read and write.
create or replace function public._draw_expire(p_game public.games, p_player uuid, p_now timestamptz)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.draw_sessions s
     set status = 'submitted',
         timed_out = true,
         submitted_at = s.deadline_at
   where s.game_id = p_game.id
     and s.player_id = p_player
     and s.status = 'drawing'
     and p_now > s.deadline_at + make_interval(secs => (p_game.config ->> 'grace_seconds')::integer);
end;
$$;

-- Makes sure the player has one drawing per difficulty, each with a random active prompt. Idempotent.
create or replace function public._draw_ensure_sessions(p_game public.games, p_player uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  d text;
begin
  foreach d in array array['easy','medium','hard'] loop
    if not exists (select 1 from public.draw_prompts where difficulty = d and active) then
      raise exception 'prompts_missing_%', d;
    end if;
    insert into public.draw_sessions (game_id, player_id, difficulty, prompt_id)
    select p_game.id, p_player, d, pr.id
      from (select id from public.draw_prompts where difficulty = d and active order by random() limit 1) pr
    on conflict (game_id, player_id, difficulty) do nothing;
  end loop;
end;
$$;

create or replace function public._draw_state(p_game public.games, p_player uuid, p_now timestamptz)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'drawings', coalesce(jsonb_agg(
      jsonb_build_object(
        'difficulty', s.difficulty,
        'prompt', pr.prompt,
        'status', s.status,
        'timed_out', s.timed_out,
        'drawing_seconds', public._draw_seconds(p_game.config, s.difficulty),
        'first_stroke_at', s.first_stroke_at,
        'deadline_at', s.deadline_at,
        'seconds_remaining', case when s.status = 'drawing'
                                  then greatest(0, ceil(extract(epoch from (s.deadline_at - p_now))))
                             end,
        'submitted_at', s.submitted_at,
        'speed_bonus', exists (select 1 from public.draw_score_events e where e.session_id = s.id)
      )
      order by array_position(array['easy','medium','hard'], s.difficulty)
    ), '[]'::jsonb),
    'submitted_count', count(*) filter (where s.status = 'submitted'),
    'all_submitted', count(*) filter (where s.status = 'submitted') = 3,
    'server_now', p_now
  )
  from public.draw_sessions s
  join public.draw_prompts pr on pr.id = s.prompt_id
  where s.game_id = p_game.id and s.player_id = p_player
$$;

-- ---------- public functions (browser: authenticated only) ----------

-- Returns the player's three drawings, creating them on first call. Safe to call on every page load.
create or replace function public.draw_get_state()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := public._draw_require_player();
  v_game public.games;
  v_now timestamptz := public._draw_now();
begin
  select * into v_game from public.games where slug = 'draw-and-guess' and status = 'published';
  if not found then
    raise exception 'game_not_open';
  end if;
  perform public._draw_ensure_sessions(v_game, v_uid);
  perform public._draw_expire(v_game, v_uid, v_now);
  return public._draw_state(v_game, v_uid, v_now);
end;
$$;

-- Saves one batch of strokes for one drawing. The first accepted batch starts the timer.
-- Returns {accepted:false, reason:'drawing_closed'} once a drawing is closed, instead of raising, so the expiry is kept.
create or replace function public.draw_append_strokes(p_difficulty text, p_seq integer, p_strokes jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := public._draw_require_player();
  v_game public.games;
  v_now timestamptz := public._draw_now();
  v_s public.draw_sessions;
  v_inserted integer;
begin
  if p_difficulty not in ('easy','medium','hard') then
    raise exception 'bad_difficulty';
  end if;
  if p_seq is null or p_seq < 0 then
    raise exception 'bad_seq';
  end if;
  if jsonb_typeof(p_strokes) <> 'array'
     or jsonb_array_length(p_strokes) = 0
     or jsonb_array_length(p_strokes) > 500
     or octet_length(p_strokes::text) > 262144 then
    raise exception 'bad_strokes';
  end if;

  select * into v_game from public.games where slug = 'draw-and-guess' and status = 'published';
  if not found then
    raise exception 'game_not_open';
  end if;

  perform public._draw_expire(v_game, v_uid, v_now);

  select * into v_s from public.draw_sessions
   where game_id = v_game.id and player_id = v_uid and difficulty = p_difficulty
   for update;
  if not found then
    raise exception 'no_such_drawing';
  end if;
  -- Returned, not raised, so the expiry written above is kept.
  if v_s.status = 'submitted' then
    return jsonb_build_object('accepted', false, 'reason', 'drawing_closed', 'server_now', v_now);
  end if;

  if v_s.first_stroke_at is null then
    update public.draw_sessions
       set first_stroke_at = v_now,
           deadline_at = v_now + make_interval(secs => public._draw_seconds(v_game.config, p_difficulty)),
           status = 'drawing'
     where id = v_s.id
    returning * into v_s;
  end if;

  insert into public.draw_stroke_batches (session_id, seq, strokes, received_at)
  values (v_s.id, p_seq, p_strokes, v_now)
  on conflict (session_id, seq) do nothing;
  get diagnostics v_inserted = row_count;

  return jsonb_build_object(
    'accepted', v_inserted = 1,
    'deadline_at', v_s.deadline_at,
    'server_now', v_now
  );
end;
$$;

-- Returns saved stroke batches in order, so a refreshed browser can redraw the canvas.
create or replace function public.draw_load_strokes(p_difficulty text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := public._draw_require_player();
  v_game public.games;
begin
  select * into v_game from public.games where slug = 'draw-and-guess' and status = 'published';
  if not found then
    raise exception 'game_not_open';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('seq', b.seq, 'strokes', b.strokes) order by b.seq)
      from public.draw_stroke_batches b
      join public.draw_sessions s on s.id = b.session_id
     where s.game_id = v_game.id and s.player_id = v_uid and s.difficulty = p_difficulty
  ), '[]'::jsonb);
end;
$$;

-- Ends a drawing. Idempotent: submitting twice returns the same state and awards no second bonus.
create or replace function public.draw_submit(p_difficulty text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := public._draw_require_player();
  v_game public.games;
  v_now timestamptz := public._draw_now();
  v_s public.draw_sessions;
  v_end timestamptz;
begin
  if p_difficulty not in ('easy','medium','hard') then
    raise exception 'bad_difficulty';
  end if;

  select * into v_game from public.games where slug = 'draw-and-guess' and status = 'published';
  if not found then
    raise exception 'game_not_open';
  end if;

  perform public._draw_expire(v_game, v_uid, v_now);

  select * into v_s from public.draw_sessions
   where game_id = v_game.id and player_id = v_uid and difficulty = p_difficulty
   for update;
  if not found then
    raise exception 'no_such_drawing';
  end if;

  if v_s.status = 'submitted' then
    return public._draw_state(v_game, v_uid, v_now);
  end if;
  if v_s.first_stroke_at is null then
    raise exception 'no_strokes';
  end if;

  -- Submitting inside the grace window counts as the deadline, and is marked timed out.
  v_end := least(v_now, v_s.deadline_at);

  update public.draw_sessions
     set status = 'submitted',
         submitted_at = v_end,
         timed_out = v_now > v_s.deadline_at
   where id = v_s.id;

  -- Speed bonus: finished strictly under the threshold, and not timed out.
  if v_now <= v_s.deadline_at
     and (v_end - v_s.first_stroke_at) < make_interval(secs => (v_game.config ->> 'speed_bonus_under_seconds')::integer) then
    insert into public.draw_score_events (session_id, player_id, kind, points)
    values (v_s.id, v_uid, 'drawing_speed', (v_game.config ->> 'speed_bonus_points')::integer)
    on conflict (session_id, kind) do nothing;
  end if;

  return public._draw_state(v_game, v_uid, v_now);
end;
$$;

-- ---------- grants ----------

revoke all on function public._draw_now() from public, anon, authenticated;
revoke all on function public._draw_require_player() from public, anon, authenticated;
revoke all on function public._draw_seconds(jsonb, text) from public, anon, authenticated;
revoke all on function public._draw_expire(public.games, uuid, timestamptz) from public, anon, authenticated;
revoke all on function public._draw_ensure_sessions(public.games, uuid) from public, anon, authenticated;
revoke all on function public._draw_state(public.games, uuid, timestamptz) from public, anon, authenticated;

revoke all on function public.draw_get_state() from public, anon;
revoke all on function public.draw_append_strokes(text, integer, jsonb) from public, anon;
revoke all on function public.draw_load_strokes(text) from public, anon;
revoke all on function public.draw_submit(text) from public, anon;
grant execute on function public.draw_get_state() to authenticated;
grant execute on function public.draw_append_strokes(text, integer, jsonb) to authenticated;
grant execute on function public.draw_load_strokes(text) to authenticated;
grant execute on function public.draw_submit(text) to authenticated;
