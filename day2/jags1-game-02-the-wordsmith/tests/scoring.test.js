import test from "node:test";
import assert from "node:assert/strict";
import { tournamentPoints, performancePercent, questionPoints, wordleFeedback } from "../src/utils/scoring.js";

test("tournament score uses CEILING and matches all brief examples", () => {
  assert.equal(tournamentPoints(1050), 80);
  assert.equal(tournamentPoints(900), 69);
  assert.equal(tournamentPoints(750), 58);
  assert.equal(tournamentPoints(525), 40);
  assert.equal(tournamentPoints(262), 20);
  assert.equal(tournamentPoints(0), 0);
});

test("tournament score always rounds up (ceiling) for any positive score", () => {
  assert.equal(tournamentPoints(1), 1);
  assert.equal(tournamentPoints(14), 2);
  assert.equal(tournamentPoints(15), 2);
  assert.equal(tournamentPoints(751), 58);
  assert.equal(tournamentPoints(1049), 80);
});

test("tournament score clamps input and never exceeds 80", () => {
  assert.equal(tournamentPoints(-50), 0);
  assert.equal(tournamentPoints(999999), 80);
  assert.equal(tournamentPoints("900"), 69);
  assert.equal(tournamentPoints(null), 0);
});

test("performance percent is rounded to one decimal", () => {
  assert.equal(performancePercent(1050), 100);
  assert.equal(performancePercent(525), 50);
  assert.equal(performancePercent(0), 0);
});

test("question points apply hint deduction and never go negative", () => {
  assert.equal(questionPoints("easy"), 20);
  assert.equal(questionPoints("easy", true), 15);
  assert.equal(questionPoints("medium"), 35);
  assert.equal(questionPoints("medium", true), 27);
  assert.equal(questionPoints("hard"), 65);
  assert.equal(questionPoints("hard", true), 49);
  assert.equal(questionPoints("unknown"), 0);
});

test("wordle feedback handles duplicate letters", () => {
  assert.deepEqual(wordleFeedback("crane", "crane"), ["correct", "correct", "correct", "correct", "correct"]);
  assert.deepEqual(wordleFeedback("sassy", "cigar"), ["absent", "present", "absent", "absent", "absent"]);
  assert.deepEqual(wordleFeedback("allee", "apple"), ["correct", "present", "absent", "absent", "correct"]);
});
