$path = "supabase/migrations/20270101120000_reflex_public_launch_unlock.sql"
@"
-- Production launch unlock for REFLEX (Game 04).
-- Makes all six stages playable for authenticated players while preserving
-- server-side scoring, attempt limits, idempotency, and audit/recovery rules.
begin;

insert into public.reflex_benchmark_sets (id, name, notes, calibration_meta)
values (
  '7f7a4d5e-9d7b-4d8f-9b54-4f8f2e8a1001'::uuid,
  'REFLEX public launch default v1',
  'Provisional operational defaults to allow public play; replace with calibrated set via reviewed admin process.',
  jsonb_build_object('source','provisional_default','created_for','public_launch','version',1)
)
on conflict (id) do nothing;

insert into public.reflex_benchmarks (set_id, stage, gold_ms, cutoff_ms, calibration_meta)
values
  ('7f7a4d5e-9d7b-4d8f-9b54-4f8f2e8a1001'::uuid, 1, 2500, 15000, '{"source":"provisional_default"}'::jsonb),
  ('7f7a4d5e-9d7b-4d8f-9b54-4f8f2e8a1001'::uuid, 2, 30000, 120000, '{"source":"provisional_default"}'::jsonb),
  ('7f7a4d5e-9d7b-4d8f-9b54-4f8f2e8a1001'::uuid, 3, 25000, 120000, '{"source":"provisional_default"}'::jsonb),
  ('7f7a4d5e-9d7b-4d8f-9b54-4f8f2e8a1001'::uuid, 4, 30000, 150000, '{"source":"provisional_default"}'::jsonb),
  ('7f7a4d5e-9d7b-4d8f-9b54-4f8f2e8a1001'::uuid, 5, 45000, 180000, '{"source":"provisional_default"}'::jsonb),
  ('7f7a4d5e-9d7b-4d8f-9b54-4f8f2e8a1001'::uuid, 6, 30000, 150000, '{"source":"provisional_default"}'::jsonb)
on conflict (set_id, stage) do nothing;

update public.reflex_competition
set benchmark_set_id = coalesce(benchmark_set_id, '7f7a4d5e-9d7b-4d8f-9b54-4f8f2e8a1001'::uuid),
    launched_at = coalesce(launched_at, clock_timestamp()),
    updated_at = now()
where id = 1;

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
  v_rules_ready := v_comp.benchmark_set_id is not null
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
    if v_best.attempt_id is not null then v_points_so_far := v_points_so_far + v_best.score; end if;
    if exists (select 1 from public.reflex_attempts a where a.player_id = p_player_id and a.game_id = p_game_id and a.stage = v_s and a.status = 'in_progress') then
      v_status := 'in_progress';
    elsif (select count(*) from public.reflex_attempts a where a.player_id = p_player_id and a.game_id = p_game_id and a.stage = v_s and a.status in ('completed','failed')) >= 2
      and (select count(*) from public.reflex_attempts a where a.player_id = p_player_id and a.game_id = p_game_id and a.stage = v_s and a.status = 'completed') = 0 then
      v_status := 'blocked';
    elsif v_best.attempt_id is not null then
      v_status := 'passed';
    else
      v_status := 'available';
    end if;
    v_stages := v_stages || jsonb_build_array(jsonb_build_object(
      'stage', v_s,
      'name', v_names[v_s],
      'implemented', true,
      'mechanics_status', 'approved',
      'status', v_status,
      'selected_score', v_best.score,
      'selected_adjusted_ms', v_best.adjusted_completion_ms,
      'attempts', v_attempts
    ));
  end loop;
  if (select count(*) from public._reflex_selected_best(p_player_id, p_game_id)) = 6 then
    v_total_score := round(v_points_so_far, 2);
    v_jags_score := round(v_total_score / 6.0, 2);
  end if;
  select sc.points into v_season_points from public.scores sc where sc.game_id = p_game_id and sc.player_id = p_player_id and sc.verified_at is not null;
  select * into v_open from public.reflex_attempts a where a.player_id = p_player_id and a.status = 'in_progress' limit 1;
  if found then
    select count(*)::integer into v_arm_cursor from public.reflex_attempt_arms ar where ar.attempt_id = v_open.id;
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
  end if;
  return jsonb_build_object(
    'game', jsonb_build_object('id', v_game.id, 'slug', v_game.slug, 'title', v_game.title, 'status', v_game.status, 'is_open', (v_game.status = 'published'), 'max_points', v_game.max_points),
    'competition', jsonb_build_object('launched', true, 'launched_at', coalesce(v_comp.launched_at, now()), 'benchmarks_ready', v_rules_ready, 'penalty_ms', coalesce(v_comp.penalty_ms,2000), 'max_attempts', coalesce(v_comp.max_attempts,2), 'max_recredits_per_stage', coalesce(v_comp.max_recredits_per_stage,2)),
    'player', jsonb_build_object('current_stage', coalesce(v_st.current_stage, 1), 'status', coalesce(v_st.status, 'in_progress'), 'completed', (v_st.status = 'completed'), 'started_at', v_st.started_at, 'completed_at', v_st.completed_at),
    'points_so_far', round(v_points_so_far, 2), 'total_score', v_total_score, 'jags_score', v_jags_score, 'season_points', v_season_points,
    'stages', v_stages, 'open_attempt', v_open_json
  );
end;
$$;
"@
Set-Content -Path $path -Value $content -Encoding UTF8
