-- Game 03 admin operations: stage settings, individual extensions, monitoring, and audited raw-score overrides.
create table if not exists public.game03_settings (
  game_id uuid primary key references public.games(id) on delete cascade,
  drawing_seconds jsonb not null default '{"easy":180,"medium":240,"hard":300}'::jsonb,
  guess_seconds integer not null default 90 check (guess_seconds between 15 and 600),
  drawing_open boolean not null default true,
  guessing_open boolean not null default true,
  drawing_start_deadline timestamptz,
  guessing_start_deadline timestamptz,
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles(id)
);
insert into public.game03_settings(game_id)
select id from public.games where slug='draw-and-guess'
on conflict(game_id) do nothing;

alter table public.draw_sessions add column if not exists extension_seconds integer not null default 0 check (extension_seconds between 0 and 3600);
alter table public.draw_guess_assignments add column if not exists extension_seconds integer not null default 0 check (extension_seconds between 0 and 3600);
alter table public.draw_guess_assignments add column if not exists created_at timestamptz not null default now();

create table if not exists public.game03_score_overrides (
  id uuid primary key default gen_random_uuid(),
  game_id uuid not null references public.games(id) on delete cascade,
  player_id uuid not null references public.profiles(id) on delete cascade,
  raw_delta integer not null check (raw_delta between -10000 and 10000 and raw_delta<>0),
  reason text not null check (char_length(btrim(reason)) between 3 and 500),
  changed_by uuid not null references public.profiles(id),
  created_at timestamptz not null default now()
);
create index if not exists game03_score_overrides_player_idx on public.game03_score_overrides(game_id,player_id);
alter table public.game03_settings enable row level security;
alter table public.game03_score_overrides enable row level security;
revoke all on public.game03_settings,public.game03_score_overrides from public,anon,authenticated;

create or replace function public._draw_seconds(p_config jsonb,p_difficulty text)
returns integer language sql stable security definer set search_path=public as $$
  select coalesce((select (s.drawing_seconds->>p_difficulty)::integer from public.game03_settings s join public.games g on g.id=s.game_id where g.slug='draw-and-guess'),((p_config->'drawing_seconds')->>p_difficulty)::integer)
$$;

create or replace function public.game03_admin_set_settings(
  p_easy_seconds integer,p_medium_seconds integer,p_hard_seconds integer,p_guess_seconds integer,
  p_drawing_open boolean,p_guessing_open boolean,p_drawing_start_deadline timestamptz,p_guessing_start_deadline timestamptz
) returns jsonb language plpgsql security definer set search_path=public as $$
declare v_game public.games; v_row public.game03_settings;
begin
  if not public.current_user_is_admin() then raise exception 'administrator_required'; end if;
  if p_easy_seconds is null or p_medium_seconds is null or p_hard_seconds is null or p_guess_seconds is null or p_easy_seconds not between 30 and 600 or p_medium_seconds not between 30 and 600 or p_hard_seconds not between 30 and 900 or p_guess_seconds not between 15 and 600 then raise exception 'timer_out_of_range'; end if;
  select * into v_game from public.games where slug='draw-and-guess';
  if not found then raise exception 'game_not_configured'; end if;
  insert into public.game03_settings(game_id,drawing_seconds,guess_seconds,drawing_open,guessing_open,drawing_start_deadline,guessing_start_deadline,updated_at,updated_by)
  values(v_game.id,jsonb_build_object('easy',p_easy_seconds,'medium',p_medium_seconds,'hard',p_hard_seconds),p_guess_seconds,p_drawing_open,p_guessing_open,p_drawing_start_deadline,p_guessing_start_deadline,now(),auth.uid())
  on conflict(game_id) do update set drawing_seconds=excluded.drawing_seconds,guess_seconds=excluded.guess_seconds,drawing_open=excluded.drawing_open,guessing_open=excluded.guessing_open,drawing_start_deadline=excluded.drawing_start_deadline,guessing_start_deadline=excluded.guessing_start_deadline,updated_at=now(),updated_by=auth.uid()
  returning * into v_row;
  return to_jsonb(v_row);
end $$;

-- Separate audit table keeps time-extension history without misrepresenting it as a score change.
create table if not exists public.game03_admin_audit (
 id uuid primary key default gen_random_uuid(), game_id uuid not null references public.games(id) on delete cascade,
 player_id uuid references public.profiles(id) on delete set null, action text not null, details jsonb not null default '{}'::jsonb,
 reason text not null, changed_by uuid not null references public.profiles(id), created_at timestamptz not null default now()
);
alter table public.game03_admin_audit enable row level security;
revoke all on public.game03_admin_audit from public,anon,authenticated;

create or replace function public.game03_admin_extend(p_player uuid,p_difficulty text,p_stage text,p_seconds integer,p_reason text)
returns jsonb language plpgsql security definer set search_path=public as $$
declare v_game public.games; v_count integer;
begin
  if not public.current_user_is_admin() then raise exception 'administrator_required'; end if;
  if p_stage not in ('drawing','guessing') or (p_stage='drawing' and p_difficulty not in ('easy','medium','hard')) then raise exception 'bad_extension_target'; end if;
  if p_seconds is null or p_seconds not between 1 and 3600 or char_length(btrim(coalesce(p_reason,''))) not between 3 and 500 then raise exception 'bad_extension'; end if;
  select * into v_game from public.games where slug='draw-and-guess';
  if p_stage='drawing' then
    update public.draw_sessions set extension_seconds=extension_seconds+p_seconds,deadline_at=case when deadline_at is null then null else deadline_at+make_interval(secs=>p_seconds) end
     where game_id=v_game.id and player_id=p_player and difficulty=p_difficulty and status<>'submitted';
  else
    update public.draw_guess_assignments set extension_seconds=extension_seconds+p_seconds,deadline_at=case when deadline_at is null then null else deadline_at+make_interval(secs=>p_seconds) end
     where game_id=v_game.id and guesser_id=p_player and submitted_at is null;
  end if;
  get diagnostics v_count=row_count;
  if v_count=0 then raise exception 'no_open_challenge_to_extend'; end if;
  insert into public.game03_admin_audit(game_id,player_id,action,details,reason,changed_by)
  values(v_game.id,p_player,'deadline_extension',jsonb_build_object('stage',p_stage,'difficulty',p_difficulty,'seconds',p_seconds,'challenges',v_count),btrim(p_reason),auth.uid());
  return jsonb_build_object('extended',v_count,'seconds',p_seconds);
end $$;

create or replace function public.game03_admin_override_raw(p_player uuid,p_raw_delta integer,p_reason text)
returns jsonb language plpgsql security definer set search_path=public as $$
declare v_game public.games;
begin
  if not public.current_user_is_admin() then raise exception 'administrator_required'; end if;
  if p_raw_delta is null or p_raw_delta not between -10000 and 10000 or p_raw_delta=0 or char_length(btrim(coalesce(p_reason,''))) not between 3 and 500 then raise exception 'bad_score_override'; end if;
  select * into v_game from public.games where slug='draw-and-guess';
  insert into public.game03_score_overrides(game_id,player_id,raw_delta,reason,changed_by) values(v_game.id,p_player,p_raw_delta,btrim(p_reason),auth.uid());
  insert into public.game03_admin_audit(game_id,player_id,action,details,reason,changed_by) values(v_game.id,p_player,'raw_score_override',jsonb_build_object('raw_delta',p_raw_delta),btrim(p_reason),auth.uid());
  return jsonb_build_object('raw_delta',p_raw_delta);
end $$;

create or replace function public.game03_admin_monitor()
returns jsonb language plpgsql security definer set search_path=public as $$
declare v_game public.games; v_settings public.game03_settings;
begin
  if not public.current_user_is_admin() then raise exception 'administrator_required'; end if;
  select * into v_game from public.games where slug='draw-and-guess';
  select * into v_settings from public.game03_settings where game_id=v_game.id;
  return jsonb_build_object(
    'settings',to_jsonb(v_settings),'game_status',v_game.status,
    'players',coalesce((select jsonb_agg(jsonb_build_object('player_id',p.id,'player_code',p.player_id,'username',p.username,'drawings_submitted',d.n,'all_drawn',d.n=3,'assignments',a.total,'guesses_done',a.done,'raw_score',sc.raw_score) order by p.username)
      from public.profiles p left join lateral(select count(*) n from public.draw_sessions s where s.game_id=v_game.id and s.player_id=p.id and s.status='submitted') d on true
      left join lateral(select count(*) total,count(*) filter(where x.submitted_at is not null) done from public.draw_guess_assignments x where x.game_id=v_game.id and x.guesser_id=p.id) a on true
      left join lateral(select coalesce((select sum(points) from public.draw_score_events where player_id=p.id and session_id in(select id from public.draw_sessions where game_id=v_game.id)),0)+coalesce((select sum(points) from public.draw_guess_score_events where game_id=v_game.id and player_id=p.id),0)+coalesce((select sum(raw_delta) from public.game03_score_overrides where game_id=v_game.id and player_id=p.id),0) raw_score) sc on true
      where p.role='player'),'[]'::jsonb),
    'drawings',coalesce((select jsonb_agg(jsonb_build_object('player_id',s.player_id,'difficulty',s.difficulty,'status',s.status,'timed_out',s.timed_out,'submitted_at',s.submitted_at,'answer',p.prompt,'strokes',(select jsonb_agg(b.strokes order by b.seq) from public.draw_stroke_batches b where b.session_id=s.id)) order by p.prompt) from public.draw_sessions s join public.draw_prompts p on p.id=s.prompt_id where s.game_id=v_game.id),'[]'::jsonb),
    'assignments',coalesce((select jsonb_agg(jsonb_build_object('id',a.id,'guesser_id',a.guesser_id,'artist_id',s.player_id,'difficulty',s.difficulty,'started_at',a.started_at,'deadline_at',a.deadline_at,'submitted_at',a.submitted_at,'correct',a.correct,'hint_used',a.hint_used,'guess_text',a.guess_text,'answer',p.prompt,'strokes',(select jsonb_agg(b.strokes order by b.seq) from public.draw_stroke_batches b where b.session_id=s.id)) order by a.created_at)
      from public.draw_guess_assignments a join public.draw_sessions s on s.id=a.drawing_id join public.draw_prompts p on p.id=s.prompt_id where a.game_id=v_game.id),'[]'::jsonb),
    'audit',coalesce((select jsonb_agg(to_jsonb(x) order by created_at desc) from public.game03_admin_audit x where x.game_id=v_game.id),'[]'::jsonb));
end $$;

-- Keep the established drawing RPCs authoritative while adding stage controls and per-player extension seconds.
create or replace function public.draw_save_snapshot(p_difficulty text,p_strokes jsonb)
returns jsonb language plpgsql security definer set search_path=public as $$
declare v_uid uuid:=public._draw_require_player(); v_game public.games; v_settings public.game03_settings; v_now timestamptz:=public._draw_now(); v_s public.draw_sessions;
begin
  if p_difficulty not in ('easy','medium','hard') then raise exception 'bad_difficulty'; end if;
  if jsonb_typeof(p_strokes)<>'array' or jsonb_array_length(p_strokes)>500 or octet_length(p_strokes::text)>262144 then raise exception 'bad_strokes'; end if;
  select * into v_game from public.games where slug='draw-and-guess' and status='published'; if not found then raise exception 'game_not_open'; end if;
  select * into v_settings from public.game03_settings where game_id=v_game.id;
  perform public._draw_expire(v_game,v_uid,v_now);
  select * into v_s from public.draw_sessions where game_id=v_game.id and player_id=v_uid and difficulty=p_difficulty for update;
  if not found then raise exception 'no_such_drawing'; end if;
  if v_s.status='submitted' then return jsonb_build_object('accepted',false,'reason','drawing_closed'); end if;
  if not coalesce(v_settings.drawing_open,true) then raise exception 'drawing_stage_closed'; end if;
  if v_s.first_stroke_at is null and v_settings.drawing_start_deadline is not null and v_now>v_settings.drawing_start_deadline then raise exception 'drawing_stage_closed'; end if;
  if v_s.first_stroke_at is null and jsonb_array_length(p_strokes)>0 then
    update public.draw_sessions set first_stroke_at=v_now,deadline_at=v_now+make_interval(secs=>public._draw_seconds(v_game.config,p_difficulty)+extension_seconds),status='drawing' where id=v_s.id returning * into v_s;
  end if;
  if v_s.first_stroke_at is not null and v_now>v_s.deadline_at then return jsonb_build_object('accepted',false,'reason','drawing_closed'); end if;
  delete from public.draw_stroke_batches where session_id=v_s.id;
  if jsonb_array_length(p_strokes)>0 then insert into public.draw_stroke_batches(session_id,seq,strokes,received_at) values(v_s.id,0,p_strokes,v_now); end if;
  return jsonb_build_object('accepted',true,'deadline_at',v_s.deadline_at,'server_now',v_now);
end $$;

create or replace function public.game03_start_guess(p_assignment uuid)
returns jsonb language plpgsql security definer set search_path=public as $$
declare v_uid uuid:=public._draw_require_player(); v_now timestamptz:=public._draw_now(); v_a public.draw_guess_assignments; v_game public.games; v_cfg public.game03_settings;
begin
  select * into v_game from public.games where slug='draw-and-guess' and status='published'; if not found then raise exception 'game_not_open'; end if;
  select * into v_cfg from public.game03_settings where game_id=v_game.id;
  select * into v_a from public.draw_guess_assignments where id=p_assignment and game_id=v_game.id and guesser_id=v_uid for update;
  if not found then raise exception 'assignment_not_found'; end if;
  if v_a.submitted_at is not null then raise exception 'guess_closed'; end if;
  if v_a.started_at is null and (not coalesce(v_cfg.guessing_open,true) or (v_cfg.guessing_start_deadline is not null and v_now>v_cfg.guessing_start_deadline)) then raise exception 'guessing_stage_closed'; end if;
  if v_a.started_at is null then update public.draw_guess_assignments set started_at=v_now,deadline_at=v_now+make_interval(secs=>coalesce(v_cfg.guess_seconds,90)+extension_seconds) where id=v_a.id returning * into v_a; end if;
  if v_now>v_a.deadline_at then update public.draw_guess_assignments set submitted_at=deadline_at,guess_text='',correct=false where id=v_a.id; end if;
  return jsonb_build_object('started_at',v_a.started_at,'deadline_at',v_a.deadline_at,'server_now',v_now);
end $$;

create or replace function public.game03_get_state()
returns jsonb language plpgsql security definer set search_path=public as $$
declare v_uid uuid:=public._draw_require_player(); v_game public.games; v_draw jsonb; v_pool integer; v_assigned integer; v_score integer; v_cfg public.game03_settings;
begin
  select * into v_game from public.games where slug='draw-and-guess' and status='published'; if not found then raise exception 'game_not_open'; end if;
  perform pg_advisory_xact_lock(hashtext(v_uid::text));
  select * into v_cfg from public.game03_settings where game_id=v_game.id;
  v_draw:=public.draw_get_state();
  update public.draw_guess_assignments set submitted_at=deadline_at,guess_text='',correct=false where game_id=v_game.id and guesser_id=v_uid and submitted_at is null and deadline_at is not null and public._draw_now()>deadline_at;
  select count(*) into v_pool from(select player_id from public.draw_sessions where game_id=v_game.id and status='submitted' group by player_id having count(*)=3) p;
  if coalesce(jsonb_array_length(v_draw->'drawings'),0)=3 and v_pool>=7 and coalesce(v_cfg.guessing_open,true) and (v_cfg.guessing_start_deadline is null or public._draw_now()<=v_cfg.guessing_start_deadline)
     and not exists(select 1 from public.draw_guess_assignments where game_id=v_game.id and guesser_id=v_uid) then
    with artists as(select player_id from public.draw_sessions where game_id=v_game.id and status='submitted' and player_id<>v_uid group by player_id having count(*)=3 order by random() limit 6), selected as(select s.id drawing_id,s.difficulty,row_number() over(partition by s.difficulty order by random()) n from public.draw_sessions s join artists a using(player_id) where s.game_id=v_game.id and s.status='submitted')
    insert into public.draw_guess_assignments(game_id,guesser_id,drawing_id,clean_sheet) select v_game.id,v_uid,drawing_id,n<=2 from selected;
  end if;
  select count(*) filter(where submitted_at is not null) into v_assigned from public.draw_guess_assignments where game_id=v_game.id and guesser_id=v_uid;
  select coalesce((select sum(points) from public.draw_guess_score_events where game_id=v_game.id and player_id=v_uid),0)+coalesce((select sum(points) from public.draw_score_events where player_id=v_uid and session_id in(select id from public.draw_sessions where game_id=v_game.id)),0)+coalesce((select sum(raw_delta) from public.game03_score_overrides where game_id=v_game.id and player_id=v_uid),0) into v_score;
  return jsonb_build_object('drawing',v_draw,'pool_size',v_pool,'eligible',coalesce(jsonb_array_length(v_draw->'drawings'),0)=3 and v_pool>=7,'guessing_open',coalesce(v_cfg.guessing_open,true) and (v_cfg.guessing_start_deadline is null or public._draw_now()<=v_cfg.guessing_start_deadline),'drawing_open',coalesce(v_cfg.drawing_open,true) and (v_cfg.drawing_start_deadline is null or public._draw_now()<=v_cfg.drawing_start_deadline),'assignments',coalesce((select jsonb_agg(jsonb_build_object('id',a.id,'difficulty',s.difficulty,'artist_id',s.player_id,'clean_sheet',a.clean_sheet,'status',case when a.submitted_at is not null then 'submitted' when a.deadline_at is not null and public._draw_now()>a.deadline_at then 'expired' else 'waiting' end,'hint_used',a.hint_used,'started_at',a.started_at,'deadline_at',a.deadline_at,'seconds_remaining',case when a.deadline_at is not null then greatest(0,ceil(extract(epoch from(a.deadline_at-public._draw_now())))) end,'correct',a.correct,'strokes',coalesce((select jsonb_agg(b.strokes order by b.seq) from public.draw_stroke_batches b where b.session_id=s.id),'[]'::jsonb)) order by array_position(array['easy','medium','hard'],s.difficulty),a.id) from public.draw_guess_assignments a join public.draw_sessions s on s.id=a.drawing_id where a.game_id=v_game.id and a.guesser_id=v_uid),'[]'::jsonb),'completed',v_assigned,'score',coalesce(v_score,0),'server_now',public._draw_now());
end $$;

create or replace function public.game03_finalize()
returns jsonb language plpgsql security definer set search_path=public as $$
declare v_game public.games; v_awarded integer;
begin
  if not public.current_user_is_admin() then raise exception 'administrator_required'; end if;
  select * into v_game from public.games where slug='draw-and-guess' and status='closed'; if not found then raise exception 'close_game_before_finalizing'; end if;
  update public.draw_guess_assignments set submitted_at=coalesce(deadline_at,public._draw_now()),guess_text='',correct=false where game_id=v_game.id and submitted_at is null;
  insert into public.draw_guess_score_events(game_id,player_id,kind,points) select v_game.id,s.player_id,'da_vinci',100 from public.draw_sessions s where s.game_id=v_game.id and s.status='submitted' and exists(select 1 from public.draw_guess_assignments a join public.draw_sessions ds on ds.id=a.drawing_id where a.game_id=v_game.id and ds.player_id=s.player_id) and not exists(select 1 from public.draw_guess_assignments a join public.draw_sessions ds on ds.id=a.drawing_id where a.game_id=v_game.id and ds.player_id=s.player_id and (a.submitted_at is null or not a.correct)) group by s.player_id on conflict do nothing;
  get diagnostics v_awarded=row_count;
  insert into public.scores(game_id,player_id,points,verified_at,notes)
  select v_game.id,p.id,greatest(0,least(100,ceil(100.0*(coalesce(raw.total,0)+coalesce(adj.delta,0))/greatest(1,coalesce(opp.max_points,0)))))::integer,now(),'Game 03 final. Raw '||(coalesce(raw.total,0)+coalesce(adj.delta,0))||' / opportunity maximum '||coalesce(opp.max_points,0)||'.'
  from(select distinct player_id id from public.draw_sessions where game_id=v_game.id)p
  left join lateral(select coalesce((select sum(points) from public.draw_score_events where player_id=p.id and session_id in(select id from public.draw_sessions where game_id=v_game.id)),0)+coalesce((select sum(points) from public.draw_guess_score_events where game_id=v_game.id and player_id=p.id),0) total)raw on true
  left join lateral(select coalesce(sum(raw_delta),0) delta from public.game03_score_overrides where game_id=v_game.id and player_id=p.id)adj on true
  left join lateral(select 55*(select count(*) from public.draw_guess_assignments where game_id=v_game.id and guesser_id=p.id)+75*(select count(*) from public.draw_guess_assignments a join public.draw_sessions s on s.id=a.drawing_id where a.game_id=v_game.id and s.player_id=p.id)+150+120 max_points)opp on true
  on conflict(game_id,player_id)do update set points=excluded.points,verified_at=excluded.verified_at,notes=excluded.notes;
  return jsonb_build_object('da_vinci_awards',v_awarded);
end $$;

revoke all on function public.game03_admin_set_settings(integer,integer,integer,integer,boolean,boolean,timestamptz,timestamptz),public.game03_admin_extend(uuid,text,text,integer,text),public.game03_admin_override_raw(uuid,integer,text),public.game03_admin_monitor() from public,anon;
grant execute on function public.game03_admin_set_settings(integer,integer,integer,integer,boolean,boolean,timestamptz,timestamptz),public.game03_admin_extend(uuid,text,text,integer,text),public.game03_admin_override_raw(uuid,integer,text),public.game03_admin_monitor() to authenticated;
-- The UI now saves a complete canvas snapshot so legacy append calls cannot bypass stage controls.
revoke all on function public.draw_append_strokes(text,integer,jsonb) from public,anon,authenticated;
