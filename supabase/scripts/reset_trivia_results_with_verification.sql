-- Reset all players' Trivia attempts and results so they can play again.
-- The final SELECT makes the result visible when this is run in Supabase SQL Editor.
do $$
declare
  trivia_game_id uuid;
begin
  select id into trivia_game_id
  from public.games
  where slug = 'trivia'
  limit 1;

  if trivia_game_id is null then
    raise exception 'Could not reset Trivia: no public.games row has slug = trivia.';
  end if;

  delete from public.trivia_attempts
  where game_id = trivia_game_id;

  delete from public.submissions
  where game_id = trivia_game_id;

  delete from public.scores
  where game_id = trivia_game_id;
end;
$$;

select
  g.slug as game,
  (select count(*) from public.trivia_attempts a where a.game_id = g.id) as attempts_remaining,
  (select count(*) from public.submissions s where s.game_id = g.id) as submissions_remaining,
  (select count(*) from public.scores s where s.game_id = g.id) as score_rows_remaining
from public.games g
where g.slug = 'trivia';
