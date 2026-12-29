import { test } from "node:test";
import assert from "node:assert/strict";
import { createMockAdapter } from "../adapters/mockAdapter.js";
import { TASKS } from "../dev/mockBank.js";

// Fake clock so expiry can be tested without waiting.
function setup() {
  let now = 1_000_000;
  const clock = () => now;
  const advance = (ms) => { now += ms; };
  return { adapter: createMockAdapter({ clock, latencyMs: 0 }), advance };
}
const task = (mode, pos) => TASKS.find((t) => t.mode === mode && t.position === pos);
const idOf = (mode, pos) => task(mode, pos).id;

test("start shows mode 1 with five tasks and never includes answers", async () => {
  const { adapter } = setup();
  const s = await adapter.start();
  assert.equal(s.status, "in_progress");
  assert.equal(s.current_mode, 1);
  assert.equal(s.questions.length, 5);
  const json = JSON.stringify(s);
  assert.ok(!json.includes('"answer"'), "answer key must not appear in state");
  assert.ok(!json.includes('"alternatives"'), "alternatives must not appear in state");
  for (const t of TASKS) {
    if (t.mode === 1) assert.ok(!json.includes(`"${t.answer}"`), `answer ${t.answer} leaked`);
  }
});

test("a second start resumes the same attempt", async () => {
  const { adapter } = setup();
  const a = await adapter.start();
  const b = await adapter.start();
  assert.equal(a.questions[0].question_id, b.questions[0].question_id);
});

test("typed answers: correct scores, wrong scores zero, duplicates are refused", async () => {
  const { adapter } = setup();
  await adapter.start();
  const ok = await adapter.submitAnswer(idOf(1, 1), "  Rabbit ");
  assert.deepEqual(ok, { correct: true, points_awarded: 20 });
  await assert.rejects(adapter.submitAnswer(idOf(1, 1), "window"), /already been answered/);
  const wrong = await adapter.submitAnswer(idOf(1, 2), "door");
  assert.equal(wrong.points_awarded, 0);
});

test("hints reduce the points for that task only when the answer is correct", async () => {
  const { adapter } = setup();
  await adapter.start();
  const hint = await adapter.useHint(idOf(1, 3));
  assert.equal(hint.deduction, 8);
  const r = await adapter.submitAnswer(idOf(1, 3), "elephant");
  assert.equal(r.points_awarded, 27);
});

test("typed answers are refused for Wordle and guesses are refused for other modes", async () => {
  const { adapter } = setup();
  await adapter.start();
  await assert.rejects(adapter.submitGuess(idOf(1, 1), "crane"), /not in your current mode|does not take/);
  await adapter.finishMode();
  await assert.rejects(adapter.submitAnswer(idOf(2, 1), "music"), /take guesses/);
  await assert.rejects(adapter.submitGuess(idOf(2, 1), "zz"), /five letters/);
  await assert.rejects(adapter.submitGuess(idOf(2, 1), "zzzzq"), /allowed list/);
});

test("Wordle gives feedback, solving scores, and six wrong guesses close the puzzle", async () => {
  const { adapter } = setup();
  await adapter.start();
  await adapter.finishMode();
  const g = await adapter.submitGuess(idOf(2, 1), "crane");
  assert.equal(g.feedback.length, 5);
  assert.equal(g.guesses_remaining, 5);
  const solved = await adapter.submitGuess(idOf(2, 1), "music");
  assert.equal(solved.solved, true);
  assert.equal(solved.points_awarded, 20);
  for (const w of ["crane", "slate", "trace", "brick", "frond", "plank"]) {
    await adapter.submitGuess(idOf(2, 2), w);
  }
  const s = await adapter.getState();
  const q2 = s.questions.find((q) => q.position === 2);
  assert.equal(q2.closed, true);
  assert.equal(q2.points_awarded, 0);
});

test("a mode expires by clock, unanswered tasks score zero and the next mode starts", async () => {
  const { adapter, advance } = setup();
  await adapter.start();
  advance(181_000);
  const s = await adapter.getState();
  assert.equal(s.current_mode, 2);
  assert.equal(s.questions.length, 5);
  assert.equal(s.modes.find((m) => m.mode === 1).points, 0);
});

test("finishing a mode early unlocks the next one", async () => {
  const { adapter } = setup();
  await adapter.start();
  const s = await adapter.finishMode();
  assert.equal(s.current_mode, 2);
  assert.equal(s.modes[0].status, "finished");
  assert.equal(s.modes[1].status, "active");
  assert.equal(s.modes[2].status, "locked");
});

test("a perfect run scores 1050 internal and exactly 80 tournament", async () => {
  const { adapter } = setup();
  await adapter.start();
  for (let mode = 1; mode <= 6; mode++) {
    const s = await adapter.getState();
    for (const q of s.questions) {
      const t = TASKS.find((x) => x.id === q.question_id);
      if (mode === 2) {
        const g = await adapter.submitGuess(q.question_id, t.answer);
        assert.equal(g.solved, true);
      } else {
        const r = await adapter.submitAnswer(q.question_id, t.answer);
        assert.equal(r.correct, true, `${t.answer} should be correct`);
      }
    }
    await adapter.finishMode();
  }
  const done = await adapter.getState();
  assert.equal(done.status, "completed");
  assert.equal(done.internal_score, 1050);
  assert.equal(done.tournament_score, 80);
  assert.equal(done.correct, 30);
  assert.equal(done.hints_used, 0);
});

test("expired modes cascade to completion without granting extra time", async () => {
  const { adapter, advance } = setup();
  await adapter.start();
  advance(60 * 60 * 1000);
  const s = await adapter.getState();
  assert.equal(s.status, "completed");
  assert.equal(s.unanswered, 30);
  assert.equal(s.internal_score, 0);
});

test("a finished attempt rejects further answers", async () => {
  const { adapter, advance } = setup();
  await adapter.start();
  advance(60 * 60 * 1000);
  await adapter.getState();
  await assert.rejects(adapter.submitAnswer(idOf(1, 1), "rabbit"), /complete/);
});
