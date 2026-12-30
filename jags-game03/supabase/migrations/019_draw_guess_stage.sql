-- Game 03 guessing stage. Extends the drawing tables and RPCs from migration 018.
alter table public.draw_prompts add column if not exists hint text;

create table if not exists public.draw_guess_assignments (
  id uuid primary key default gen_random_uuid(),
  game_id uuid not null references public.games(id) on delete cascade,
  guesser_id uuid not null references public.profiles(id) on delete cascade,
  drawing_id uuid not null references public.draw_sessions(id) on delete cascade,
  clean_sheet boolean not null default false,
  started_at timestamptz,
  deadline_at timestamptz,
  hint_used boolean not null default false,
  submitted_at timestamptz,
  guess_text text,
  correct boolean,
  unique (guesser_id, drawing_id)
);

-- A single replaceable snapshot keeps undo/redo/clear persistent across devices.
create or replace function public.draw_save_snapshot(p_difficulty text,p_strokes jsonb)
returns jsonb language plpgsql security definer set search_path=public as $$
declare v_uid uuid:=public._draw_require_player(); v_game public.games; v_now timestamptz:=public._draw_now(); v_s public.draw_sessions;
begin
  if p_difficulty not in ('easy','medium','hard') then raise exception 'bad_difficulty'; end if;
  if jsonb_typeof(p_strokes)<>'array' or jsonb_array_length(p_strokes)>500 or octet_length(p_strokes::text)>262144 then raise exception 'bad_strokes'; end if;
  select * into v_game from public.games where slug='draw-and-guess' and status='published';
  if not found then raise exception 'game_not_open'; end if;
  perform public._draw_expire(v_game,v_uid,v_now);
  select * into v_s from public.draw_sessions where game_id=v_game.id and player_id=v_uid and difficulty=p_difficulty for update;
  if not found then raise exception 'no_such_drawing'; end if;
  if v_s.status='submitted' then return jsonb_build_object('accepted',false,'reason','drawing_closed'); end if;
  if v_s.first_stroke_at is null and jsonb_array_length(p_strokes)>0 then
    update public.draw_sessions set first_stroke_at=v_now,deadline_at=v_now+make_interval(secs=>public._draw_seconds(v_game.config,p_difficulty)),status='drawing' where id=v_s.id returning * into v_s;
  end if;
  if v_s.first_stroke_at is not null and v_now>v_s.deadline_at then return jsonb_build_object('accepted',false,'reason','drawing_closed'); end if;
  delete from public.draw_stroke_batches where session_id=v_s.id;
  if jsonb_array_length(p_strokes)>0 then
    insert into public.draw_stroke_batches(session_id,seq,strokes,received_at) values(v_s.id,0,p_strokes,v_now);
  end if;
  return jsonb_build_object('accepted',true,'deadline_at',v_s.deadline_at,'server_now',v_now);
end $$;
create index if not exists draw_guess_assignments_artist_idx on public.draw_guess_assignments(drawing_id);
create index if not exists draw_guess_assignments_player_idx on public.draw_guess_assignments(guesser_id, submitted_at);

create table if not exists public.draw_guess_score_events (
  id uuid primary key default gen_random_uuid(),
  game_id uuid not null references public.games(id) on delete cascade,
  player_id uuid not null references public.profiles(id) on delete cascade,
  assignment_id uuid references public.draw_guess_assignments(id) on delete cascade,
  kind text not null check (kind in ('guess_correct','guess_speed','artist_correct','clean_sheet','da_vinci')),
  points integer not null check (points > 0),
  created_at timestamptz not null default now(),
  unique (assignment_id, kind)
);
create unique index if not exists draw_guess_one_round_bonus_idx
  on public.draw_guess_score_events(game_id,player_id,kind) where assignment_id is null;
alter table public.draw_guess_assignments enable row level security;
alter table public.draw_guess_score_events enable row level security;
revoke all on public.draw_guess_assignments, public.draw_guess_score_events from public, anon, authenticated;

-- Admins can maintain prompt text and hints using the existing authenticated admin role.
drop policy if exists draw_prompts_admin_all on public.draw_prompts;
create policy draw_prompts_admin_all on public.draw_prompts for all to authenticated
  using (public.current_user_is_admin()) with check (public.current_user_is_admin());
grant select, insert, update, delete on public.draw_prompts to authenticated;

create or replace function public.game03_get_state()
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := public._draw_require_player();
  v_game public.games;
  v_draw jsonb;
  v_pool integer;
  v_assigned integer;
  v_score integer;
  v_player_drawings uuid[];
begin
  select * into v_game from public.games where slug='draw-and-guess' and status='published';
  if not found then raise exception 'game_not_open'; end if;
  perform pg_advisory_xact_lock(hashtext(v_uid::text));
  v_draw := public.draw_get_state();
  update public.draw_guess_assignments set submitted_at=deadline_at,guess_text='',correct=false
   where game_id=v_game.id and guesser_id=v_uid and submitted_at is null and deadline_at is not null and public._draw_now()>deadline_at;
  select array_agg(id) into v_player_drawings from public.draw_sessions where game_id=v_game.id and player_id=v_uid and status='submitted';
  select count(*) into v_pool from (
    select player_id from public.draw_sessions where game_id=v_game.id and status='submitted'
    group by player_id having count(*)=3
  ) p;
  if coalesce(jsonb_array_length(v_draw->'drawings'),0)=3 and v_pool >= 7
     and not exists(select 1 from public.draw_guess_assignments where game_id=v_game.id and guesser_id=v_uid) then
    with artists as (
      select player_id from public.draw_sessions where game_id=v_game.id and status='submitted' and player_id<>v_uid
      group by player_id having count(*)=3 order by random() limit 6
    ), selected as (
      select s.id drawing_id, s.difficulty, row_number() over(partition by s.difficulty order by random()) n
      from public.draw_sessions s join artists a using(player_id)
      where s.game_id=v_game.id and s.status='submitted'
    )
    insert into public.draw_guess_assignments(game_id,guesser_id,drawing_id,clean_sheet)
    select v_game.id,v_uid,drawing_id,n<=2 from selected;
  end if;
  select count(*) filter(where submitted_at is not null) into v_assigned
    from public.draw_guess_assignments where game_id=v_game.id and guesser_id=v_uid;
  select coalesce((select sum(points) from public.draw_guess_score_events where game_id=v_game.id and player_id=v_uid),0)
       + coalesce((select sum(points) from public.draw_score_events where player_id=v_uid and session_id in (select id from public.draw_sessions where game_id=v_game.id)),0)
    into v_score;
  return jsonb_build_object(
    'drawing',v_draw,'pool_size',v_pool,
    'eligible', coalesce(jsonb_array_length(v_draw->'drawings'),0)=3 and v_pool>=7,
    'assignments',coalesce((select jsonb_agg(jsonb_build_object(
      'id',a.id,'difficulty',s.difficulty,'artist_id',s.player_id,'clean_sheet',a.clean_sheet,
      'status',case when a.submitted_at is not null then 'submitted' when a.deadline_at is not null and public._draw_now()>a.deadline_at then 'expired' else 'waiting' end,
      'hint_used',a.hint_used,'started_at',a.started_at,'deadline_at',a.deadline_at,
      'seconds_remaining',case when a.deadline_at is not null then greatest(0,ceil(extract(epoch from(a.deadline_at-public._draw_now())))) end,
      'correct',a.correct,'strokes',coalesce((select jsonb_agg(b.strokes order by b.seq) from public.draw_stroke_batches b where b.session_id=s.id),'[]'::jsonb)
    ) order by array_position(array['easy','medium','hard'],s.difficulty),a.id)
      from public.draw_guess_assignments a join public.draw_sessions s on s.id=a.drawing_id
      where a.game_id=v_game.id and a.guesser_id=v_uid),'[]'::jsonb),
    'completed',v_assigned,'score',coalesce(v_score,0),'server_now',public._draw_now());
end $$;

create or replace function public.game03_start_guess(p_assignment uuid)
returns jsonb language plpgsql security definer set search_path=public as $$
declare v_uid uuid:=public._draw_require_player(); v_now timestamptz:=public._draw_now(); v_a public.draw_guess_assignments;
begin
  select * into v_a from public.draw_guess_assignments where id=p_assignment and guesser_id=v_uid for update;
  if not found then raise exception 'assignment_not_found'; end if;
  if v_a.submitted_at is not null then raise exception 'guess_closed'; end if;
  if v_a.started_at is null then update public.draw_guess_assignments set started_at=v_now,deadline_at=v_now+interval '90 seconds' where id=v_a.id returning * into v_a; end if;
  if v_now>v_a.deadline_at then update public.draw_guess_assignments set submitted_at=deadline_at,guess_text='',correct=false where id=v_a.id; end if;
  return jsonb_build_object('started_at',v_a.started_at,'deadline_at',v_a.deadline_at,'server_now',v_now);
end $$;

create or replace function public.game03_use_hint(p_assignment uuid)
returns text language plpgsql security definer set search_path=public as $$
declare v_uid uuid:=public._draw_require_player(); v_a public.draw_guess_assignments; v_hint text;
begin
  select * into v_a from public.draw_guess_assignments where id=p_assignment and guesser_id=v_uid for update;
  if not found or v_a.submitted_at is not null then raise exception 'guess_closed'; end if;
  if v_a.started_at is null then perform public.game03_start_guess(p_assignment); select * into v_a from public.draw_guess_assignments where id=p_assignment for update; end if;
  if public._draw_now()>v_a.deadline_at then raise exception 'guess_expired'; end if;
  if v_a.hint_used then raise exception 'hint_already_used'; end if;
  select nullif(btrim(p.hint),'') into v_hint from public.draw_sessions s join public.draw_prompts p on p.id=s.prompt_id where s.id=v_a.drawing_id;
  if v_hint is null then raise exception 'hint_unavailable'; end if;
  update public.draw_guess_assignments set hint_used=true where id=v_a.id;
  return v_hint;
end $$;

create or replace function public.game03_submit_guess(p_assignment uuid,p_guess text)
returns jsonb language plpgsql security definer set search_path=public as $$
declare
  v_uid uuid:=public._draw_require_player(); v_a public.draw_guess_assignments; v_s public.draw_sessions;
  v_now timestamptz:=public._draw_now(); v_correct boolean; v_elapsed numeric; v_points integer:=0;
begin
  select * into v_a from public.draw_guess_assignments where id=p_assignment and guesser_id=v_uid for update;
  if not found then raise exception 'assignment_not_found'; end if;
  if v_a.submitted_at is not null then return jsonb_build_object('correct',v_a.correct,'duplicate',true); end if;
  if v_a.started_at is null then raise exception 'guess_not_started'; end if;
  if v_now>v_a.deadline_at then p_guess:=''; v_now:=v_a.deadline_at; end if;
  if length(btrim(coalesce(p_guess,'')))>120 then raise exception 'guess_too_long'; end if;
  select * into v_s from public.draw_sessions where id=v_a.drawing_id;
  select lower(regexp_replace(btrim(p.prompt),'\s+',' ','g'))=lower(regexp_replace(btrim(coalesce(p_guess,'')),'\s+',' ','g'))
    into v_correct from public.draw_prompts p where p.id=v_s.prompt_id;
  v_correct:=coalesce(v_correct,false);
  update public.draw_guess_assignments set submitted_at=v_now,guess_text=left(btrim(coalesce(p_guess,'')),120),correct=v_correct where id=v_a.id;
  if v_correct then
    v_points:=case when v_a.hint_used then 35 else 50 end;
    insert into public.draw_guess_score_events(game_id,player_id,assignment_id,kind,points) values(v_s.game_id,v_uid,v_a.id,'guess_correct',v_points) on conflict do nothing;
    insert into public.draw_guess_score_events(game_id,player_id,assignment_id,kind,points) values(v_s.game_id,v_s.player_id,v_a.id,'artist_correct',75) on conflict do nothing;
    if extract(epoch from(v_now-v_a.started_at))<5 then
      insert into public.draw_guess_score_events(game_id,player_id,assignment_id,kind,points) values(v_s.game_id,v_uid,v_a.id,'guess_speed',5) on conflict do nothing;
    end if;
    if (select count(*)=6 and bool_and(a.correct) from public.draw_guess_assignments a where a.guesser_id=v_uid and a.game_id=v_s.game_id and a.clean_sheet and a.submitted_at is not null) then
      insert into public.draw_guess_score_events(game_id,player_id,kind,points) values(v_s.game_id,v_uid,null,'clean_sheet',20) on conflict do nothing;
    end if;
  end if;
  return jsonb_build_object('correct',v_correct,'points',v_points,'hint_used',v_a.hint_used,'speed_bonus',v_correct and extract(epoch from(v_now-v_a.started_at))<5);
end $$;

-- Call after the organiser closes the game. Unfinished incoming assignments are official misses;
-- Da Vinci is not evaluated before this point because future assignments can still be created.
create or replace function public.game03_finalize()
returns jsonb language plpgsql security definer set search_path=public as $$
declare v_game public.games; v_awarded integer;
begin
  if not public.current_user_is_admin() then raise exception 'administrator_required'; end if;
  select * into v_game from public.games where slug='draw-and-guess' and status='closed';
  if not found then raise exception 'close_game_before_finalizing'; end if;
  update public.draw_guess_assignments set submitted_at=coalesce(deadline_at,public._draw_now()),guess_text='',correct=false
   where game_id=v_game.id and submitted_at is null;
  insert into public.draw_guess_score_events(game_id,player_id,kind,points)
  select v_game.id,s.player_id,'da_vinci',100 from public.draw_sessions s
   where s.game_id=v_game.id and s.status='submitted'
     and exists(select 1 from public.draw_guess_assignments a where a.game_id=v_game.id and a.drawing_id in (select ds.id from public.draw_sessions ds where ds.player_id=s.player_id and ds.game_id=v_game.id))
     and not exists(select 1 from public.draw_guess_assignments a join public.draw_sessions ds on ds.id=a.drawing_id where a.game_id=v_game.id and ds.player_id=s.player_id and (a.submitted_at is null or not a.correct))
  group by s.player_id on conflict do nothing;
  get diagnostics v_awarded=row_count;
  insert into public.scores(game_id,player_id,points,verified_at,notes)
  select v_game.id,p.id,
    least(100,ceil(100.0*coalesce(raw.total,0)/greatest(1,coalesce(opp.max_points,0))))::integer,
    now(),'Game 03 final. Raw '||coalesce(raw.total,0)||' / opportunity maximum '||coalesce(opp.max_points,0)||'.'
  from (select distinct player_id id from public.draw_sessions where game_id=v_game.id) p
  left join lateral (
    select coalesce((select sum(points) from public.draw_score_events where player_id=p.id and session_id in(select id from public.draw_sessions where game_id=v_game.id)),0)
         + coalesce((select sum(points) from public.draw_guess_score_events where game_id=v_game.id and player_id=p.id),0) total
  ) raw on true
  left join lateral (
    select 55*(select count(*) from public.draw_guess_assignments where game_id=v_game.id and guesser_id=p.id)
         + 75*(select count(*) from public.draw_guess_assignments a join public.draw_sessions s on s.id=a.drawing_id where a.game_id=v_game.id and s.player_id=p.id)
         + 150 + 120 max_points
  ) opp on true
  on conflict(game_id,player_id) do update set points=excluded.points,verified_at=excluded.verified_at,notes=excluded.notes;
  return jsonb_build_object('da_vinci_awards',v_awarded);
end $$;

revoke all on function public.game03_get_state() from public,anon;
revoke all on function public.draw_save_snapshot(text,jsonb) from public,anon;
revoke all on function public.game03_start_guess(uuid) from public,anon;
revoke all on function public.game03_use_hint(uuid) from public,anon;
revoke all on function public.game03_submit_guess(uuid,text) from public,anon;
revoke all on function public.game03_finalize() from public,anon;
grant execute on function public.game03_get_state(),public.draw_save_snapshot(text,jsonb),public.game03_start_guess(uuid),public.game03_use_hint(uuid),public.game03_submit_guess(uuid,text),public.game03_finalize() to authenticated;
