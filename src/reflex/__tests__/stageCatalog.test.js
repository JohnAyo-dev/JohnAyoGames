import test from "node:test";
import assert from "node:assert/strict";
import { REFLEX_STAGES, STAGE_CONFIG } from "../stageCatalog.js";

test("REFLEX stage catalog preserves all six sequence positions and identities", () => {
  assert.deepEqual(REFLEX_STAGES.map(stage => stage.stage), [1, 2, 3, 4, 5, 6]);
  assert.deepEqual(REFLEX_STAGES.map(stage => stage.name), ["Quick Trigger", "Colour Rush", "Rapid Fire", "Target Hunt", "Flash Memory", "Dodge"]);
});

test("Colour Rush has exact three, four, and six choice tiers", () => {
  assert.equal(STAGE_CONFIG[2].rounds, 24);
  assert.deepEqual([1, 8, 9, 16, 17, 24].map(STAGE_CONFIG[2].choices), [3, 3, 4, 4, 6, 6]);
});

test("Rapid Fire has thirty decisions and balanced target/decoy counts", () => {
  assert.equal(STAGE_CONFIG[3].rounds, 30);
  assert.equal(STAGE_CONFIG[3].targets, 15);
  assert.equal(STAGE_CONFIG[3].decoys, 15);
  assert.equal(STAGE_CONFIG[3].groups, 3);
});

test("Target Hunt grid tiers are 3x3, 4x4, and 5x5", () => {
  assert.equal(STAGE_CONFIG[4].rounds, 18);
  assert.deepEqual([1, 6, 7, 12, 13, 18].map(STAGE_CONFIG[4].grid), [3, 3, 4, 4, 5, 5]);
});

test("Flash Memory sequence lengths and presentation intervals match the approved design", () => {
  assert.deepEqual(STAGE_CONFIG[5].lengths, [3, 4, 4, 5, 5, 6, 6, 7, 7, 8]);
  assert.equal(STAGE_CONFIG[5].symbolMs, 800);
  assert.equal(STAGE_CONFIG[5].blankMs, 300);
  assert.equal(STAGE_CONFIG[5].symbols.length, 4);
});

test("Dodge course and lane progression match the approved design", () => {
  assert.equal(STAGE_CONFIG[6].rounds, 18);
  assert.deepEqual([1, 6, 7, 12, 13, 18].map(STAGE_CONFIG[6].beats), [2, 2, 3, 3, 4, 4]);
  assert.equal(STAGE_CONFIG[6].lanes, 4);
});
