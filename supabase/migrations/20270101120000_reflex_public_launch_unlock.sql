-- REFLEX public launch: provision default benchmarks, launch, and unlock all stages.
-- Keeps server-side scoring/attempt limits/idempotency/recovery/audit intact.
begin;

do $$
declare v_comp public.reflex_competition%rowtype; v_set_id uuid := '7f7a4d5e-9d7b-4d8f-9b54-4f8f2e8a1001'::uuid;
begin
  select * into v_comp from public.reflex_competition where id=1;
  if v_comp.benchmark_set_id is null then
    insert into public.reflex_benchmark_sets (id, name, notes, calibration_meta)
    values (v_set_id, 'REFLEX public launch default v1',
      'Provisional operational defaults for public launch. Replace via reviewed admin calibration flow.',
      jsonb_build_object('source','provisional_default','created_for','public_launch','version',1))
    on conflict (id) do nothing;
    insert into public.reflex_benchmarks (set_id, stage, gold_ms, cutoff_ms, calibration_meta)
    values
      (v_set_id, 1, 2500, 15000, '{"source":"provisional_default"}'::jsonb),
      (v_set_id, 2, 30000, 120000, '{"source":"provisional_default"}'::jsonb),
      (v_set_id, 3, 25000, 120000, '{"source":"provisional_default"}'::jsonb),
      (v_set_id, 4, 30000, 150000, '{"source":"provisional_default"}'::jsonb),
      (v_set_id, 5, 45000, 180000, '{"source":"provisional_default"}'::jsonb),
      (v_set_id, 6, 30000, 150000, '{"source":"provisional_default"}'::jsonb)
    on conflict (set_id, stage) do nothing;
    update public.reflex_competition
    set benchmark_set_id = v_set_id,
        launched_at = coalesce(launched_at, clock_timestamp()),
        updated_at = now()
    where id = 1;
  else
    update public.reflex_competition set launched_at = coalesce(launched_at, clock_timestamp()), updated_at = now() where id = 1;
  end if;
end $$;

create or replace function public._reflex_state(p_player_id uuid, p_game_id uuid, p_include_events boolean default true)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $fn$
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
  v_final_count integer;
  v_completed_count integer;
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
    select count(*) filter (where a.status in ('completed','failed')), count(*) filter (where a.status='completed')
    into v_final_count, v_completed_count
    from public.reflex_attempts a where a.player_id=p_player_id and a.game_id=p_game_id and a.stage=v_s and a.status <> 'voided_technical';
    if exists (select 1 from public.reflex_attempts a where a.player_id = p_player_id and a.game_id = p_game_id and a.stage = v_s and a.status = 'in_progress') then
      v_status := 'in_progress';
    elsif v_final_count >= 2 and v_completed_count = 0 then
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
$fn$;

create or replace function public.reflex_start_attempt(p_stage integer, p_start_request_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $fn$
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
  if p_start_request_id is null then raise exception 'start_request_id is required.'; end if;
  perform public._reflex_lock_player(v_uid);
  select * into v_game from public.games g where g.slug = 'reflex' for update;
  if not found then raise exception 'REFLEX game is not registered.'; end if;
  select * into v_open from public.reflex_attempts a where a.player_id = v_uid and a.start_request_id = p_start_request_id;
  if found then return public._reflex_state(v_uid, v_game.id, true); end if;
  if v_game.status <> 'published' then raise exception 'REFLEX is not open.'; end if;
  select * into v_comp from public.reflex_competition c where c.id = 1 for update;
  if v_comp.benchmark_set_id is null then raise exception 'REFLEX benchmarks are not configured.'; end if;
  if (select count(*) from public.reflex_benchmarks b where b.set_id = v_comp.benchmark_set_id and b.gold_ms > 0 and b.cutoff_ms > b.gold_ms) <> 6 then
    raise exception 'All six stage benchmarks must be set before starting.';
  end if;
  if p_stage is null or p_stage < 1 or p_stage > 6 then raise exception 'Invalid stage.'; end if;
  if p_stage <> 1 then raise exception 'Use the stage-specific start endpoint for stages 2-6.'; end if;
  insert into public.reflex_player_state (player_id, game_id) values (v_uid, v_game.id) on conflict (player_id, game_id) do nothing;
  select * into v_st from public.reflex_player_state st where st.player_id = v_uid and st.game_id = v_game.id for update;
  select * into v_open from public.reflex_attempts a where a.player_id = v_uid and a.status = 'in_progress' for update;
  if found then
    if v_open.stage = p_stage then return public._reflex_state(v_uid, v_game.id, true); end if;
    raise exception 'An earlier attempt is still open and must be resolved first.';
  end if;
  select count(*) into v_attempt_number from public.reflex_attempts a
  where a.player_id = v_uid and a.stage = p_stage and a.status <> 'voided_technical' and a.attempt_number = 1;
  if v_attempt_number >= 1 then
    if exists (select 1 from public.reflex_attempts a where a.player_id = v_uid and a.stage = p_stage and a.status <> 'voided_technical' and a.attempt_number = 2) then
      raise exception 'Maximum two official attempts reached for this stage.';
    end if;
    v_attempt_number := 2;
  else
    v_attempt_number := 1;
  end if;
  select b.gold_ms, b.cutoff_ms into v_bench from public.reflex_benchmarks b where b.set_id = v_comp.benchmark_set_id and b.stage = p_stage;
  if not found then raise exception 'Benchmark for stage % is not set.', p_stage; end if;
  v_seed := public._reflex_seed();
  v_payload := public._reflex_s1_challenge(v_seed);
  insert into public.reflex_attempts (
    game_id, player_id, stage, attempt_number, benchmark_set_id,
    gold_ms, cutoff_ms, penalty_ms, seed, seed_hash, challenge_payload, start_request_id
  ) values (
    v_game.id, v_uid, p_stage, v_attempt_number, v_comp.benchmark_set_id,
    v_bench.gold_ms, v_bench.cutoff_ms, v_comp.penalty_ms,
    v_seed, encode(digest(v_seed, 'sha256'), 'hex'), v_payload, p_start_request_id
  ) returning id into v_attempt_id;
  perform public._reflex_audit(v_game.id, v_uid, v_attempt_id, 'attempt_started',
    jsonb_build_object('stage', p_stage, 'attempt_number', v_attempt_number, 'start_request_id', p_start_request_id));
  return public._reflex_state(v_uid, v_game.id, true);
end;
$fn$;

create or replace function public.reflex_get_stage_state(p_stage integer)
returns jsonb language plpgsql security definer set search_path = public as $fn$
declare
  v_uid uuid := public._reflex_require_player();
  v_game uuid;
  v_st public.reflex_player_state%rowtype;
  v_attempt public.reflex_attempts%rowtype;
  v_runtime jsonb;
  v_result jsonb;
  v_final_count integer;
  v_completed_count integer;
begin
  if p_stage not between 2 and 6 then raise exception 'Only stages 02-06 use this endpoint.'; end if;
  select id into v_game from public.games where slug='reflex';
  select * into v_st from public.reflex_player_state where player_id=v_uid and game_id=v_game;
  select * into v_attempt from public.reflex_attempts where player_id=v_uid and game_id=v_game and stage=p_stage and status='in_progress';
  if found then
    select state into v_runtime from public.reflex_stage_runtime where attempt_id=v_attempt.id;
    return jsonb_build_object('can_start',false,'status','in_progress','attempt',public._reflex_attempt_public(v_attempt),
      'progress',v_attempt.progress_valid_taps,'mistakes',v_attempt.progress_mistakes,
      'prompt',public._reflex_stage_public_prompt(v_attempt,coalesce(v_runtime,'{}'::jsonb)),
      'recovery',(select jsonb_build_object('status',r.status,'requested_at',r.requested_at,'resolution_note',r.resolution_note)
        from public.reflex_recovery_requests r where r.attempt_id=v_attempt.id order by r.requested_at desc limit 1));
  end if;
  select count(*) filter (where status in ('completed','failed')), count(*) filter (where status='completed')
  into v_final_count, v_completed_count
  from public.reflex_attempts a where a.player_id=v_uid and a.game_id=v_game and a.stage=p_stage and a.status <> 'voided_technical';
  select to_jsonb(a) into v_result from public.reflex_attempts a where a.player_id=v_uid and a.game_id=v_game and a.stage=p_stage and a.status in ('completed','failed') order by a.attempt_number desc limit 1;
  return jsonb_build_object('can_start', v_final_count < 2,
    'status', case when exists(select 1 from public.reflex_attempts a where a.player_id=v_uid and a.game_id=v_game and a.stage=p_stage and a.status='completed') then 'passed'
                   when v_final_count >= 2 and v_completed_count = 0 then 'blocked'
                   else 'available' end,
    'result',case when v_result is null then null else jsonb_build_object('raw_completion_ms',v_result->'raw_completion_ms','adjusted_completion_ms',v_result->'adjusted_completion_ms','mistake_count',v_result->'mistake_count','score',v_result->'score') end,
    'recovery',(select jsonb_build_object('status',r.status,'requested_at',r.requested_at,'resolution_note',r.resolution_note)
      from public.reflex_recovery_requests r where r.player_id=v_uid and r.stage=p_stage order by r.requested_at desc limit 1));
end;
$fn$;

create or replace function public.reflex_start_stage_attempt(p_stage integer,p_start_request_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $fn$
declare
  v_uid uuid := public._reflex_require_player();
  v_game public.games%rowtype;
  v_comp public.reflex_competition%rowtype;
  v_st public.reflex_player_state%rowtype;
  v_open public.reflex_attempts%rowtype;
  v_bench public.reflex_benchmarks%rowtype;
  v_num integer;
  v_seed bytea;
  v_id uuid;
  v_payload jsonb;
begin
  if p_stage not between 2 and 6 or p_start_request_id is null then raise exception 'Invalid stage start request.'; end if;
  perform public._reflex_lock_player(v_uid);
  if exists(select 1 from public.reflex_attempts where player_id=v_uid and start_request_id=p_start_request_id) then return public.reflex_get_stage_state(p_stage); end if;
  select * into v_game from public.games where slug='reflex' for update;
  select * into v_comp from public.reflex_competition where id=1 for update;
  if v_game.status <> 'published' then raise exception 'REFLEX is not open.'; end if;
  if v_comp.benchmark_set_id is null then raise exception 'REFLEX benchmarks are not configured.'; end if;
  if (select count(*) from public.reflex_benchmarks where set_id=v_comp.benchmark_set_id)<>6 then raise exception 'All six immutable benchmarks are required.'; end if;
  insert into public.reflex_player_state(player_id,game_id) values(v_uid,v_game.id) on conflict do nothing;
  select * into v_st from public.reflex_player_state where player_id=v_uid and game_id=v_game.id for update;
  select * into v_open from public.reflex_attempts where player_id=v_uid and status='in_progress' for update;
  if found then
    if v_open.stage=p_stage then return public.reflex_get_stage_state(p_stage); end if;
    raise exception 'Another official attempt is active.';
  end if;
  select count(*) into v_num from public.reflex_attempts where player_id=v_uid and stage=p_stage and status in ('completed','failed');
  if v_num >= 2 then raise exception 'The two official attempt slots are already used.'; end if;
  v_num := v_num + 1;
  select * into v_bench from public.reflex_benchmarks where set_id=v_comp.benchmark_set_id and stage=p_stage;
  if not found then raise exception 'Stage benchmark is unavailable.'; end if;
  v_seed := gen_random_bytes(32);
  v_payload := public._reflex_stage_s26_payload(v_seed,p_stage);
  insert into public.reflex_attempts(game_id,player_id,stage,attempt_number,benchmark_set_id,gold_ms,cutoff_ms,penalty_ms,seed,seed_hash,challenge_payload,start_request_id)
  values(v_game.id,v_uid,p_stage,v_num,v_bench.set_id,v_bench.gold_ms,v_bench.cutoff_ms,v_comp.penalty_ms,v_seed,encode(digest(v_seed,'sha256'),'hex'),v_payload,p_start_request_id)
  returning id into v_id;
  perform public._reflex_audit(v_game.id,v_uid,v_id,'stage_attempt_started',jsonb_build_object('stage',p_stage,'attempt_number',v_num,'seed_hash',encode(digest(v_seed,'sha256'),'hex')));
  return public.reflex_get_stage_state(p_stage);
end;
$fn$;

commit;
