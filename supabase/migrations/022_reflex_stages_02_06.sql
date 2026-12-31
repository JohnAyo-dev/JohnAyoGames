-- Additive server engine for REFLEX stages 02-06. Migration 021 and its
-- Quick Trigger RPC path remain unchanged. No benchmark rows are inserted.
begin;

create table public.reflex_stage_runtime (
  attempt_id uuid primary key references public.reflex_attempts(id) on delete restrict,
  state jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default clock_timestamp()
);

create table public.reflex_stage_events (
  server_order bigint generated always as identity,
  attempt_id uuid not null references public.reflex_attempts(id) on delete restrict,
  event_id uuid not null,
  payload_hash text not null check (char_length(payload_hash) = 64),
  action jsonb not null,
  server_received_at timestamptz not null default clock_timestamp(),
  response jsonb,
  primary key (attempt_id, event_id),
  unique (attempt_id, server_order)
);
create index reflex_stage_events_received_idx on public.reflex_stage_events(attempt_id, server_received_at);

create or replace function public._reflex_stage_append_only()
returns trigger language plpgsql set search_path=public as $$
begin raise exception 'REFLEX stage history is append-only.'; end;
$$;
drop trigger if exists reflex_stage_events_append_only on public.reflex_stage_events;
create trigger reflex_stage_events_append_only before update or delete on public.reflex_stage_events
for each row execute function public._reflex_stage_append_only();

alter table public.reflex_stage_runtime enable row level security;
alter table public.reflex_stage_events enable row level security;
revoke all on public.reflex_stage_runtime, public.reflex_stage_events from public, anon, authenticated;
grant all on public.reflex_stage_runtime, public.reflex_stage_events to service_role;
revoke all on sequence public.reflex_stage_events_server_order_seq from public, anon, authenticated;
grant all on sequence public.reflex_stage_events_server_order_seq to service_role;

create or replace function public._reflex_stage_s26_payload(p_seed bytea, p_stage integer)
returns jsonb language plpgsql immutable security definer set search_path = public as $$
declare
  v_out jsonb := '{}'::jsonb;
  v_round integer;
  v_n integer;
  v_target text;
  v_choices jsonb;
  v_trials jsonb := '[]'::jsonb;
  v_boards jsonb := '[]'::jsonb;
  v_sequences jsonb := '[]'::jsonb;
  v_pool text[] := array['red','blue','yellow','green','orange','purple'];
  v_decoys text[] := array['●','▲','■','◆','✚','⬟','☆','✦'];
  v_symbols text[] := array['★','●','▲','■','◆','✚','⬟','☾'];
  v_four text[] := array['●','▲','■','★'];
  v_arr jsonb;
  v_idx integer;
  v_target_idx integer;
  v_size integer;
  v_len integer;
  v_count integer;
  v_lane integer;
  v_next_lane integer;
  v_safe integer;
  v_blocked integer[];
  v_row jsonb;
  v_route jsonb;
  v_course jsonb;
begin
  if p_stage = 2 then
    for v_round in 1..24 loop
      v_n := case when v_round <= 8 then 3 when v_round <= 16 then 4 else 6 end;
      v_target := v_pool[public._reflex_prng_int(p_seed, 's2:target', v_round, 0, 5) + 1];
      select coalesce(jsonb_agg(jsonb_build_object('id', c, 'colour', c, 'label', initcap(c)) order by ord), '[]'::jsonb)
        into v_choices
      from (
        select c,row_number() over(order by case when c=v_target then -1 else public._reflex_prng_int(p_seed,'s2:choice:'||v_round,array_position(v_pool,c),0,2147483647) end,array_position(v_pool,c)) ord
        from unnest(v_pool) c
      ) shuffled where ord<=v_n;
      v_out := v_out || jsonb_build_object(v_round::text, jsonb_build_object('target',v_target,'choices',v_choices,'choice_count',v_n));
    end loop;
  elsif p_stage = 3 then
    -- Exactly fifteen target and fifteen decoy trials; deterministic shuffled order.
    for v_round in 1..30 loop
      v_target_idx := public._reflex_prng_int(p_seed, 's3:order', v_round, 0, 29);
      v_out := v_out || jsonb_build_object(v_round::text, jsonb_build_object(
        'group',((v_round-1)/10)+1,
        'target', (((v_round-1)%10)<5),
        'symbol', case when ((v_round-1)%10)<5 then '★' else v_decoys[public._reflex_prng_int(p_seed,'s3:decoy',v_round,1,case when v_round<=10 then 3 when v_round<=20 then 5 else 8 end)] end,
        'stable_order', v_target_idx));
    end loop;
    -- Reorder without changing the fixed target/decoy counts.
    select jsonb_object_agg(row_number::text, item) into v_arr
    from (select item, row_number() over(order by (item->>'group')::integer,(item->>'stable_order')::integer,key::integer) row_number
          from jsonb_each(v_out) e(key,item)) ranked;
    v_out := v_arr;
  elsif p_stage = 4 then
    for v_round in 1..18 loop
      v_size := case when v_round <= 6 then 3 when v_round <= 12 then 4 else 5 end;
      v_n := v_size * v_size;
      v_target_idx := public._reflex_prng_int(p_seed, 's4:target-position', v_round, 0, v_n - 1);
      v_target := v_symbols[public._reflex_prng_int(p_seed, 's4:target-symbol', v_round, 1, 8)];
      select jsonb_agg(jsonb_build_object('id', idx, 'label', case when idx = v_target_idx then v_target else
        case when v_symbols[public._reflex_prng_int(p_seed,'s4:cell:'||v_round,idx,1,8)]=v_target then v_symbols[mod(public._reflex_prng_int(p_seed,'s4:cell:'||v_round,idx,1,8),8)+1] else v_symbols[public._reflex_prng_int(p_seed,'s4:cell:'||v_round,idx,1,8)] end end) order by idx)
        into v_choices from generate_series(0,v_n-1) idx;
      v_out := v_out || jsonb_build_object(v_round::text, jsonb_build_object('target_index',v_target_idx,'target_label',v_target,'size',v_size,'cells',v_choices));
    end loop;
  elsif p_stage = 5 then
    for v_round in 1..10 loop
      v_len := (array[3,4,4,5,5,6,6,7,7,8])[v_round];
      select jsonb_agg(v_four[public._reflex_prng_int(p_seed,'s5:sequence:'||v_round,idx,1,4)] order by idx)
        into v_arr from generate_series(1,v_len) idx;
      v_out := v_out || jsonb_build_object(v_round::text, jsonb_build_object('length',v_len,'sequence',v_arr));
    end loop;
  elsif p_stage = 6 then
    for v_round in 1..18 loop
      v_n := case when v_round <= 6 then 2 when v_round <= 12 then 3 else 4 end;
      v_out := v_out || jsonb_build_object(v_round::text, jsonb_build_object('beats',v_n));
    end loop;
  else
    raise exception 'Stage 02-06 generator received invalid stage.';
  end if;
  return v_out;
end;
$$;

create or replace function public._reflex_stage_attempt_before_insert()
returns trigger language plpgsql security definer set search_path=public as $$
begin
  if new.stage between 2 and 6 then new.challenge_payload:=public._reflex_stage_s26_payload(new.seed,new.stage); end if;
  return new;
end;
$$;
drop trigger if exists reflex_stage_attempt_before_insert on public.reflex_attempts;
create trigger reflex_stage_attempt_before_insert
before insert on public.reflex_attempts for each row execute function public._reflex_stage_attempt_before_insert();

create or replace function public._reflex_stage_attempt_after_insert()
returns trigger language plpgsql security definer set search_path=public as $$
declare v_state jsonb:='{}'::jsonb;
begin
  if new.stage between 2 and 6 then
    if new.stage=5 then v_state:=jsonb_build_object('phase','presentation','symbol_index',0,'blank',false,'symbol_issued_at',clock_timestamp(),'retry_count',0); end if;
    if new.stage=6 then v_state:=jsonb_build_object('route',0,'beat',0); end if;
    insert into public.reflex_stage_runtime(attempt_id,state) values(new.id,v_state) on conflict(attempt_id) do nothing;
  end if;
  return new;
end;
$$;
drop trigger if exists reflex_stage_attempt_after_insert on public.reflex_attempts;
create trigger reflex_stage_attempt_after_insert
after insert on public.reflex_attempts for each row execute function public._reflex_stage_attempt_after_insert();

-- Preserve the original Stage 01 state response byte-for-byte. For 02-06,
-- strip the legacy `config` field because it would expose answer keys.
create or replace function public.reflex_get_state()
returns jsonb language plpgsql stable security definer set search_path=public as $$
declare v_uid uuid:=public._reflex_require_player(); v_game uuid; v_state jsonb; v_stage integer;
begin
  select id into v_game from public.games where slug='reflex';
  if v_game is null then raise exception 'REFLEX game is not registered.'; end if;
  v_state:=public._reflex_state(v_uid,v_game,true);
  v_stage:=coalesce((v_state->'open_attempt'->>'stage')::integer,0);
  if v_stage between 2 and 6 then
    v_state:=jsonb_set(v_state,'{open_attempt}',(v_state->'open_attempt')-'config'-'events');
  end if;
  return v_state;
end;
$$;

create or replace function public._reflex_dodge_course(p_seed bytea,p_round integer,p_retry integer,p_beats integer)
returns jsonb language plpgsql immutable security definer set search_path=public as $$
declare v_lane integer; v_next integer; v_i integer; v_blocked integer[]; v_rows jsonb:='[]'::jsonb;
begin
  v_lane:=public._reflex_prng_int(p_seed,'s6:start:'||p_round||':'||p_retry,1,0,3);
  for v_i in 1..p_beats loop
    v_next:=public._reflex_prng_int(p_seed,'s6:move:'||p_round||':'||p_retry,v_i,greatest(0,v_lane-1),least(3,v_lane+1));
    select array_agg(lane) into v_blocked from (select lane from generate_series(0,3) lane where lane<>v_next
      order by public._reflex_prng_int(p_seed,'s6:blocked:'||p_round||':'||p_retry||':'||v_i,lane,0,2147483647),lane limit 2) choices;
    v_rows:=v_rows||jsonb_build_array(jsonb_build_object('blocked',to_jsonb(v_blocked),'safe_lane',v_next));
    v_lane:=v_next;
  end loop;
  return jsonb_build_object('start_lane',public._reflex_prng_int(p_seed,'s6:start:'||p_round||':'||p_retry,1,0,3),'rows',v_rows);
end;
$$;

create or replace function public._reflex_stage_public_prompt(p_attempt public.reflex_attempts, p_state jsonb)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_round integer := coalesce(p_attempt.progress_valid_taps,0) + 1;
  v_private jsonb;
  v_stage integer := p_attempt.stage;
  v_beat integer := coalesce((p_state->>'beat')::integer,0);
  v_route integer := greatest(0,coalesce((p_state->>'route')::integer,0));
  v_lane integer := coalesce((p_state->>'lane')::integer,1);
  v_seq jsonb;
  v_visible integer;
begin
  v_private := p_attempt.challenge_payload->v_round::text;
  if v_stage = 2 then
    return jsonb_build_object('round',v_round,'label','Select ' || initcap(v_private->>'target'),'choices',v_private->'choices');
  elsif v_stage = 3 then
    return jsonb_build_object('round',v_round,'group',v_private->>'group','symbol',v_private->>'symbol',
      'symbol_label',case v_private->>'symbol' when '★' then 'star' when '●' then 'circle' when '▲' then 'triangle' when '■' then 'square' when '◆' then 'diamond' when '✚' then 'plus' when '⬟' then 'hexagon' when '☆' then 'outline star' when '✦' then 'sparkle' else 'shape' end);
  elsif v_stage = 4 then
    return jsonb_build_object('round',v_round,'size',v_private->>'size','target_label',v_private->>'target_label','cells',v_private->'cells');
  elsif v_stage = 5 then
    v_seq := coalesce(p_state->'sequence',v_private->'sequence');
    if coalesce(p_state->>'phase','presentation') = 'presentation' then
      v_visible := coalesce((p_state->>'symbol_index')::integer,0);
      if (p_state->>'blank')::boolean then
        return jsonb_build_object('round',v_round,'phase','presentation','visible_symbol',null,'length',v_private->>'length',
          'remaining_ms',greatest(0,ceil(300-extract(epoch from (clock_timestamp()-coalesce((p_state->>'symbol_issued_at')::timestamptz,p_attempt.started_at)))*1000)::integer));
      end if;
      return jsonb_build_object('round',v_round,'phase','presentation','visible_symbol',v_seq->>v_visible,'length',v_private->>'length',
        'remaining_ms',greatest(0,ceil(800-extract(epoch from (clock_timestamp()-coalesce((p_state->>'symbol_issued_at')::timestamptz,p_attempt.started_at)))*1000)::integer));
    end if;
    return jsonb_build_object('round',v_round,'phase','input','length',v_private->>'length','symbols',jsonb_build_array(
      jsonb_build_object('id','●','label','circle','glyph','●'),jsonb_build_object('id','▲','label','triangle','glyph','▲'),
      jsonb_build_object('id','■','label','square','glyph','■'),jsonb_build_object('id','★','label','star','glyph','★')),
      'entered_count',coalesce((p_state->>'input_index')::integer,0),'entered',coalesce(p_state->'input','[]'::jsonb));
  elsif v_stage = 6 then
    v_private := p_attempt.challenge_payload->v_round::text;
    v_seq := coalesce(p_state->'course',public._reflex_dodge_course(p_attempt.seed,v_round,v_route,(v_private->>'beats')::integer));
    return jsonb_build_object('round',v_round,'beats',v_private->>'beats',
      'rows',coalesce((select jsonb_agg(jsonb_build_object('blocked',r->'blocked') order by ord) from jsonb_array_elements(v_seq->'rows') with ordinality x(r,ord)),'[]'::jsonb),
      'beat',v_beat,'current_lane',case when p_state ? 'lane' then v_lane else coalesce((v_seq->>'start_lane')::integer,1) end);
  end if;
  return null;
end;
$$;

create or replace function public.reflex_get_stage_state(p_stage integer)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := public._reflex_require_player();
  v_game uuid;
  v_st public.reflex_player_state%rowtype;
  v_attempt public.reflex_attempts%rowtype;
  v_runtime jsonb;
  v_result jsonb;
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
  select to_jsonb(a) into v_result from public.reflex_attempts a where a.player_id=v_uid and a.game_id=v_game and a.stage=p_stage and a.status in ('completed','failed') order by a.attempt_number desc limit 1;
  return jsonb_build_object('can_start', coalesce(v_st.current_stage,1)=p_stage and v_st.status='in_progress'
      and (select count(*) from public.reflex_attempts a where a.player_id=v_uid and a.game_id=v_game and a.stage=p_stage and a.status in ('completed','failed')) < 2,
    'status',case when coalesce(v_st.current_stage,1)>p_stage then 'passed' when v_st.current_stage=p_stage then 'available' else 'locked' end,
    'result',case when v_result is null then null else jsonb_build_object('raw_completion_ms',v_result->'raw_completion_ms','adjusted_completion_ms',v_result->'adjusted_completion_ms','mistake_count',v_result->'mistake_count','score',v_result->'score') end,
    'recovery',(select jsonb_build_object('status',r.status,'requested_at',r.requested_at,'resolution_note',r.resolution_note)
      from public.reflex_recovery_requests r where r.player_id=v_uid and r.stage=p_stage order by r.requested_at desc limit 1));
end;
$$;

create or replace function public.reflex_start_stage_attempt(p_stage integer,p_start_request_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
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
  if v_game.status <> 'published' or v_comp.launched_at is null or v_comp.benchmark_set_id is null then raise exception 'REFLEX is not open.'; end if;
  if (select count(*) from public.reflex_benchmarks where set_id=v_comp.benchmark_set_id)<>6 then raise exception 'All six immutable benchmarks are required.'; end if;
  insert into public.reflex_player_state(player_id,game_id) values(v_uid,v_game.id) on conflict do nothing;
  select * into v_st from public.reflex_player_state where player_id=v_uid and game_id=v_game.id for update;
  if v_st.status <> 'in_progress' or v_st.current_stage <> p_stage then raise exception 'Stage progression does not permit this attempt.'; end if;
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
$$;

create or replace function public.reflex_stage_action(p_attempt_id uuid,p_event_id uuid,p_action jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := public._reflex_require_player();
  v_a public.reflex_attempts%rowtype;
  v_runtime public.reflex_stage_runtime%rowtype;
  v_game uuid;
  v_now timestamptz := clock_timestamp();
  v_hash text;
  v_old public.reflex_stage_events%rowtype;
  v_round integer;
  v_private jsonb;
  v_ok boolean := false;
  v_advance boolean := false;
  v_state jsonb;
  v_answer text;
  v_idx integer;
  v_lane integer;
  v_route integer;
  v_beat integer;
  v_seq jsonb;
  v_input jsonb;
  v_blocked integer[];
  v_mistakes integer;
  v_complete boolean := false;
  v_elapsed bigint;
  v_score numeric(5,2);
  v_response jsonb;
begin
  if p_attempt_id is null or p_event_id is null or jsonb_typeof(p_action) <> 'object' then
    raise exception 'Malformed stage action.';
  end if;
  if (select count(*) from jsonb_object_keys(p_action))<>2 or not (p_action ?& array['round','answer']) or pg_column_size(p_action)>512 then
    raise exception 'Malformed stage action.';
  end if;
  perform public._reflex_lock_player(v_uid);
  select * into v_a from public.reflex_attempts where id=p_attempt_id for update;
  if not found or v_a.player_id<>v_uid or v_a.stage not between 2 and 6 then raise exception 'Attempt not found.'; end if;
  v_now := clock_timestamp();
  v_hash := encode(digest(convert_to(p_action::text,'UTF8'),'sha256'),'hex');
  select * into v_old from public.reflex_stage_events where attempt_id=v_a.id and event_id=p_event_id;
  if found then
    if v_old.payload_hash<>v_hash then raise exception 'Event id reused with altered payload.'; end if;
    return coalesce(v_old.response,jsonb_build_object('ok',true,'duplicate',true));
  end if;
  if v_a.status <> 'in_progress' then raise exception 'Attempt is finalized.'; end if;
  if exists(select 1 from public.reflex_recovery_requests where attempt_id=v_a.id and status='pending') then
    raise exception 'A technical recovery request is pending organiser review.';
  end if;
  select * into v_runtime from public.reflex_stage_runtime where attempt_id=v_a.id for update;
  if not found then raise exception 'Stage runtime state is unavailable.'; end if;
  if v_now < coalesce(v_a.last_event_server_at,v_a.started_at) then
    update public.reflex_attempts set flagged=true,flag_reasons=public._reflex_merge_flags(flag_reasons,'["server_clock_discontinuity"]'::jsonb) where id=v_a.id;
    v_response:=jsonb_build_object('ok',false,'code','SERVER_CLOCK_DISCONTINUITY','recovery_required',true);
    insert into public.reflex_stage_events(attempt_id,event_id,payload_hash,action,server_received_at,response) values(v_a.id,p_event_id,v_hash,p_action,v_now,v_response);
    perform public._reflex_audit(v_a.game_id,v_uid,v_a.id,'server_clock_discontinuity',jsonb_build_object('event_id',p_event_id));
    return v_response;
  end if;
  v_state := v_runtime.state;
  v_round := v_a.progress_valid_taps + 1;
  if coalesce((p_action->>'round')::integer,0)<>v_round then raise exception 'Action is out of challenge order.'; end if;
  v_private := v_a.challenge_payload->v_round::text;
  v_answer := coalesce(p_action->>'answer','');
  if v_a.stage=2 then
    v_ok := v_answer = v_private->>'target';
    v_advance := v_ok;
  elsif v_a.stage=3 then
    v_ok := (v_answer='hit' and (v_private->>'target')::boolean) or (v_answer='pass' and not (v_private->>'target')::boolean);
    v_advance := true;
  elsif v_a.stage=4 then
    v_ok := v_answer = v_private->>'target_index';
    v_advance := v_ok;
  elsif v_a.stage=5 then
    v_seq := coalesce(v_state->'sequence',v_private->'sequence');
    if v_answer='memory_next' then
      if coalesce(v_state->>'phase','presentation')<>'presentation' then raise exception 'No additional memory preview is authorised.'; end if;
      if v_now < coalesce((v_state->>'symbol_issued_at')::timestamptz,v_a.started_at) + case when coalesce((v_state->>'blank')::boolean,false) then interval '300 milliseconds' else interval '800 milliseconds' end then
        raise exception 'Memory presentation interval has not elapsed.';
      end if;
      if coalesce((v_state->>'blank')::boolean,false) then
        v_idx:=coalesce((v_state->>'symbol_index')::integer,0)+1;
        if v_idx>=jsonb_array_length(v_seq) then v_state:=jsonb_build_object('phase','input','sequence',v_seq,'input','[]'::jsonb,'input_index',0,'retry_count',coalesce((v_state->>'retry_count')::integer,0));
        else v_state:=v_state||jsonb_build_object('symbol_index',v_idx,'blank',false,'symbol_issued_at',v_now); end if;
      else v_state:=v_state||jsonb_build_object('blank',true,'symbol_issued_at',v_now); end if;
      v_ok:=true;
    elsif v_answer in ('●','▲','■','★') then
      if v_state->>'phase'<>'input' then raise exception 'Sequence input is not open.'; end if;
      v_idx := coalesce((v_state->>'input_index')::integer,0);
      v_input := coalesce(v_state->'input','[]'::jsonb) || jsonb_build_array(v_answer);
      v_state := v_state || jsonb_build_object('input',v_input,'input_index',v_idx+1);
      if v_idx+1 >= jsonb_array_length(v_seq) then
        v_ok := v_input = v_seq;
        if v_ok then v_advance:=true; v_state := '{}'::jsonb;
        else
          update public.reflex_attempts set progress_mistakes=progress_mistakes+1 where id=v_a.id;
          v_idx:=coalesce((v_state->>'retry_count')::integer,0)+1;
          select jsonb_agg((array['●','▲','■','★'])[public._reflex_prng_int(v_a.seed,'s5:retry:'||v_round||':'||v_idx,seq_idx,1,4)] order by seq_idx)
            into v_input from generate_series(1,(v_private->>'length')::integer) seq_idx;
          if v_input=v_seq then
            v_input:=jsonb_set(v_input,'{0}',to_jsonb(case v_seq->>0 when '●' then '▲' when '▲' then '■' when '■' then '★' else '●' end));
          end if;
          v_state:=jsonb_build_object('phase','presentation','symbol_index',0,'blank',false,'symbol_issued_at',v_now,'sequence',v_input,'input','[]'::jsonb,'input_index',0,'retry_count',v_idx);
        end if;
      end if;
    else raise exception 'Invalid memory symbol.';
    end if;
  elsif v_a.stage=6 then
    if v_answer ~ '^[0-3]$' then v_lane:=v_answer::integer; else v_lane:=-1; end if;
    v_route := greatest(0,coalesce((v_state->>'route')::integer,0));
    v_beat := coalesce((v_state->>'beat')::integer,0);
    v_seq := coalesce(v_state->'course',public._reflex_dodge_course(v_a.seed,v_round,v_route,(v_private->>'beats')::integer));
    v_ok := abs(v_lane-coalesce((v_state->>'lane')::integer,(v_seq->>'start_lane')::integer,1)) <= 1 and not ((v_seq->'rows'->v_beat->'blocked') @> jsonb_build_array(v_lane));
    if v_ok then
      v_beat := v_beat+1;
      if v_beat >= (v_private->>'beats')::integer then v_advance:=true; v_state:='{}'::jsonb;
      else v_state := jsonb_build_object('route',v_route,'beat',v_beat,'lane',v_lane,'course',v_seq); end if;
    else
      update public.reflex_attempts set progress_mistakes=progress_mistakes+1 where id=v_a.id;
      -- Retry is derived from server state and seed, so every rejected course
      -- receives a fresh reproducible server challenge at the same tier.
      v_input:=v_seq;
      v_route:=v_route+1;
      v_seq:=public._reflex_dodge_course(v_a.seed,v_round,v_route,(v_private->>'beats')::integer);
      if v_seq=v_input then
        select array[a.lane,b.lane] into v_blocked
        from generate_series(0,3) a(lane) cross join generate_series(0,3) b(lane)
        where a.lane<b.lane and a.lane<>(v_seq->'rows'->0->>'safe_lane')::integer and b.lane<>(v_seq->'rows'->0->>'safe_lane')::integer
          and to_jsonb(array[a.lane,b.lane]) is distinct from (v_seq->'rows'->0->'blocked')
        order by a.lane,b.lane limit 1;
        v_seq:=jsonb_set(v_seq,'{rows,0,blocked}',to_jsonb(v_blocked));
      end if;
      v_state := jsonb_build_object('route',v_route,'beat',0,'lane',(v_seq->>'start_lane')::integer,'course',v_seq);
    end if;
  end if;
  if v_a.stage in (2,3,4) and not v_ok then
    update public.reflex_attempts set progress_mistakes=progress_mistakes+1 where id=v_a.id;
  end if;
  if v_advance then
    update public.reflex_attempts set progress_valid_taps=progress_valid_taps+1 where id=v_a.id;
  end if;
  update public.reflex_attempts set last_event_server_at=v_now where id=v_a.id;
  select * into v_a from public.reflex_attempts where id=v_a.id;
  if v_a.progress_valid_taps >= case v_a.stage when 2 then 24 when 3 then 30 when 4 then 18 when 5 then 10 when 6 then 18 end then
    v_complete := true;
    v_elapsed := floor(extract(epoch from (v_now-v_a.started_at))*1000)::bigint;
    v_mistakes := v_a.progress_mistakes;
    v_score := public.reflex_score_for_time(v_elapsed + 2000*v_mistakes,v_a.gold_ms,v_a.cutoff_ms);
    update public.reflex_attempts set status='completed',raw_completion_ms=v_elapsed,mistake_count=v_mistakes,score=v_score,finished_at=v_now,completed_at=v_now,submit_idempotency_key=p_event_id where id=v_a.id;
    perform public._reflex_advance_progress(v_a.game_id,v_a.player_id);
  else
    update public.reflex_stage_runtime set state=v_state,updated_at=v_now where attempt_id=v_a.id;
  end if;
  select * into v_a from public.reflex_attempts where id=v_a.id;
  v_response := jsonb_build_object('ok',true,'attempt',public._reflex_attempt_public(v_a),'progress',v_a.progress_valid_taps,'mistakes',v_a.progress_mistakes,
    'prompt',case when v_a.status='in_progress' then public._reflex_stage_public_prompt(v_a,v_state) else null end,
    'result',case when v_a.status='completed' then jsonb_build_object('raw_completion_ms',v_a.raw_completion_ms,'mistake_count',v_a.mistake_count,'adjusted_completion_ms',v_a.adjusted_completion_ms,'score',v_a.score) else null end);
  insert into public.reflex_stage_events(attempt_id,event_id,payload_hash,action,server_received_at,response) values(v_a.id,p_event_id,v_hash,p_action,v_now,v_response);
  perform public._reflex_audit(v_a.game_id,v_a.player_id,v_a.id,'stage_event_accepted',jsonb_build_object('stage',v_a.stage,'event_id',p_event_id,'progress',v_a.progress_valid_taps,'mistakes',v_a.progress_mistakes));
  return v_response;
end;
$$;

create or replace function public.reflex_admin_get_stage_audit(p_attempt_id uuid)
returns jsonb language plpgsql security definer set search_path=public as $$
declare v_uid uuid:=public._reflex_require_admin(); v_a public.reflex_attempts%rowtype; v_events jsonb;
begin
  select * into v_a from public.reflex_attempts where id=p_attempt_id and stage between 2 and 6;
  if not found then raise exception 'Stage attempt not found.'; end if;
  select coalesce(jsonb_agg(jsonb_build_object('event_id',e.event_id,'payload_hash',e.payload_hash,'action',e.action,
    'server_order',e.server_order,'server_received_at',e.server_received_at,'response',e.response) order by e.server_order),'[]'::jsonb)
    into v_events from public.reflex_stage_events e where e.attempt_id=v_a.id;
  return jsonb_build_object('attempt',public._reflex_attempt_public(v_a),'seed',encode(v_a.seed,'hex'),
    'challenge_payload',v_a.challenge_payload,'events',v_events,'requested_by',v_uid);
end;
$$;

-- Keep REFLEX exact score in a decimal ledger. The legacy integer score row
-- remains a compatibility projection for existing integer-only consumers.
create table public.reflex_final_scores (
  player_id uuid primary key references public.profiles(id) on delete restrict,
  game_id uuid not null references public.games(id) on delete restrict,
  total_score numeric(6,2) not null check(total_score between 0 and 600),
  normalized_score numeric(12,8) not null check(normalized_score between 0 and 100),
  combined_adjusted_ms bigint not null,
  total_mistakes integer not null,
  stage06_score numeric(5,2) not null,
  stage_scores jsonb not null,
  created_at timestamptz not null default clock_timestamp()
);
drop trigger if exists reflex_final_scores_append_only on public.reflex_final_scores;
create trigger reflex_final_scores_append_only before update or delete on public.reflex_final_scores
for each row execute function public._reflex_stage_append_only();
alter table public.reflex_final_scores enable row level security;
revoke all on public.reflex_final_scores from public,anon,authenticated;
grant all on public.reflex_final_scores to service_role;

create or replace function public._reflex_write_final_score(p_game_id uuid,p_player_id uuid)
returns void language plpgsql security definer set search_path=public as $$
declare v_total numeric(6,2); v_count integer; v_stages jsonb; v_combined bigint; v_mistakes integer; v_s6 numeric(5,2); v_legacy integer;
  v_prev integer; v_had_score boolean; v_changed integer;
begin
  select count(*),round(sum(score),2),sum(adjusted_completion_ms)::bigint,sum(mistake_count)::integer,max(score) filter(where stage=6),jsonb_agg(score order by stage)
  into v_count,v_total,v_combined,v_mistakes,v_s6,v_stages from public._reflex_selected_best(p_player_id,p_game_id);
  if v_count<>6 then raise exception 'All six stage results are required.'; end if;
  insert into public.reflex_final_scores(player_id,game_id,total_score,normalized_score,combined_adjusted_ms,total_mistakes,stage06_score,stage_scores)
  values(p_player_id,p_game_id,v_total,round(v_total/6,8),v_combined,v_mistakes,v_s6,v_stages)
  on conflict(player_id) do nothing;
  if exists(select 1 from public.reflex_final_scores where player_id=p_player_id and
       (game_id<>p_game_id or total_score<>v_total or normalized_score<>round(v_total/6,8) or combined_adjusted_ms<>v_combined
        or total_mistakes<>v_mistakes or stage06_score<>v_s6 or stage_scores<>v_stages)) then
    raise exception 'An immutable REFLEX final score already exists with different source results.';
  end if;
  v_legacy := round(v_total/6)::integer;
  insert into public.submissions(game_id,player_id,payload,status,submitted_at)
  values(p_game_id,p_player_id,jsonb_build_object('source','reflex_auto','total_score',v_total,'jags_score',round(v_total/6,8),
    'season_points',v_legacy,'max_total_score',600,'stage_scores',v_stages),'verified',clock_timestamp())
  on conflict(game_id,player_id) do update set payload=excluded.payload,status='verified',submitted_at=excluded.submitted_at
    where public.submissions.payload->>'source'='reflex_auto' or public.submissions.status in ('submitted','under_review');
  select points into v_prev from public.scores where game_id=p_game_id and player_id=p_player_id for update;
  v_had_score:=found;
  insert into public.scores(game_id,player_id,points,verified_at,notes) values(p_game_id,p_player_id,v_legacy,now(),'Automatic scoring - REFLEX (legacy integer projection)')
  on conflict(game_id,player_id) do update set points=excluded.points,verified_at=excluded.verified_at,notes=excluded.notes
  where public.scores.notes like 'Automatic scoring - REFLEX%';
  get diagnostics v_changed=row_count;
  if v_changed=1 and (not v_had_score or v_prev is distinct from v_legacy) then
    insert into public.score_audit_logs(player_id,game_id,previous_points,new_points,changed_by,reason)
    values(p_player_id,p_game_id,v_prev,v_legacy,auth.uid(),'Automatic REFLEX score write (total '||v_total||'/600)');
  end if;
end;
$$;

create or replace view public.leaderboard_precise as
with total as (
  select p.id,p.username,p.display_name,p.avatar_path,
    coalesce(sum(s.points) filter(where s.game_id<>coalesce(rf.game_id,(select id from public.games where slug='reflex'))),0)::numeric + coalesce(max(rf.normalized_score),0) as points,
    count(distinct s.game_id) filter(where s.game_id<>coalesce(rf.game_id,(select id from public.games where slug='reflex'))) + count(distinct rf.player_id) as games_scored,
    count(*) filter(where s.placement=1 and s.game_id<>coalesce(rf.game_id,(select id from public.games where slug='reflex'))) as first_place_finishes
  from public.profiles p
  left join public.scores s on s.player_id=p.id
  left join public.reflex_final_scores rf on rf.player_id=p.id
  where p.role='player' and p.status='active'
  group by p.id,p.username,p.display_name,p.avatar_path
)
select username,display_name,avatar_path,points::numeric(14,8) as total_points,games_scored::integer,first_place_finishes::integer,
  rank() over(order by points desc)::integer as rank
from total;
revoke all on public.leaderboard_precise from public;
grant select on public.leaderboard_precise to anon,authenticated;

create or replace view public.reflex_leaderboard_precise as
select b.username,b.status,b.rank,b.total_score,
  coalesce(f.normalized_score,b.jags_score::numeric(12,8)) as jags_score,
  b.combined_adjusted_ms,b.total_mistakes,b.stage06_score,b.stages_completed,b.stage_scores,b.points_so_far,b.board_section
from public.reflex_leaderboard b
left join public.profiles p on p.username=b.username
left join public.reflex_final_scores f on f.player_id=p.id;
revoke all on public.reflex_leaderboard_precise from public;
grant select on public.reflex_leaderboard_precise to anon,authenticated;

revoke all on function public._reflex_stage_s26_payload(bytea,integer),public._reflex_stage_public_prompt(public.reflex_attempts,jsonb),
  public._reflex_dodge_course(bytea,integer,integer,integer),public._reflex_stage_attempt_before_insert(),
  public._reflex_stage_attempt_after_insert(),public._reflex_stage_append_only(),public._reflex_write_final_score(uuid,uuid) from public,anon,authenticated;
revoke all on function public.reflex_get_state() from public,anon;
grant execute on function public.reflex_get_state() to authenticated;
grant execute on function public.reflex_get_stage_state(integer),public.reflex_start_stage_attempt(integer,uuid),public.reflex_stage_action(uuid,uuid,jsonb) to authenticated;
grant execute on function public.reflex_admin_get_stage_audit(uuid) to authenticated;
revoke all on function public.reflex_get_stage_state(integer),public.reflex_start_stage_attempt(integer,uuid),public.reflex_stage_action(uuid,uuid,jsonb) from public,anon;
revoke all on function public.reflex_admin_get_stage_audit(uuid) from public,anon;
commit;
