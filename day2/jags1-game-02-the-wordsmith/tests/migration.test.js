import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const sql = readFileSync(new URL("../database/migrations/017_wordsmith.sql", import.meta.url), "utf8");

const timerMatch = sql.match(/"mode_timers_seconds":\[([0-9,]+)\]/);
const configMatch = sql.match(/'(\{"mode_timers_seconds"[^\n]*?)'::jsonb/);

test("migration registers the published game with 25-minute timers and Wordle at 8 minutes", () => {
  assert.ok(timerMatch, "timer config must exist");
  assert.deepEqual(timerMatch[1].split(",").map(Number), [180, 480, 180, 240, 180, 240]);
  assert.equal([180, 480, 180, 240, 180, 240].reduce((a, b) => a + b, 0), 1500);
  assert.ok(configMatch);
  const config = JSON.parse(configMatch[1]);
  assert.equal(config.hint_percent, 25);
  assert.equal(config.tasks_per_mode, 5);
  assert.equal(config.internal_max, 1050);
  assert.equal(config.tournament_max, 80);
  assert.equal(config.wordle_max_guesses, 6);
  assert.match(sql, /2, 'published', 80/);
});

test("migration uses CEILING for tournament points and no early-finish RPC", () => {
  assert.match(sql, /ceil\(\(greatest\(p_internal, 0\)::numeric \* 80\) \/ 1050\)::integer/);
  assert.doesNotMatch(sql, /wordsmith_finish_mode/);
});

test("Wordle guesses use a dedicated table with per-puzzle guess number", () => {
  assert.match(sql, /create table if not exists public\.wordsmith_guesses/);
  assert.match(sql, /guess_number smallint not null check \(guess_number between 1 and 6\)/);
  assert.match(sql, /primary key \(attempt_id, question_id, guess_number\)/);
  assert.match(sql, /insert into public\.wordsmith_guesses/);
  assert.doesNotMatch(sql, /guess_log/);
});

test("all Wordsmith tables enforce RLS and browser roles have no direct grants", () => {
  for (const table of ["wordsmith_questions", "wordsmith_guess_words", "wordsmith_attempts", "wordsmith_mode_runs", "wordsmith_answers", "wordsmith_guesses"]) {
    assert.match(sql, new RegExp(`alter table public\\.${table} enable row level security`));
  }
  assert.match(sql, /revoke all on public\.wordsmith_questions[\s\S]*from public, anon, authenticated/);
  for (const fn of ["wordsmith_start", "wordsmith_get_state", "wordsmith_submit_answer", "wordsmith_use_hint", "wordsmith_submit_guess"]) {
    assert.match(sql, new RegExp(`grant execute on function public\\.${fn}\\([^)]*\\) to authenticated`));
  }
  assert.doesNotMatch(sql, /grant execute on function public\._wordsmith/);
});

test("migration does not alter existing scores, leaderboard, or admin functions", () => {
  assert.doesNotMatch(sql, /alter table public\.scores/);
  assert.doesNotMatch(sql, /create or replace view public\.leaderboard/);
  assert.doesNotMatch(sql, /create or replace function public\.admin_/);
  assert.match(sql, /insert into public\.scores \(game_id, player_id, points, verified_at, notes\)/);
});

test("migration includes safety checks for 30 tasks and 1050 internal points", () => {
  assert.match(sql, /if \(select count\(\*\) from public\.wordsmith_questions\) <> 30 then/);
  assert.match(sql, /if \(select sum\(points\) from public\.wordsmith_questions\) <> 1050 then/);
});
