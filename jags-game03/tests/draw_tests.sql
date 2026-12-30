-- Behavioural tests for 018_draw_and_guess.sql. Each check raises an exception on failure.
\set ON_ERROR_STOP on

-- ---------- setup ----------
-- Load the real migration first, so its functions and types exist before the helpers reference them.
\i ../supabase/migrations/018_draw_and_guess.sql

-- Test clock: replace the migration's _draw_now() so time is controlled by the test (set after the migration loads).
create or replace function public._draw_now() returns timestamptz
language sql stable as $$ select current_setting('test.now')::timestamptz $$;



create or replace function pg_temp.as_user(p uuid) returns void language sql as $$
  select set_config('test.uid', coalesce(p::text, ''), false)
$$;
create or replace function pg_temp.at(t timestamptz) returns void language sql as $$
  select set_config('test.now', t::text, false)
$$;
create or replace function pg_temp.check(cond boolean, msg text) returns void language plpgsql as $$
begin
  if not coalesce(cond, false) then raise exception 'FAIL: %', msg; end if;
  raise notice 'PASS: %', msg;
end $$;
create or replace function pg_temp.expect_error(q text, expected text, msg text) returns void language plpgsql as $$
declare err text;
begin
  begin execute q; exception when others then err := sqlerrm; end;
  if err is null or position(expected in err) = 0 then
    raise exception 'FAIL: % (expected error containing "%", got "%")', msg, expected, coalesce(err, 'no error');
  end if;
  raise notice 'PASS: % [%]', msg, err;
end $$;
create or replace function pg_temp.session(p_player uuid, p_diff text) returns public.draw_sessions
language sql stable as $$
  select s.* from public.draw_sessions s
  join public.games g on g.id = s.game_id
  where g.slug = 'draw-and-guess' and s.player_id = p_player and s.difficulty = p_diff
$$;


update public.games set status = 'published' where slug = 'draw-and-guess';

insert into public.profiles (id) values
  ('00000000-0000-0000-0000-00000000000a'),  -- A: main player
  ('00000000-0000-0000-0000-00000000000b'),  -- B: speed-bonus player
  ('00000000-0000-0000-0000-00000000000c');  -- C: blank-submit player

insert into public.draw_prompts (difficulty, prompt) values
  ('easy','apple'),('easy','rainbow'),
  ('medium','bicycle'),('medium','lighthouse'),
  ('hard','jet lag'),('hard','photosynthesis');

\set A '''00000000-0000-0000-0000-00000000000a'''
\set B '''00000000-0000-0000-0000-00000000000b'''
\set C '''00000000-0000-0000-0000-00000000000c'''
\set T0 '''2026-12-30 10:00:00+00'''
\set STROKE '''[{"pts":[[0,0],[10,10]],"color":"#000","size":4}]'''::jsonb

-- ---------- 1. creating drawings ----------
select pg_temp.as_user(:A);
select pg_temp.at(:T0);
do $$
declare v jsonb := public.draw_get_state();
begin
  perform pg_temp.check(jsonb_array_length(v->'drawings') = 3, 'get_state creates three drawings');
  perform pg_temp.check((v->>'submitted_count')::int = 0, 'no drawings submitted yet');
  perform pg_temp.check(not exists (select 1 from jsonb_array_elements(v->'drawings') d where d->>'status' <> 'waiting'),
                        'timers do not start before the first stroke');
  perform pg_temp.check((select count(distinct difficulty) from public.draw_sessions where player_id = '00000000-0000-0000-0000-00000000000a') = 3,
                        'one drawing per difficulty');
end $$;

-- ---------- 2. first stroke starts the correct duration per tier ----------
select pg_temp.at(:T0);
select public.draw_append_strokes('easy', 0, :STROKE);
select pg_temp.check((pg_temp.session(:A, 'easy')).deadline_at = '2026-12-30 10:03:00+00'::timestamptz, 'easy gets 3 minutes from first stroke');

select pg_temp.at('2026-12-30 10:00:10+00');
select public.draw_append_strokes('medium', 0, :STROKE);
select pg_temp.check((pg_temp.session(:A, 'medium')).deadline_at = '2026-12-30 10:04:10+00'::timestamptz, 'medium gets 4 minutes');

select public.draw_append_strokes('hard', 0, :STROKE);
select pg_temp.check((pg_temp.session(:A, 'hard')).deadline_at = '2026-12-30 10:05:10+00'::timestamptz, 'hard gets 5 minutes');

-- ---------- 3. duplicate batches are idempotent ----------
select pg_temp.check((public.draw_append_strokes('easy', 0, :STROKE)->>'accepted')::boolean = false,
                     'duplicate batch seq is not stored twice');

-- ---------- 4. refresh never restarts the timer ----------
select pg_temp.at('2026-12-30 10:01:40+00');
do $$
declare v jsonb := public.draw_get_state(); d jsonb;
begin
  select x into d from jsonb_array_elements(v->'drawings') x where x->>'difficulty' = 'easy';
  perform pg_temp.check((d->>'seconds_remaining')::int = 80, 'refresh shows the remaining time, not a fresh 3 minutes');
  perform pg_temp.check((select deadline_at from public.draw_sessions s where s.player_id = '00000000-0000-0000-0000-00000000000a' and s.difficulty = 'easy')
                        = '2026-12-30 10:03:00+00'::timestamptz, 'deadline unchanged after refresh');
end $$;

-- Restore strokes after refresh.
do $$
begin
  perform pg_temp.check(jsonb_array_length(public.draw_load_strokes('easy')) = 1, 'saved strokes reload after refresh');
end $$;

-- ---------- 5. expiry: strokes after deadline + grace are refused ----------
select pg_temp.at('2026-12-30 10:03:07+00');   -- easy deadline 10:03:00, grace 5s, so this is past grace
select pg_temp.check((public.draw_append_strokes('easy', 1, '[{"pts":[[1,1]]}]'::jsonb)->>'accepted')::boolean = false,
                     'strokes after expiry are refused');
do $$
declare s public.draw_sessions := pg_temp.session('00000000-0000-0000-0000-00000000000a', 'easy');
begin
  perform pg_temp.check(s.status = 'submitted' and s.timed_out and s.submitted_at = s.deadline_at,
                        'expired drawing closes at its deadline and is marked timed out');
end $$;

-- ---------- 6. submit inside the grace window is marked timed out, at the deadline ----------
select pg_temp.at('2026-12-30 10:04:12+00');  -- medium deadline 10:04:10, now inside grace
select public.draw_submit('medium');
do $$
declare s public.draw_sessions := pg_temp.session('00000000-0000-0000-0000-00000000000a', 'medium');
begin
  perform pg_temp.check(s.timed_out and s.submitted_at = s.deadline_at, 'grace-window submit is timed out at the deadline');
end $$;

-- ---------- 7. normal submit, no bonus when slow ----------
select pg_temp.at('2026-12-30 10:04:50+00');
select public.draw_submit('hard');
do $$
declare s public.draw_sessions := pg_temp.session('00000000-0000-0000-0000-00000000000a', 'hard');
begin
  perform pg_temp.check(s.status = 'submitted' and not s.timed_out and s.submitted_at = '2026-12-30 10:04:50+00'::timestamptz,
                        'on-time submit is recorded at the submit time');
  perform pg_temp.check(not exists (select 1 from public.draw_score_events where session_id = s.id),
                        'no speed bonus for a 4m40s drawing');
end $$;

do $$
declare v jsonb := public.draw_get_state();
begin
  perform pg_temp.check((v->>'all_submitted')::boolean, 'all three drawings submitted reports all_submitted');
end $$;

-- ---------- 8. speed bonus: strictly under 60 seconds, once per drawing ----------
select pg_temp.as_user(:B);
select pg_temp.at(:T0);
select public.draw_get_state();
select public.draw_append_strokes('medium', 0, :STROKE);
select pg_temp.at('2026-12-30 10:00:59+00');
select public.draw_submit('medium');                       -- 59s: qualifies
select pg_temp.check(exists (select 1 from public.draw_score_events e join public.draw_sessions s on s.id = e.session_id
                             where s.player_id = :B and s.difficulty = 'medium' and e.points = 50),
                     'drawing finished in 59s earns +50');

select pg_temp.at(:T0);
select public.draw_append_strokes('easy', 0, :STROKE);
select pg_temp.at('2026-12-30 10:01:00+00');
select public.draw_submit('easy');                         -- exactly 60s: does not qualify
select pg_temp.check(not exists (select 1 from public.draw_score_events e join public.draw_sessions s on s.id = e.session_id
                                 where s.player_id = :B and s.difficulty = 'easy'),
                     'exactly 60 seconds does not earn the bonus');

select pg_temp.at('2026-12-30 10:20:00+00');
select public.draw_append_strokes('hard', 0, :STROKE);
select pg_temp.at('2026-12-30 10:20:30+00');
select public.draw_submit('hard');                         -- 30s: qualifies
select public.draw_submit('medium');                       -- resubmit: no second bonus
select public.draw_submit('hard');                         -- resubmit: no second bonus
do $$
declare total integer;
begin
  select coalesce(sum(points), 0) into total from public.draw_score_events where player_id = '00000000-0000-0000-0000-00000000000b';
  perform pg_temp.check(total = 100, 'two qualifying drawings give 100 and resubmits add nothing');
end $$;

-- ---------- 9. blank submit and bad input ----------
select pg_temp.as_user(:C);
select pg_temp.at(:T0);
select public.draw_get_state();
select pg_temp.expect_error($q$select public.draw_submit('easy')$q$, 'no_strokes', 'cannot submit a blank drawing');
select pg_temp.expect_error($q$select public.draw_append_strokes('easy', 0, '{"not":"array"}'::jsonb)$q$, 'bad_strokes', 'non-array strokes are rejected');
select pg_temp.expect_error($q$select public.draw_append_strokes('easy', 0, '[]'::jsonb)$q$, 'bad_strokes', 'empty batch is rejected');
select pg_temp.expect_error($q$select public.draw_append_strokes('expert', 0, '[{"a":1}]'::jsonb)$q$, 'bad_difficulty', 'unknown difficulty is rejected');

-- ---------- 10. authentication required ----------
select pg_temp.as_user(null);
select pg_temp.expect_error($q$select public.draw_get_state()$q$, 'sign_in_required', 'anonymous callers are refused');

\i game03_stage_tests.sql

\echo ''
\echo 'ALL GAME 03 TESTS PASSED'
