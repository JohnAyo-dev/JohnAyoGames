-- Season 01: secure Trivia attempt management and server-side grading.
-- Preserves the existing games/submissions/scores tables and leaderboard view.
-- Correct answers live only in public.trivia_questions (not readable by browser roles).

create table if not exists public.trivia_questions (
  idx integer primary key check (idx between 1 and 20),
  category text not null,
  question text not null,
  options text[] not null check (array_length(options, 1) = 4),
  correct_index smallint not null check (correct_index between 0 and 3)
);

insert into public.trivia_questions (idx, category, question, options, correct_index) values
  (1, 'General knowledge', 'What is the largest planet in our solar system?', array['Saturn','Jupiter','Neptune','Earth'], 1),
  (2, 'General knowledge', 'Which element has the chemical symbol ''Au''?', array['Silver','Argon','Gold','Aluminium'], 2),
  (3, 'General knowledge', 'How many continents are there on Earth?', array['5','6','7','8'], 2),
  (4, 'General knowledge', 'Which is the only mammal capable of true flight?', array['Flying squirrel','Bat','Pterosaur','Ostrich'], 1),
  (5, 'Technology', 'What does ''CPU'' stand for?', array['Central Processing Unit','Computer Personal Unit','Core Program Utility','Central Power Unit'], 0),
  (6, 'Technology', 'Who created the Linux kernel?', array['Bill Gates','Linus Torvalds','Steve Jobs','Tim Berners-Lee'], 1),
  (7, 'Technology', 'How many bits are in one byte?', array['4','8','16','32'], 1),
  (8, 'Technology', 'What does ''HTTP'' stand for?', array['High Transfer Text Protocol','HyperText Transfer Protocol','Host To Host Transfer Process','Hyperlink Text Transmission Program'], 1),
  (9, 'Sports', 'How many players from one team are on the field in football (soccer)?', array['9','10','11','12'], 2),
  (10, 'Sports', 'In which sport would you perform a ''slam dunk''?', array['Volleyball','Basketball','Handball','Badminton'], 1),
  (11, 'Sports', 'How many rings are on the Olympic flag?', array['4','5','6','7'], 1),
  (12, 'Sports', 'In tennis, what is a score of zero called?', array['Deuce','Love','Nil','Ace'], 1),
  (13, 'Geography', 'Which is the largest ocean on Earth?', array['Atlantic Ocean','Indian Ocean','Pacific Ocean','Arctic Ocean'], 2),
  (14, 'Geography', 'What is the capital of Australia?', array['Sydney','Melbourne','Canberra','Perth'], 2),
  (15, 'Geography', 'Which mountain is the tallest above sea level?', array['K2','Mount Everest','Kilimanjaro','Mont Blanc'], 1),
  (16, 'Geography', 'Which is the largest hot desert in the world?', array['Gobi','Kalahari','Sahara','Atacama'], 2),
  (17, 'Logic', 'What comes next in the sequence: 2, 4, 8, 16, ?', array['24','30','32','64'], 2),
  (18, 'Logic', 'A bat and a ball cost $1.10 together. The bat costs $1.00 more than the ball. How much does the ball cost?', array['$0.05','$0.10','$0.50','$1.00'], 0),
  (19, 'Logic', 'If 5 machines make 5 widgets in 5 minutes, how long do 100 machines take to make 100 widgets?', array['1 minute','5 minutes','20 minutes','100 minutes'], 1),
  (20, 'Logic', 'Which number is the odd one out?', array['3','5','9','11'], 2)
on conflict (idx) do update
set category = excluded.category,
    question = excluded.question,
    options = excluded.options,
    correct_index = excluded.correct_index;

alter table public.trivia_questions enable row level security;
revoke all on public.trivia_questions from public, anon, authenticated;
grant select on public.trivia_questions to service_role;

create table if not exists public.trivia_attempts (
  id uuid primary key default gen_random_uuid(),
  game_id uuid not null references public.games(id) on delete cascade,
  player_id uuid not null references public.profiles(id) on delete cascade,
  started_at timestamptz not null default now(),
  expires_at timestamptz not null,
  answers integer[] not null default array_fill(-1, array[20]),
  submitted_at timestamptz,
  score integer check (score between 0 and 20),
  breakdown jsonb,
  created_at timestamptz not null default now(),
  unique (game_id, player_id),
  check (expires_at > started_at)
);

alter table public.trivia_attempts enable row level security;
revoke all on public.trivia_attempts from public, anon, authenticated;
grant all on public.trivia_attempts to service_role;

create or replace function public.trivia_grade(p_answers integer[])
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_score integer := 0;
  v_breakdown jsonb := '{}'::jsonb;
  v_q record;
  v_ans integer;
  v_cat text;
  v_count integer;
begin
  for v_q in select idx, category, correct_index from public.trivia_questions order by idx loop
    v_ans := p_answers[v_q.idx];
    v_cat := v_q.category;
    v_count := coalesce((v_breakdown->>v_cat)::integer, 0);
    if v_ans = v_q.correct_index then
      v_score := v_score + 1;
      v_count := v_count + 1;
    end if;
    v_breakdown := jsonb_set(v_breakdown, array[v_cat], to_jsonb(v_count));
  end loop;
  return jsonb_build_object('score', v_score, 'max_points', 20, 'breakdown', v_breakdown);
end;
$$;

revoke all on function public.trivia_grade(integer[]) from public, anon, authenticated;
grant execute on function public.trivia_grade(integer[]) to service_role;

create or replace function public.trivia_finalize_attempt(p_game_id uuid, p_player_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_attempt public.trivia_attempts%rowtype;
  v_graded jsonb;
begin
  select * into v_attempt
  from public.trivia_attempts
  where game_id = p_game_id and player_id = p_player_id
  for update;

  if not found then
    raise exception 'Start your attempt first.';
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

  v_graded := public.trivia_grade(v_attempt.answers);

  update public.trivia_attempts
  set submitted_at = now(),
      score = (v_graded->>'score')::integer,
      breakdown = v_graded->'breakdown'
  where id = v_attempt.id;

  insert into public.submissions (game_id, player_id, payload, status)
  values (
    p_game_id,
    p_player_id,
    jsonb_build_object('answers', v_attempt.answers, 'score', (v_graded->>'score')::integer, 'breakdown', v_graded->'breakdown'),
    'verified'
  )
  on conflict (game_id, player_id) do nothing;

  insert into public.scores (game_id, player_id, points, verified_at, notes)
  values (p_game_id, p_player_id, (v_graded->>'score')::integer, now(), 'Automatic scoring - The First 20')
  on conflict (game_id, player_id) do nothing;

  return jsonb_build_object(
    'status', 'completed',
    'score', (v_graded->>'score')::integer,
    'max_points', 20,
    'breakdown', v_graded->'breakdown',
    'started_at', v_attempt.started_at,
    'expires_at', v_attempt.expires_at,
    'submitted_at', now()
  );
end;
$$;

revoke all on function public.trivia_finalize_attempt(uuid, uuid) from public, anon, authenticated;
grant execute on function public.trivia_finalize_attempt(uuid, uuid) to service_role;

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
    'questions', v_questions
  );
end;
$$;

revoke all on function public.start_trivia_attempt() from public, anon;
grant execute on function public.start_trivia_attempt() to authenticated;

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

  v_attempt.answers[p_index] := p_answer;
  update public.trivia_attempts
  set answers = v_attempt.answers
  where id = v_attempt.id;

  return jsonb_build_object(
    'ok', true,
    'remaining_seconds', greatest(0, ceil(extract(epoch from (v_attempt.expires_at - now())))::integer)
  );
end;
$$;

revoke all on function public.save_trivia_answer(integer, integer) from public, anon;
grant execute on function public.save_trivia_answer(integer, integer) to authenticated;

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
