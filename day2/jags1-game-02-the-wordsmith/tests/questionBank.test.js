import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "fs";
import { resolve, dirname } from "path";
import { fileURLToPath } from "url";

const here = dirname(fileURLToPath(import.meta.url));
const bank = JSON.parse(readFileSync(resolve(here, "../config/questions.json"), "utf8"));

test("question bank has 30 tasks, 5 per mode", () => {
  assert.equal(bank.questions.length, 30);
  for (let mode = 1; mode <= 6; mode++) {
    assert.equal(bank.questions.filter(q => q.mode === mode).length, 5);
  }
});

test("difficulty mix is 2 easy, 2 medium, 1 hard per mode", () => {
  for (let mode = 1; mode <= 6; mode++) {
    const rows = bank.questions.filter(q => q.mode === mode);
    assert.equal(rows.filter(q => q.difficulty === "easy").length, 2);
    assert.equal(rows.filter(q => q.difficulty === "medium").length, 2);
    assert.equal(rows.filter(q => q.difficulty === "hard").length, 1);
  }
});

test("internal score distribution totals 1050", () => {
  const total = bank.questions.reduce((sum, q) => sum + bank.difficultyPoints[q.difficulty].points, 0);
  assert.equal(total, 1050);
});

test("Wordle answers are five letters and seed SQL contains all answers", () => {
  const sql = readFileSync(resolve(here, "../database/migrations/017_wordsmith.sql"), "utf8");
  for (const q of bank.questions.filter(q => q.mode === 2)) {
    assert.match(q.answer, /^[a-z]{5}$/);
    assert.ok(sql.includes(`('${q.answer}')`), `missing guess word: ${q.answer}`);
  }
});
