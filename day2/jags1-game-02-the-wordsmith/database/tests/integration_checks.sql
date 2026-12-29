-- integration_checks.sql
-- Run against the connected Supabase database AFTER applying 017_wordsmith.sql.
-- Read-only assertions; rolls back any scratch writes.

begin;

do $$
declare
  v_grant text;
begin
  if (select count(*) from public.games where slug = 'wordsmith' and status = 'published' and max_points = 80) <> 1 then
    raise exception 'FAIL: wordsmith game must be published with max_points = 80.';
  end if;

  if (select (config->'mode_timers_seconds') from public.games where slug = 'wordsmith')::text <> '[180, 480, 180, 240, 180, 240]' then
    raise exception 'FAIL: mode timers must total 25 minutes with Wordle at 8 minutes.';
  end if;

  if public.wordsmith_tournament_points(1050) <> 80
     or public.wordsmith_tournament_points(900) <> 69
     or public.wordsmith_tournament_points(750) <> 58
     or public.wordsmith_tournament_points(525) <> 40
     or public.wordsmith_tournament_points(262) <> 20
     or public.wordsmith_tournament_points(0) <> 0 then
    raise exception 'FAIL: CEILING tournament conversion does not match the brief examples.';
  end if;

  if exists (select 1 from pg_proc where proname = 'wordsmith_finish_mode') then
    raise exception 'FAIL: no early-finish RPC may exist.';
  end if;

  if (select count(*) from public.wordsmith_guesses) <> 0
     and exists (select 1 from information_schema.columns
                 where table_schema = 'public' and table_name = 'wordsmith_answers' and column_name = 'guess_log') then
    raise exception 'FAIL: legacy guess_log column must not remain.';
  end if;

  if exists (select 1 from information_schema.columns
             where table_schema = 'public' and table_name = 'wordsmith_guesses' and column_name = 'guess_number'
               and (is_nullable <> 'NO' or data_type <> 'smallint')) then
    raise exception 'FAIL: wordsmith_guesses.guess_number must be NOT NULL smallint.';
  end if;

  if exists (select 1 from information_schema.tables
             where table_schema = 'public' and table_name like 'wordsmith_%'
               and table_name not in (
                 'wordsmith_questions','wordsmith_guess_words','wordsmith_attempts',
                 'wordsmith_mode_runs','wordsmith_answers','wordsmith_guesses')
               and not (table_type = 'BASE TABLE')) then
    raise exception 'FAIL: unexpected Wordsmith table.';
  end if;

  select has_table_privilege('anon', 'public.wordsmith_answers', 'SELECT')
      or has_table_privilege('authenticated', 'public.wordsmith_guesses', 'INSERT')
      into v_grant;
  if coalesce(v_grant, false) then
    raise exception 'FAIL: browser roles must not have direct table access.';
  end if;

  if (select count(*) from public.wordsmith_questions) <> 30
     or (select sum(points) from public.wordsmith_questions) <> 1050 then
    raise exception 'FAIL: question bank integrity broken.';
  end if;

  if exists (select 1 from pg_proc p
             join pg_namespace n on n.oid = p.pronamespace
             where n.nspname = 'public'
               and p.proname in ('wordsmith_start','wordsmith_get_state','wordsmith_submit_answer','wordsmith_use_hint','wordsmith_submit_guess')
               and not p.prosecdef) then
    raise exception 'FAIL: all player RPCs must be SECURITY DEFINER.';
  end if;
end $$;

-- Manual end-to-end checks (run in a scratch session/transaction with a test player):
--  1. wordsmith_start() creates one attempt; calling again returns the same attempt.
--  2. wordsmith_get_state() never returns answers or alternatives.
--  3. Submit answers for mode 1; points reflect hint deductions (20-5=15, 35-8=27, 65-16=49).
--  4. Duplicate wordsmith_submit_answer on the same question is ignored (primary key).
--  5. wordsmith_use_hint twice on one question deducts only once.
--  6. Wordle accepts up to 6 distinct guesses in wordsmith_guesses, rejects non-list words and a 7th guess.
--  7. After each mode's expires_at, wordsmith_get_state() advances automatically with no extra time.
--  8. Final state writes exactly one verified public.submissions row and one public.scores row = CEILING(internal*80/1050).
--  9. A second player cannot read or mutate the first player's attempt (auth.uid() enforcement).

rollback;
