import test from "node:test";
import assert from "node:assert/strict";
import {
  S1_DEFAULT_CONFIG as CFG,
  scoreForTime,
  medianOf,
  canonicalizeEvents,
  classifyQuickTrigger,
  classifyClientEvents
} from "../logic/s1Rules.js";

function makeLog({ foreperiods = [1200, 1500, 1800, 2100, 2400, 1600, 1900, 2200], reactionMs = 250, startT = 0 } = {}) {
  const arms = {};
  const events = [];
  let seq = 0;
  let t = startT;
  const push = (type, extra = {}, tOverride) => {
    seq += 1;
    events.push({ id: `e${seq}`, seq, type, t: tOverride !== undefined ? tOverride : t, ...extra });
  };

  for (let i = 0; i < foreperiods.length; i++) {
    arms[i + 1] = foreperiods[i];
    push("arm", { round: i + 1, arm_seq: i + 1 });
    const armT = t;
    t += foreperiods[i];
    push("signal", { round: i + 1, arm_seq: i + 1 });
    t += reactionMs;
    push("tap", { trusted: true, button: 0 });
    t += CFG.inter_round_cooldown_ms;
  }
  return { arms, events, lastArmT: startT };
}

test("scoreForTime matches piecewise linear formula and boundaries", () => {
  assert.equal(scoreForTime(null, 1500, 6000), null);
  assert.equal(scoreForTime(1000, 1500, 6000), 100);
  assert.equal(scoreForTime(1500, 1500, 6000), 100);
  assert.equal(scoreForTime(3750, 1500, 6000), 50);
  assert.equal(scoreForTime(5999, 1500, 6000), 0.02);
  assert.equal(scoreForTime(6000, 1500, 6000), 0);
  assert.equal(scoreForTime(9000, 1500, 6000), 0);
  assert.throws(() => scoreForTime(100, 0, 500), /invalid/i);
  assert.throws(() => scoreForTime(100, 500, 500), /invalid/i);
  assert.throws(() => scoreForTime(100, 600, 500), /invalid/i);
});

test("scoreForTime exact half-up rounding matches numeric(5,2) rounding cases", () => {
  // B=0 not allowed; B=1, C=9 -> span 8ms. T=2 -> 100*7/8 = 87.5
  assert.equal(scoreForTime(2, 1, 9), 87.5);
  // T=3 -> 100*6/8 = 75
  assert.equal(scoreForTime(3, 1, 9), 75);
  // span 7ms: B=1, C=8, T=4 -> 100*4/7 = 57.142857... -> 57.14
  assert.equal(scoreForTime(4, 1, 8), 57.14);
  // exact half-tie: B=1000, C=9000, T=4990 -> 100*4010/8000 = 50.125 -> rounds half-up to 50.13
  assert.equal(scoreForTime(4990, 1000, 9000), 50.13);
  assert.equal(scoreForTime(5010, 1000, 9000), 49.88);
});

test("medianOf handles odd, even, empty", () => {
  assert.equal(medianOf([]), null);
  assert.equal(medianOf([300, 100, 200]), 200);
  assert.equal(medianOf([100, 200, 300, 400]), 250);
  assert.equal(medianOf([100, 201]), 150.5);
});

test("clean 8-signal run completes with zero penalties", () => {
  const { arms, events } = makeLog({ reactionMs: 230 });
  const r = classifyQuickTrigger(canonicalizeEvents(events).events, arms, CFG);
  assert.equal(r.valid, true);
  assert.equal(r.complete, true);
  assert.equal(r.mistakes, 0);
  assert.equal(r.penalty_total_ms, 0);
  assert.equal(r.valid_taps, 8);
  assert.equal(r.adjusted_completion_ms, r.raw_completion_ms);
  assert.equal(r.phase, "done");
  assert.deepEqual(r.flags, []);
  assert.equal(r.inactivity_warning, false);
  // raw time excludes cooldown after last tap but includes all cooldowns between taps and T0->signal8
  const firstArmT = events[0].t;
  const eighthTapT = events.findLast(e => e.type === "tap").t;
  assert.equal(r.raw_completion_ms, eighthTapT - firstArmT);
});

test("foreperiod bounds [1000, 3000] are accepted and spacing tolerance +/-30ms holds", () => {
  const fps = [1000, 3000, 1015, 2985, 1230, 2760, 1050, 2950];
  const { arms, events } = makeLog({ foreperiods: fps, reactionMs: 210 });
  // perturb one signal by exactly -30ms (boundary of tolerance)
  const sigIdx = events.findIndex(e => e.type === "signal");
  events[sigIdx].t -= 30;
  // shift subsequent events? Keep non-decreasing (subsequent is signal+210 so fine)
  const r = classifyQuickTrigger(canonicalizeEvents(events).events, arms, CFG);
  assert.equal(r.valid, true);
  assert.equal(r.complete, true);

  events[sigIdx].t -= 1; // now -31ms
  const r2 = classifyClientEvents(events, arms, CFG);
  assert.equal(r2.valid, false);
  assert.equal(r2.error, "signal_spacing_violation");
});

test("signal events are never client-trusted when arm_seq was not issued by server", () => {
  const { arms, events } = makeLog();
  const badArm = { id: "x1", seq: 1, type: "arm", t: 0, round: 1, arm_seq: 99 };
  const r = classifyClientEvents([badArm], arms, CFG);
  assert.equal(r.valid, false);
  assert.equal(r.error, "unknown_arm_seq");
});

test("false start adds mistake, lockout 600ms, and penalty is 2000ms per mistake on adjusted time", () => {
  const arms = {};
  const events = [];
  let seq = 0;
  const add = (type, t, extra = {}) => events.push({ id: `e${++seq}`, seq, type, t, ...extra });
  arms[1] = 1200; arms[2] = 1200; arms[3] = 1200; arms[4] = 1200;
  arms[5] = 1200; arms[6] = 1200; arms[7] = 1200; arms[8] = 1200; arms[9] = 1200;

  add("arm", 1000, { round: 1, arm_seq: 1 });
  add("tap", 1200, { trusted: true, button: 0 }); // false start #1 (200ms into foreperiod)
  // tap during lockout (600ms): ignored, no extra mistake
  add("tap", 1500, { trusted: true, button: 0 });
  // re-arm too early (lockout ends 1800, tol 30 -> before 1770 is invalid)
  add("arm", 1769, { round: 1, arm_seq: 2 });
  const early = classifyClientEvents(events, arms, CFG);
  assert.equal(early.valid, false);
  assert.equal(early.error, "early_rearm_after_lockout");
  events.pop(); // remove deliberately early arm from log

  // re-arm at 1770 (within 30ms tolerance of 1800) is allowed
  add("arm", 1770, { round: 1, arm_seq: 2 });
  add("signal", 1770 + 1200, { round: 1, arm_seq: 2 }); // gap exact 1200
  add("tap", 1770 + 1200 + 220, { trusted: true, button: 0 }); // valid round 1

  const mid = classifyClientEvents(events, arms, CFG);
  assert.equal(mid.valid, true);
  assert.equal(mid.mistakes, 1);
  assert.equal(mid.valid_taps, 1);
  assert.equal(mid.ignored_taps, 1); // lockout tap
  assert.equal(mid.expected_round, 2);

  // Finish remaining 7 rounds
  let t = 1770 + 1200 + 220;
  for (let round = 2; round <= 8; round++) {
    t += CFG.inter_round_cooldown_ms;
    const aseq = round + 1; // arm_seq strictly increasing (2 already used for round 1)
    add("arm", t, { round, arm_seq: aseq });
    t += 1200;
    add("signal", t, { round, arm_seq: aseq });
    t += 220;
    add("tap", t, { trusted: true, button: 0 });
  }

  const fin = classifyClientEvents(events, arms, CFG);
  assert.equal(fin.valid, true);
  assert.equal(fin.complete, true);
  assert.equal(fin.mistakes, 1);
  assert.equal(fin.penalty_total_ms, 2000);
  assert.equal(fin.adjusted_completion_ms, fin.raw_completion_ms + 2000);
  // t0 must remain first arm at t=1000 even though round 1 re-armed at 1770
  assert.equal(fin.t0, 1000);
  assert.equal(fin.raw_completion_ms, t - 1000);
});

test("early re-arm after cooldown beyond tolerance is rejected", () => {
  const { arms, events } = makeLog({ foreperiods: [1200], reactionMs: 200 });
  // makeLog generated 1 round: arm at 0, signal at 1200, tap at 1400 (cooldown_until = 1650)
  events.push({ id: "arm2", seq: 99, type: "arm", t: 1650 - 31, round: 2, arm_seq: 2 });
  arms[2] = 1200;
  const r = classifyClientEvents(events, arms, CFG);
  assert.equal(r.valid, false);
  assert.equal(r.error, "early_rearm_after_cooldown");
});

test("untrusted and non-primary-button taps are ignored and do not reset visible idle timer", () => {
  const events = [
    { id: "a1", seq: 1, type: "arm", t: 0, round: 1, arm_seq: 1 },
    { id: "h1", seq: 2, type: "heartbeat", t: 46000 },
    { id: "t1", seq: 3, type: "tap", t: 46500, trusted: false, button: 0 },
    { id: "t2", seq: 4, type: "tap", t: 47000, trusted: true, button: 2 }
  ];
  const r = classifyQuickTrigger(events, { 1: 2000 }, CFG);
  assert.equal(r.valid, true);
  assert.equal(r.complete, false);
  assert.equal(r.mistakes, 0);
  assert.equal(r.ignored_taps, 2);
  assert.equal(r.inactivity_warning, true);
  assert.equal(r.failure_reason, null);
});

test("45s visible inactivity warning, 60s failure, and 60s+epsilon failure threshold", () => {
  const base = { 1: 2000 };
  const warnOnly = classifyQuickTrigger([
    { id: "a", seq: 1, type: "arm", t: 100, round: 1, arm_seq: 1 },
    { id: "h", seq: 2, type: "heartbeat", t: 100 + 45000 }
  ], base, CFG);
  assert.equal(warnOnly.inactivity_warning, true);
  assert.equal(warnOnly.failure_reason, null);

  const at60 = classifyQuickTrigger([
    { id: "a", seq: 1, type: "arm", t: 100, round: 1, arm_seq: 1 },
    { id: "h", seq: 2, type: "heartbeat", t: 100 + 60000 }
  ], base, CFG);
  assert.equal(at60.inactivity_warning, true);
  assert.equal(at60.failure_reason, null); // strictly greater than 60000 fails

  const over60 = classifyQuickTrigger([
    { id: "a", seq: 1, type: "arm", t: 100, round: 1, arm_seq: 1 },
    { id: "h", seq: 2, type: "heartbeat", t: 100 + 60001 }
  ], base, CFG);
  assert.equal(over60.valid, true);
  assert.equal(over60.failure_reason, "inactivity_timeout");
  assert.equal(over60.complete, false);
});

test("hidden tab time is excluded from visible idle and heartbeats do not reset idle", () => {
  const r = classifyQuickTrigger([
    { id: "a", seq: 1, type: "arm", t: 0, round: 1, arm_seq: 1 },
    { id: "v1", seq: 2, type: "visibility", t: 1000, hidden: true },
    { id: "v2", seq: 3, type: "visibility", t: 1200000, hidden: false }, // 20 min hidden -> 0 idle added
    { id: "h1", seq: 4, type: "heartbeat", t: 1200000 + 59000 }, // 59s more visible idle -> 60,000ms total
    { id: "h2", seq: 5, type: "heartbeat", t: 1200000 + 59000 } // same timestamp, heartbeat adds 0 -> still 60,000ms
  ], { 1: 2000 }, CFG);
  assert.equal(r.visible_idle_ms, 60000);
  assert.equal(r.inactivity_warning, true);
  assert.equal(r.failure_reason, null);
});

test("30-minute wall limit applies even while hidden", () => {
  const wallFail = classifyQuickTrigger([
    { id: "a", seq: 1, type: "arm", t: 0, round: 1, arm_seq: 1 },
    { id: "v1", seq: 2, type: "visibility", t: 0, hidden: true },
    { id: "v2", seq: 3, type: "visibility", t: 1800001, hidden: false }
  ], { 1: 2000 }, CFG);
  assert.equal(wallFail.valid, true);
  assert.equal(wallFail.failure_reason, "wall_time_exceeded");
  assert.equal(wallFail.failure_reason === "inactivity_timeout", false);

  const atLimit = classifyQuickTrigger([
    { id: "a", seq: 1, type: "arm", t: 0, round: 1, arm_seq: 1 },
    { id: "v1", seq: 2, type: "visibility", t: 0, hidden: true },
    { id: "v2", seq: 3, type: "visibility", t: 1800000, hidden: false }
  ], { 1: 2000 }, CFG);
  assert.equal(atLimit.failure_reason, null);
});

test("resume re-arms same unfinished round with new arm_seq and preserves mistakes and T0", () => {
  const events = [
    { id: "a1", seq: 1, type: "arm", t: 1000, round: 1, arm_seq: 1 },
    { id: "tap1", seq: 2, type: "tap", t: 1200, trusted: true, button: 0 }, // false start -> mistake 1
    { id: "v1", seq: 3, type: "visibility", t: 1500, hidden: true },
    { id: "v2", seq: 4, type: "visibility", t: 50000, hidden: false },
    { id: "r1", seq: 5, type: "resume", t: 50010 }
  ];
  // resume immediately re-arming inside lockout (lockout_until = 1800, tol 30 -> before 1770) must fail
  const tooEarly = classifyQuickTrigger([
    ...events,
    { id: "a2", seq: 6, type: "arm", t: 50010, round: 1, arm_seq: 2 }
  ], { 1: 2000, 2: 2000 }, CFG);
  assert.equal(tooEarly.valid, true); // 50010 > 1800, lockout long expired on t axis

  // Now test resume DURING lockout (t=1250, lockout until 1800)
  const duringLockout = [
    { id: "a1", seq: 1, type: "arm", t: 1000, round: 1, arm_seq: 1 },
    { id: "tap1", seq: 2, type: "tap", t: 1200, trusted: true, button: 0 },
    { id: "r1", seq: 3, type: "resume", t: 1250 },
    { id: "a2", seq: 4, type: "arm", t: 1300, round: 1, arm_seq: 2 }
  ];
  const blockedRearm = classifyQuickTrigger(duringLockout, { 1: 2000, 2: 2000 }, CFG);
  assert.equal(blockedRearm.valid, false);
  assert.equal(blockedRearm.error, "early_rearm_after_lockout");

  // After 1770 it works and preserves mistake and T0
  duringLockout[3].t = 1780;
  duringLockout.push({ id: "s2", seq: 5, type: "signal", t: 1780 + 2000, round: 1, arm_seq: 2 });
  duringLockout.push({ id: "t2", seq: 6, type: "tap", t: 1780 + 2000 + 250, trusted: true, button: 0 });
  const ok = classifyQuickTrigger(duringLockout, { 1: 2000, 2: 2000 }, CFG);
  assert.equal(ok.valid, true);
  assert.equal(ok.t0, 1000);
  assert.equal(ok.mistakes, 1);
  assert.equal(ok.valid_taps, 1);
  assert.equal(ok.expected_round, 2);
});

test("multi-finger bounce within 80ms never swallows a valid signal tap", () => {
  // Taps during cooldown are ignored and do not poison bounce filter
  const arms = { 1: 1000, 2: 1000 };
  const events = [
    { id: "a1", seq: 1, type: "arm", t: 0, round: 1, arm_seq: 1 },
    { id: "s1", seq: 2, type: "signal", t: 1000, round: 1, arm_seq: 1 },
    { id: "t1", seq: 3, type: "tap", t: 1200, trusted: true, button: 0 }, // valid #1
    { id: "t2", seq: 4, type: "tap", t: 1220, trusted: true, button: 0 }, // in cooldown -> ignored
    { id: "a2", seq: 5, type: "arm", t: 1450, round: 2, arm_seq: 2 }, // cooldown ends 1450
    { id: "s2", seq: 6, type: "signal", t: 2450, round: 2, arm_seq: 2 },
    { id: "t3", seq: 7, type: "tap", t: 2660, trusted: true, button: 0 } // 1440ms after t1, clean tap
  ];
  const r = classifyQuickTrigger(events, arms, CFG);
  assert.equal(r.valid, true);
  assert.equal(r.valid_taps, 2);
  assert.equal(r.mistakes, 0);
  assert.equal(r.bounce_taps, 0);

  // Two fingers landing 40ms apart in armed phase: first false starts, second is inside 600ms lockout -> ignored by phase.
  const multiFinger = [
    { id: "a1", seq: 1, type: "arm", t: 0, round: 1, arm_seq: 1 },
    { id: "f1", seq: 2, type: "tap", t: 500, trusted: true, button: 0 },
    { id: "f2", seq: 3, type: "tap", t: 540, trusted: true, button: 0 }
  ];
  const mf = classifyQuickTrigger(multiFinger, { 1: 2000 }, CFG);
  assert.equal(mf.mistakes, 1);
  assert.equal(mf.ignored_taps, 1);
});

test("reaction anomalies produce review flags only, never failure or zero score", () => {
  const { arms, events } = makeLog({ reactionMs: 80 }); // under 90ms min -> flag; median 80 < 120 -> flag
  const r = classifyClientEvents(events, arms, CFG);
  assert.equal(r.valid, true);
  assert.equal(r.complete, true);
  assert.equal(r.failure_reason, null);
  assert.ok(r.flags.includes("reaction_under_min"));
  assert.ok(r.flags.includes("median_reaction_low"));
  assert.equal(r.score ?? null, null); // classifier never outputs a score

  const score = scoreForTime(r.adjusted_completion_ms, 8000, 30000);
  assert.ok(score > 0, "fast flagged reaction still gets positive score");
});

test("integrity timeline errors are returned as invalid, not failed", () => {
  const cases = [
    { evs: [{ id: "1", seq: 1, type: "tap", t: -5 }], err: "negative_time" },
    { evs: [{ id: "1", seq: 1, type: "tap", t: 10.5 }], err: "non_integer_time" },
    { evs: [{ id: "1", seq: 1, type: "tap", t: 10 }, { id: "2", seq: 2, type: "tap", t: 9 }], err: "non_monotonic_time" },
    { evs: [{ id: "1", seq: 1, type: "warp", t: 10 }], err: "unknown_event_type" },
    { evs: [{ id: "1", seq: 1, type: "arm", t: 0, round: 2, arm_seq: 1 }], err: "arm_wrong_round" },
    { evs: [{ id: "1", seq: 1, type: "arm", t: 0, round: 1, arm_seq: 1 }, { id: "2", seq: 2, type: "arm", t: 10, round: 1, arm_seq: 1 }], err: "arm_seq_not_increasing" }
  ];
  for (const c of cases) {
    const r = classifyQuickTrigger(c.evs, { 1: 2000 }, CFG);
    assert.equal(r.valid, false, JSON.stringify(c.evs));
    assert.equal(r.error, c.err);
  }
});

test("resume during initial lead-in before first arm still establishes T0 on first accepted arm", () => {
  const { arms, events } = makeLog({ reactionMs: 220 });
  const prefixed = [
    { id: "v0", seq: 1, type: "visibility", t: 10, hidden: true },
    { id: "r0", seq: 2, type: "resume", t: 20 },
    ...events.map((e, i) => ({ ...e, id: `r_${i}`, seq: i + 10, t: e.t + 1000 }))
  ];
  const r = classifyClientEvents(prefixed, arms, CFG);
  assert.equal(r.valid, true);
  assert.equal(r.complete, true);
  assert.equal(r.t0, 1000);
  assert.ok(r.raw_completion_ms > 0);
  assert.ok(r.adjusted_completion_ms >= r.raw_completion_ms);
});

test("canonicalizeEvents enforces ingest bounds", () => {
  assert.deepEqual(canonicalizeEvents(null), { ok: true, events: [] });
  assert.equal(canonicalizeEvents([{ id: "1", seq: 1, type: "tap", t: -1 }]).error, "time_out_of_range");
  assert.equal(canonicalizeEvents([{ id: "1", seq: 1, type: "tap", t: 10.5 }]).error, "non_integer_time");
  assert.equal(canonicalizeEvents([{ id: "", seq: 1, type: "tap", t: 10 }]).error, "bad_event_id");
  assert.equal(canonicalizeEvents([{ id: "1", seq: 0, type: "tap", t: 10 }]).error, "bad_event_seq");
  const ok = canonicalizeEvents([{ id: "1", seq: 1, type: "arm", t: 100, round: 1, arm_seq: 3, extra: "dropped" }]);
  assert.equal(ok.ok, true);
  assert.deepEqual(ok.events[0], {
    id: "1", seq: 1, type: "arm", t: 100, round: 1, arm_seq: 3, hidden: null, trusted: null, button: null
  });
});
