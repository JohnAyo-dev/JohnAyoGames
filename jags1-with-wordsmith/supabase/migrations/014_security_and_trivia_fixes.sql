-- Security and Trivia integrity fixes.
-- Apply after 013_trivia_eligibility_fix.sql.

-- 1) Prevent authenticated users from clearing must_change_password without
-- actually changing their password via the admin-players Edge Function.
revoke all on function public.clear_must_change_password() from public, anon, authenticated;
grant execute on function public.clear_must_change_password() to service_role;

-- 2) Do not leak Trivia questions before an attempt starts, and return saved
-- answers when resuming an in-progress attempt.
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

  if not v_has_attempt then
    return jsonb_build_object('status', 'ready');
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'index', q.idx,
    'category', q.category,
    'question', q.question,
    'options', q.options
  ) order by q.idx), '[]'::jsonb)
  into v_questions
  from public.trivia_questions q;

  return jsonb_build_object(
    'status', 'in_progress',
    'attempt_id', v_attempt.id,
    'started_at', v_attempt.started_at,
    'expires_at', v_attempt.expires_at,
    'remaining_seconds', greatest(0, ceil(extract(epoch from (v_attempt.expires_at - now())))::integer),
    'answers', v_attempt.answers,
    'questions', v_questions
  );
end;
$$;

revoke all on function public.get_trivia_eligibility() from public, anon;
grant execute on function public.get_trivia_eligibility() to authenticated;

-- 3) Return saved answers when starting or resuming an attempt.
create or replace function public.start_trivia_attempt()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_game public.games%rowtype;
  v_attempt public.trivia_attempts%rowtype;
  v_timer integer;
  v_questions jsonb;
begin
  if v_uid is null then
    raise exception 'Sign in to start your attempt.';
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
  where game_id = v_game.id and player_id = v_uid
  for update;

  if not found then
    v_timer := coalesce(nullif(v_game.config->>'timer_seconds', '')::integer, 900);
    if v_timer < 1 or v_timer > 900 then v_timer := 900; end if;
    insert into public.trivia_attempts (game_id, player_id, started_at, expires_at, answers)
    values (v_game.id, v_uid, now(), now() + make_interval(secs => v_timer), array_fill(-1, array[20]))
    returning * into v_attempt;
  elsif v_attempt.submitted_at is null and now() > v_attempt.expires_at then
    return public.trivia_finalize_attempt(v_game.id, v_uid);
  end if;

  if v_attempt.submitted_at is not null then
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

  return jsonb_build_object(
    'status', 'active',
    'attempt_id', v_attempt.id,
    'started_at', v_attempt.started_at,
    'expires_at', v_attempt.expires_at,
    'remaining_seconds', greatest(0, ceil(extract(epoch from (v_attempt.expires_at - now())))::integer),
    'answers', v_attempt.answers,
    'questions', v_questions
  );
end;
$$;

revoke all on function public.start_trivia_attempt() from public, anon;
grant execute on function public.start_trivia_attempt() to authenticated;

-- 4) Re-check active player status and prevent overwriting locked answers.
create or replace function public.save_trivia_answer(p_index integer, p_answer integer)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_game_id uuid;
  v_attempt public.trivia_attempts%rowtype;
begin
  if v_uid is null then
    raise exception 'Sign in to save your answer.';
  end if;
  if not exists (
    select 1 from public.profiles
    where id = v_uid and role = 'player' and status = 'active'
  ) then
    raise exception 'Your player profile is not active.';
  end if;
  if p_index is null or p_index not between 1 and 20 or p_answer is null or p_answer not between 0 and 3 then
    raise exception 'Invalid answer.';
  end if;
  select id into v_game_id from public.games where slug = 'trivia';
  if v_game_id is null then
    raise exception 'Trivia game is not configured.';
  end if;

  select * into v_attempt
  from public.trivia_attempts
  where game_id = v_game_id and player_id = v_uid
  for update;

  if not found or v_attempt.submitted_at is not null then
    raise exception 'No active attempt found.';
  end if;
  if now() > v_attempt.expires_at then
    return public.trivia_finalize_attempt(v_game_id, v_uid);
  end if;

  if v_attempt.answers[p_index] between 0 and 3 then
    if v_attempt.answers[p_index] = p_answer then
      return jsonb_build_object(
        'ok', true,
        'already_saved', true,
        'answer', v_attempt.answers[p_index],
        'remaining_seconds', greatest(0, ceil(extract(epoch from (v_attempt.expires_at - now())))::integer)
      );
    end if;
    raise exception 'This question has already been answered and cannot be changed.';
  end if;

  v_attempt.answers[p_index] := p_answer;
  update public.trivia_attempts
  set answers = v_attempt.answers
  where id = v_attempt.id;

  return jsonb_build_object(
    'ok', true,
    'answer', p_answer,
    'remaining_seconds', greatest(0, ceil(extract(epoch from (v_attempt.expires_at - now())))::integer)
  );
end;
$$;

revoke all on function public.save_trivia_answer(integer, integer) from public, anon;
grant execute on function public.save_trivia_answer(integer, integer) to authenticated;

-- 5) Re-check active player status before finalizing a submission.
create or replace function public.submit_trivia_score(p_answers integer[] default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_game_id uuid;
  v_attempt public.trivia_attempts%rowtype;
  v_final integer[];
  v_i integer;
  v_ans integer;
begin
  if v_uid is null then
    raise exception 'Sign in to submit your score.';
  end if;
  if not exists (
    select 1 from public.profiles
    where id = v_uid and role = 'player' and status = 'active'
  ) then
    raise exception 'Your player profile is not active.';
  end if;
  select id into v_game_id from public.games where slug = 'trivia';
  if v_game_id is null then
    raise exception 'Trivia game is not configured.';
  end if;

  select * into v_attempt
  from public.trivia_attempts
  where game_id = v_game_id and player_id = v_uid
  for update;

  if not found then
    raise exception 'Start your attempt first.';
  end if;
  if v_attempt.submitted_at is not null then
    return jsonb_build_object(
      'status', 'completed',
      'score', coalesce(v_attempt.score, 0),
      'max_points', 20,
      'breakdown', coalesce(v_attempt.breakdown, '{}'::jsonb)
    );
  end if;

  v_final := v_attempt.answers;
  if p_answers is not null and now() <= v_attempt.expires_at then
    if coalesce(array_length(p_answers, 1), 0) <> 20 then
      raise exception 'Expected 20 answers.';
    end if;
    for v_i in 1..20 loop
      v_ans := p_answers[v_i];
      if v_final[v_i] = -1 and v_ans between 0 and 3 then
        v_final[v_i] := v_ans;
      end if;
    end loop;
    update public.trivia_attempts set answers = v_final where id = v_attempt.id;
  end if;

  return public.trivia_finalize_attempt(v_game_id, v_uid);
end;
$$;

revoke all on function public.submit_trivia_score(integer[]) from public, anon;
grant execute on function public.submit_trivia_score(integer[]) to authenticated;
