import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { GAME, MODES, MODE_TIMERS_SECONDS, HINT_POLICY } from "../config/wordsmith.config.js";
import questionBank from "../config/questions.json" with { type: "json" };

const questions = questionBank.questions;
import { wordleFeedback, tournamentPoints, questionPoints } from "../src/utils/scoring.js";
import { DIFFICULTY_POINTS } from "../config/wordsmith.config.js";

const sql = readFileSync(new URL("../database/migrations/017_wordsmith.sql", import.meta.url), "utf8");

test("mode timers total 25 minutes with Wordle at 8 minutes", () => {
  assert.equal(MODES.length, 6);
  assert.equal(MODE_TIMERS_SECONDS.length, 6);
  assert.deepEqual(MODE_TIMERS_SECONDS, [180, 480, 180, 240, 180, 240]);
  assert.equal(MODE_TIMERS_SECONDS.reduce((a, b) => a + b, 0), 1500);
  assert.equal(GAME.maxInternalScore, 1050);
  assert.equal(GAME.maxTournamentScore, 80);
  assert.equal(HINT_POLICY.deductionPercent, 25);
});

test("question bank has 30 tasks, 5 per mode, correct difficulty/points mix", () => {
  assert.equal(questions.length, 30);
  for (let mode = 1; mode <= 6; mode++) {
    const tasks = questions.filter(q => q.mode === mode);
    assert.equal(tasks.length, 5, `mode ${mode} must have 5 tasks`);
    assert.deepEqual(tasks.map(t => t.position).sort(), [1, 2, 3, 4, 5]);
    assert.equal(tasks.filter(t => t.difficulty === "easy").length, 2);
    assert.equal(tasks.filter(t => t.difficulty === "medium").length, 2);
    assert.equal(tasks.filter(t => t.difficulty === "hard").length, 1);
    for (const t of tasks) {
      assert.ok(t.prompt && t.answer && t.hint);
    }
  }
  assert.equal(questions.reduce((s, q) => s + DIFFICULTY_POINTS[q.difficulty].points, 0), 1050);
});

test("Wordle answers are 5-letter lowercase words present in the guess-word dictionary", () => {
  const wordle = questions.filter(q => q.mode === 2);
  assert.equal(wordle.length, 5);
  for (const t of wordle) {
    assert.match(t.answer, /^[a-z]{5}$/);
    assert.ok(sql.includes(`'${t.answer}'`), `answer ${t.answer} must be seeded in wordsmith_guess_words`);
    assert.deepEqual(wordleFeedback(t.answer, t.answer), Array(5).fill("correct"));
  }
});

test("every internal score maps to a tournament score in [1,80] when positive", () => {
  for (let internal = 1; internal <= 1050; internal += 7) {
    const pts = tournamentPoints(internal);
    assert.ok(Number.isInteger(pts) && pts >= 1 && pts <= 80);
  }
  assert.equal(tournamentPoints(262), Math.ceil((262 * 80) / 1050));
});
