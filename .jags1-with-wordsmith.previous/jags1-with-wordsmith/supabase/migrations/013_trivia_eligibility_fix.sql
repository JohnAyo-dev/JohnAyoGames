create or replace function public.get_trivia_eligibility()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_game public.games%rowtype;
  v_attempt public.trivia_attempts%rowtype;
  v_has_attempt boolean;
  v_questions jsonb;
begin
  if v_uid is null then
    raise exception 'Sign in to check your eligibility.';
  end if;
  if not exists (
    select 1 from public.profiles
    where id = v_uid and role = 'player' and status = 'active'
  ) then
    raise exception 'Your player profile is not active.';
  end if;
  select * into v_game from public.games where slug = 'trivia';
  if not found or v_game.status <> 'published' then
    raise exception 'Trivia is not open.';
  end if;

  select * into v_attempt
  from public.trivia_attempts
  where game_id = v_game.id and player_id = v_uid;
  v_has_attempt := found;

  if v_has_attempt and v_attempt.submitted_at is null and now() > v_attempt.expires_at then
    return public.trivia_finalize_attempt(v_game.id, v_uid);
  end if;

  if v_has_attempt and v_attempt.submitted_at is not null then
    return jsonb_build_object(
      'status', 'completed',
      'score', coalesce(v_attempt.score, 0),
      'max_points', 20,
      'breakdown', coalesce(v_attempt.breakdown, '{}'::jsonb),
      'started_at', v_attempt.started_at,
      'expires_at', v_attempt.expires_at,
      'submitted_at', v_attempt.submitted_at
    );
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'index', q.idx,
    'category', q.category,
    'question', q.question,
    'options', q.options
  ) order by q.idx), '[]'::jsonb)
  into v_questions
  from public.trivia_questions q;

  if v_has_attempt then
    return jsonb_build_object(
      'status', 'in_progress',
      'attempt_id', v_attempt.id,
      'started_at', v_attempt.started_at,
      'expires_at', v_attempt.expires_at,
      'remaining_seconds', greatest(0, ceil(extract(epoch from (v_attempt.expires_at - now())))::integer),
      'questions', v_questions
    );
  end if;

  return jsonb_build_object('status', 'ready', 'questions', v_questions);
end;
$$;

revoke all on function public.get_trivia_eligibility() from public, anon;
grant execute on function public.get_trivia_eligibility() to authenticated;
