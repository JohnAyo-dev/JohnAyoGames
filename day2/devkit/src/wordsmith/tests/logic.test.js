import { test } from "node:test";
import assert from "node:assert/strict";
import { formatTime, sumPoints, pickDefaultTask, MODE_TIMERS_SECONDS } from "../logic/format.js";
import { letterStatuses, KEY_ROWS } from "../logic/keyboard.js";

test("formatTime shows mm:ss and never goes negative", () => {
  assert.equal(formatTime(0), "00:00");
  assert.equal(formatTime(65.9), "01:05");
  assert.equal(formatTime(-4), "00:00");
  assert.equal(formatTime(180), "03:00");
});

test("mode timers total 25 minutes as approved", () => {
  assert.equal(MODE_TIMERS_SECONDS.reduce((a, b) => a + b, 0), 1500);
});

test("sumPoints adds mode points, treating missing values as zero", () => {
  assert.equal(sumPoints([{ points: 47 }, { points: 20 }, {}]), 67);
  assert.equal(sumPoints([]), 0);
});

test("pickDefaultTask chooses the first open task", () => {
  const qs = [{ question_id: "a", closed: true }, { question_id: "b", closed: false }];
  assert.equal(pickDefaultTask(qs).question_id, "b");
  assert.equal(pickDefaultTask([]), null);
});

test("letterStatuses keeps the strongest status for each letter", () => {
  const guesses = [
    { guess: "crane", feedback: ["absent", "absent", "present", "absent", "absent"] },
    { guess: "label", feedback: ["correct", "present", "absent", "absent", "present"] },
  ];
  const s = letterStatuses(guesses);
  assert.equal(s.c, "absent");
  assert.equal(s.r, "absent");
  assert.equal(s.l, "correct");
  assert.equal(s.a, "present");
  assert.equal(s.b, "absent");
});

test("letterStatuses never downgrades a correct letter", () => {
  const s = letterStatuses([
    { guess: "music", feedback: ["correct", "absent", "absent", "absent", "absent"] },
    { guess: "mouse", feedback: ["present", "absent", "absent", "absent", "absent"] },
  ]);
  assert.equal(s.m, "correct");
});

test("on-screen keyboard has all 26 letters and the two action keys", () => {
  const keys = KEY_ROWS.flat();
  assert.equal(keys.filter((k) => k.length === 1).length, 26);
  assert.ok(keys.includes("ENTER") && keys.includes("BACK"));
});
