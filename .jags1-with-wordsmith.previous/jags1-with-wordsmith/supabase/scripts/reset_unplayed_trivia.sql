-- Reset only The First 20 Trivia records before its first real play session.
-- This clears attempts, submissions, and score rows for the trivia game so
-- players have no recorded result and can start a fresh one-attempt run.
do $$
declare
  trivia_game_id uuid;
begin
  select id into trivia_game_id
  from public.games
  where slug = 'trivia';

  if trivia_game_id is null then
    raise notice 'Trivia game not found; nothing to reset.';
    return;
  end if;

  delete from public.trivia_attempts
  where game_id = trivia_game_id;

  delete from public.submissions
  where game_id = trivia_game_id;

  delete from public.scores
  where game_id = trivia_game_id;
end;
$$;
