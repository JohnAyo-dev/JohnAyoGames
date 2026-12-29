-- Season 01: players database and server-side trivia scoring.
-- Run in the Supabase SQL Editor after 001, 002 and 003.

-- 1) Players database view (name + username + role from auth-backed profiles).
-- Passwords are stored only as bcrypt hashes in auth.users, never in a readable table.
create or replace view public.players with (security_invoker = true) as
select
  p.id,
  p.full_name as name,
  p.display_name,
  p.username,
  p.role,
  p.created_at
from public.profiles p
where p.role = 'player' and p.is_active = true;
revoke all on public.players from public, anon;
grant select on public.players to authenticated;

-- 2) Register the Trivia game "The First 20".
insert into public.games (slug, title, category, description, day_number, status, max_points, config)
values (
  'trivia', 'The First 20', 'Trivia',
  '20 questions, 15-minute timer, one attempt per player.',
  1, 'published', 20, '{"timer_seconds":900,"question_count":20}'::jsonb
)
on conflict (slug) do update
set title = excluded.title,
    max_points = excluded.max_points,
    status = excluded.status,
    config = excluded.config;

-- 3) Secure server-side scoring RPC.
-- Recomputes the score from the authoritative answer key (client-submitted points
-- are never trusted), enforces one attempt, and writes both submission and score.
create or replace function public.submit_trivia_score(p_answers integer[])
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_game_id uuid;
  v_key integer[] := array[1,2,2,1, 0,1,1,1, 2,1,1,1, 2,2,1,2, 2,0,1,2];
  v_score integer := 0;
  v_i integer;
  v_ans integer;
begin
  if v_uid is null then
    raise exception 'Sign in to submit your score.';
  end if;
  if array_length(p_answers, 1) is distinct from 20 then
    raise exception 'Expected 20 answers.';
  end if;
  select id into v_game_id from public.games where slug = 'trivia';
  if v_game_id is null then
    raise exception 'Trivia game is not configured.';
  end if;
  if not exists (select 1 from public.profiles where id = v_uid and is_active = true) then
    raise exception 'Your player profile is not active.';
  end if;
  if exists (select 1 from public.scores where game_id = v_game_id and player_id = v_uid) then
    raise exception 'You have already completed your attempt.';
  end if;

  for v_i in 1..20 loop
    v_ans := p_answers[v_i];
    if v_ans = v_key[v_i] then
      v_score := v_score + 1;
    end if;
  end loop;

  insert into public.submissions (game_id, player_id, payload, status)
  values (v_game_id, v_uid, jsonb_build_object('answers', p_answers, 'score', v_score), 'verified')
  on conflict (game_id, player_id) do nothing;

  insert into public.scores (game_id, player_id, points, verified_at, notes)
  values (v_game_id, v_uid, v_score, now(), 'Automatic scoring - The First 20');

  return jsonb_build_object('score', v_score, 'max_points', 20);
end;
$$;

revoke all on function public.submit_trivia_score(integer[]) from public, anon;
grant execute on function public.submit_trivia_score(integer[]) to authenticated;
