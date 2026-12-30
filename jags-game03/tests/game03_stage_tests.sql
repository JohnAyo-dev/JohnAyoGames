-- Integration checks for migrations 019 and 020. Included after migration 018 tests.
\i ../supabase/migrations/019_draw_guess_stage.sql
\i ../supabase/migrations/020_game03_admin_controls.sql

insert into public.profiles(id,player_id,username,role) values
 ('00000000-0000-0000-0000-00000000000d','JAG-0013','d','player'),
 ('00000000-0000-0000-0000-00000000000e','JAG-0014','e','player'),
 ('00000000-0000-0000-0000-00000000000f','JAG-0015','f','player'),
 ('00000000-0000-0000-0000-000000000010','JAG-0016','g','player'),
 ('00000000-0000-0000-0000-000000000011','JAG-0017','h','player'),
 ('00000000-0000-0000-0000-000000000012','ADM-0001','admin','admin');
update public.draw_prompts set hint='A useful clue' where active;

select pg_temp.as_user('00000000-0000-0000-0000-000000000012');
select public.game03_admin_set_settings(180,240,300,47,true,true,null,null);
select pg_temp.check((select guess_seconds=47 from public.game03_settings s join public.games g on g.id=s.game_id where g.slug='draw-and-guess'),'admin-configured guess duration is saved');

-- Bring B through G to completion; A was completed in the drawing-stage suite.
do $$
declare u uuid; d text; s public.draw_sessions;
begin
  foreach u in array array[
   '00000000-0000-0000-0000-00000000000b'::uuid,'00000000-0000-0000-0000-00000000000c'::uuid,
   '00000000-0000-0000-0000-00000000000d'::uuid,'00000000-0000-0000-0000-00000000000e'::uuid,
   '00000000-0000-0000-0000-00000000000f'::uuid,'00000000-0000-0000-0000-000000000010'::uuid
  ] loop
    perform pg_temp.as_user(u);
    perform public.draw_get_state();
    foreach d in array array['easy','medium','hard'] loop
      select x.* into s from public.draw_sessions x join public.games g on g.id=x.game_id where g.slug='draw-and-guess' and x.player_id=u and x.difficulty=d;
      if s.status<>'submitted' then
        perform public.draw_append_strokes(d,100,'[{"pts":[[1,1],[2,2]],"color":"#000","size":4}]'::jsonb);
        perform public.draw_submit(d);
      end if;
    end loop;
  end loop;
end $$;

select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select public.game03_get_state();
select pg_temp.check((select count(*)=18 from public.draw_guess_assignments a join public.games g on g.id=a.game_id where g.slug='draw-and-guess' and a.guesser_id='00000000-0000-0000-0000-00000000000a'),'eligible player receives 18 assignments');
select pg_temp.check((select count(distinct s.player_id)=6 from public.draw_guess_assignments a join public.draw_sessions s on s.id=a.drawing_id where a.guesser_id='00000000-0000-0000-0000-00000000000a'),'assignment set has six distinct artists');
select pg_temp.check((select count(*)=0 from public.draw_guess_assignments a join public.draw_sessions s on s.id=a.drawing_id where a.guesser_id='00000000-0000-0000-0000-00000000000a' and s.player_id=a.guesser_id),'self assignment is excluded');
select pg_temp.check((select count(*)=6 from public.draw_guess_assignments where guesser_id='00000000-0000-0000-0000-00000000000a' and clean_sheet),'Clean Sheet has six durable challenges');
select pg_temp.check((select bool_and(n=2) from (select difficulty,count(*) n from public.draw_guess_assignments where guesser_id='00000000-0000-0000-0000-00000000000a' and clean_sheet group by difficulty) q),'Clean Sheet selects two challenges per tier');

do $$
declare a uuid; answer text; res jsonb; clean_ids uuid[]; item uuid;
begin
  select id into a from public.draw_guess_assignments where guesser_id='00000000-0000-0000-0000-00000000000a' and clean_sheet order by id limit 1;
  select p.prompt into answer from public.draw_guess_assignments x join public.draw_sessions s on s.id=x.drawing_id join public.draw_prompts p on p.id=s.prompt_id where x.id=a;
  res:=public.game03_start_guess(a);
  perform pg_temp.check((res->>'deadline_at')::timestamptz-(res->>'started_at')::timestamptz=interval '47 seconds','guess timer uses admin configured seconds');
  perform pg_temp.check(public.game03_use_hint(a)='A useful clue','hint is returned and consumed once');
  res:=public.game03_submit_guess(a,answer);
  perform pg_temp.check((res->>'correct')::boolean and (res->>'points')::integer=35 and (res->>'speed_bonus')::boolean,'correct hinted guess earns 35 plus under-five-second bonus');
  perform public.game03_submit_guess(a,answer);
  perform pg_temp.check((select count(*)=1 from public.draw_guess_score_events where assignment_id=a and kind='guess_correct'),'duplicate submission awards no duplicate points');
  select array_agg(id) into clean_ids from public.draw_guess_assignments where guesser_id='00000000-0000-0000-0000-00000000000a' and clean_sheet and id<>a;
  foreach item in array clean_ids loop
    perform public.game03_start_guess(item);
    select p.prompt into answer from public.draw_guess_assignments x join public.draw_sessions s on s.id=x.drawing_id join public.draw_prompts p on p.id=s.prompt_id where x.id=item;
    perform public.game03_submit_guess(item,answer);
  end loop;
  perform pg_temp.check((select count(*)=1 from public.draw_guess_score_events where player_id='00000000-0000-0000-0000-00000000000a' and kind='clean_sheet'),'all six designated correct guesses award Clean Sheet once');
end $$;

select pg_temp.as_user('00000000-0000-0000-0000-000000000012');
select public.game03_admin_extend('00000000-0000-0000-0000-00000000000a',null,'guessing',30,'Testing a documented accommodation');
select pg_temp.check((select count(*)=12 from public.draw_guess_assignments where guesser_id='00000000-0000-0000-0000-00000000000a' and extension_seconds=30),'guess extension applies to all open assignments and is stored');
select public.game03_admin_override_raw('00000000-0000-0000-0000-00000000000a',13,'Correction for test fixture');
select pg_temp.check((select sum(raw_delta)=13 from public.game03_score_overrides where player_id='00000000-0000-0000-0000-00000000000a'),'raw score override is recorded');
select pg_temp.check((public.game03_admin_monitor()->'assignments') is not null,'admin monitor returns assignment review data');

select public.game03_admin_set_settings(180,240,300,47,false,false,null,null);
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select pg_temp.expect_error($q$select public.game03_start_guess((select id from public.draw_guess_assignments where guesser_id='00000000-0000-0000-0000-00000000000a' and started_at is null limit 1))$q$,'guessing_stage_closed','closed guessing stage refuses new timers');

select pg_temp.as_user('00000000-0000-0000-0000-000000000011');
select public.draw_get_state();
select pg_temp.expect_error($q$select public.draw_save_snapshot('easy','[{"pts":[[1,1],[2,2]]}]'::jsonb)$q$,'drawing_stage_closed','closed drawing stage refuses new snapshots');

select pg_temp.as_user('00000000-0000-0000-0000-000000000012');
update public.games set status='closed' where slug='draw-and-guess';
select public.game03_finalize();
select pg_temp.check((select points between 0 and 100 and notes like '%Raw%' from public.scores s join public.games g on g.id=s.game_id where g.slug='draw-and-guess' and s.player_id='00000000-0000-0000-0000-00000000000a'),'final normalized score reaches existing leaderboard table');
