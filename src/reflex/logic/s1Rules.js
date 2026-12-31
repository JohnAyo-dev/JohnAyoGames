export const S1_DEFAULT_CONFIG = Object.freeze({
  version: 1,
  trial_count: 8,
  foreperiod_min_ms: 1000,
  foreperiod_max_ms: 3000,
  inter_round_cooldown_ms: 250,
  false_start_lockout_ms: 600,
  start_lead_in_ms: 1000,
  penalty_ms: 2000,
  spacing_tolerance_ms: 30,
  min_reaction_ms: 90,
  flag_median_reaction_ms: 120,
  multi_pointer_bounce_ms: 80,
  inactivity_warn_ms: 45000,
  inactivity_limit_ms: 60000,
  max_wall_ms: 1800000,
  clock_skew_allowance_ms: 5000
});

export const S1_EVENT_TYPES = Object.freeze(["arm", "signal", "tap", "visibility", "heartbeat", "resume"]);

const ACTIVE_TAP_PHASES = new Set(["armed", "signal"]);

export function scoreForTime(adjustedMs, goldMs, cutoffMs) {
  if (!Number.isInteger(goldMs) || !Number.isInteger(cutoffMs) || goldMs <= 0 || cutoffMs <= goldMs) {
    throw new Error("Benchmark bounds are invalid.");
  }
  if (adjustedMs === null || adjustedMs === undefined) return null;
  if (!Number.isFinite(adjustedMs)) throw new Error("Adjusted time must be a finite number.");
  if (adjustedMs <= goldMs) return 100;
  if (adjustedMs >= cutoffMs) return 0;
  // Exact integer rounding, matching PostgreSQL round(numeric, 2) (half away from zero for positives).
  const numeratorTimes200 = 2 * 10000 * (cutoffMs - adjustedMs);
  const denominatorTimes2 = 2 * (cutoffMs - goldMs);
  const scaledHundredths = Math.floor((numeratorTimes200 + (cutoffMs - goldMs)) / denominatorTimes2);
  return scaledHundredths / 100;
}

export function medianOf(values) {
  if (!values || values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid];
  return (sorted[mid - 1] + sorted[mid]) / 2;
}

function optionalInt(value) {
  return typeof value === "number" && Number.isFinite(value) ? Math.round(value) : null;
}

function optionalBool(value) {
  return typeof value === "boolean" ? value : null;
}

// Mirrors _reflex_ingest_events validation plus _reflex_events_json canonical serialization.
// Returns { ok: true, events } or { ok: false, error }.
export function canonicalizeEvents(rawEvents) {
  if (rawEvents === null || rawEvents === undefined) return { ok: true, events: [] };
  if (!Array.isArray(rawEvents)) return { ok: false, error: "events_not_array" };
  if (rawEvents.length > 2000) return { ok: false, error: "too_many_events" };

  const out = [];
  for (const e of rawEvents) {
    if (!e || typeof e !== "object" || Array.isArray(e)) return { ok: false, error: "bad_event_shape" };
    const id = typeof e.id === "string" || typeof e.id === "number" ? String(e.id) : "";
    if (id.length < 1 || id.length > 64) return { ok: false, error: "bad_event_id" };
    const type = typeof e.type === "string" ? e.type : "";
    if (!S1_EVENT_TYPES.includes(type)) return { ok: false, error: "unknown_event_type" };
    if (typeof e.t !== "number" || !Number.isFinite(e.t) || Math.floor(e.t) !== e.t) {
      return { ok: false, error: "non_integer_time" };
    }
    if (e.t < 0 || e.t > 100000000) return { ok: false, error: "time_out_of_range" };
    const seq = typeof e.seq === "number" && Number.isFinite(e.seq) ? Math.round(e.seq) : 0;
    if (seq < 1) return { ok: false, error: "bad_event_seq" };

    out.push({
      id,
      seq,
      type,
      t: e.t,
      round: optionalInt(e.round),
      arm_seq: optionalInt(e.arm_seq),
      hidden: optionalBool(e.hidden),
      trusted: optionalBool(e.trusted),
      button: optionalInt(e.button)
    });
  }
  return { ok: true, events: out };
}

function armForeperiod(arms, armSeq) {
  if (!arms) return null;
  const raw = arms instanceof Map ? arms.get(armSeq) : arms[String(armSeq)];
  if (raw === null || raw === undefined) return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
}

// Exact JS mirror of public._reflex_classify_s1(p_events, p_arms, p_cfg).
// Expects canonical events (see canonicalizeEvents); use classifyClientEvents for raw client arrays.
export function classifyQuickTrigger(events, arms, cfg = S1_DEFAULT_CONFIG) {
  const trialCount = cfg.trial_count;
  const cooldownMs = cfg.inter_round_cooldown_ms;
  const lockoutMs = cfg.false_start_lockout_ms;
  const penaltyMs = cfg.penalty_ms;
  const tol = cfg.spacing_tolerance_ms;
  const minReact = cfg.min_reaction_ms;
  const medReact = cfg.flag_median_reaction_ms;
  const bounceMs = cfg.multi_pointer_bounce_ms;
  const inactivityLimit = cfg.inactivity_limit_ms;
  const warnLimit = cfg.inactivity_warn_ms;
  const maxWall = cfg.max_wall_ms;

  if (!Array.isArray(events)) return { valid: false, error: "events_not_array" };

  let phase = "lead_in";
  let expectedRound = 1;
  let t0 = null;
  let prevT = null;
  let firstT = null;
  let lastT = null;
  let armedStart = null;
  let armedSeq = null;
  let armedForeperiod = null;
  let signalAt = null;
  let lockoutUntil = null;
  let cooldownUntil = null;
  let lastTapT = null;
  let lastArmSeq = 0;
  let isHidden = false;
  let idleVisibleMs = 0;

  let mistakes = 0;
  let validTaps = 0;
  let ignoredTaps = 0;
  let bounceTaps = 0;
  const reactions = [];
  const flags = [];
  let failureReason = null;
  let rawCompletionMs = null;
  let complete = false;

  for (const e of events) {
    if (!e || typeof e !== "object" || Array.isArray(e) || typeof e.t !== "number") {
      return { valid: false, error: "bad_event_shape" };
    }
    if (Math.floor(e.t) !== e.t) return { valid: false, error: "non_integer_time" };
    const t = e.t;
    const type = e.type;

    if (!S1_EVENT_TYPES.includes(type)) return { valid: false, error: "unknown_event_type" };
    if (t < 0) return { valid: false, error: "negative_time" };
    if (prevT !== null && t < prevT) return { valid: false, error: "non_monotonic_time" };

    if (firstT === null) firstT = t;
    lastT = t;

    if (prevT !== null && !isHidden) idleVisibleMs += t - prevT;

    if (lastT - firstT > maxWall) {
      failureReason = "wall_time_exceeded";
      break;
    }
    if (idleVisibleMs > inactivityLimit && !complete) {
      failureReason = "inactivity_timeout";
      break;
    }

    prevT = t;

    if (type === "visibility") {
      isHidden = e.hidden === true || e.hidden === "true";
    } else if (type === "resume") {
      if (!complete) {
        phase = "resume_ready";
        signalAt = null;
      }
      idleVisibleMs = 0;
    } else if (type === "heartbeat") {
      // Heartbeats do not reset visible inactivity; they trigger timeout evaluation.
    } else if (type === "tap") {
      const trusted = e.trusted === true || e.trusted === "true";
      const button = e.button === null || e.button === undefined ? -1 : Number(e.button);
      if (!trusted || button !== 0) {
        ignoredTaps += 1;
        continue;
      }

      idleVisibleMs = 0;
      if (!ACTIVE_TAP_PHASES.has(phase)) {
        ignoredTaps += 1;
        continue;
      }

      if (lastTapT !== null && t - lastTapT < bounceMs) bounceTaps += 1;
      lastTapT = t;

      if (phase === "armed") {
        mistakes += 1;
        phase = "lockout";
        lockoutUntil = t + lockoutMs;
        signalAt = null;
        continue;
      }

      if (phase === "signal") {
        const reaction = t - signalAt;
        reactions.push(reaction);
        validTaps += 1;
        if (reaction < minReact && !flags.includes("reaction_under_min")) {
          flags.push("reaction_under_min");
        }

        if (expectedRound >= trialCount) {
          complete = true;
          rawCompletionMs = t - t0;
          phase = "done";
        } else {
          expectedRound += 1;
          phase = "cooldown";
          cooldownUntil = t + cooldownMs;
        }
      }
    } else if (type === "arm") {
      if (complete) continue;
      const rnd = e.round === null || e.round === undefined ? 0 : Number(e.round);
      const aseq = e.arm_seq === null || e.arm_seq === undefined ? 0 : Number(e.arm_seq);
      if (rnd !== expectedRound) return { valid: false, error: "arm_wrong_round" };
      if (aseq < 1 || aseq <= lastArmSeq) return { valid: false, error: "arm_seq_not_increasing" };
      const fp = armForeperiod(arms, aseq);
      if (fp === null) return { valid: false, error: "unknown_arm_seq" };

      if (phase === "lead_in") {
        // accepted
      } else if (phase === "cooldown") {
        if (t < cooldownUntil - tol) return { valid: false, error: "early_rearm_after_cooldown" };
      } else if (phase === "lockout") {
        if (t < lockoutUntil - tol) return { valid: false, error: "early_rearm_after_lockout" };
      } else if (phase === "resume_ready") {
        if (lockoutUntil !== null && t < lockoutUntil - tol) return { valid: false, error: "early_rearm_after_lockout" };
        if (cooldownUntil !== null && t < cooldownUntil - tol) return { valid: false, error: "early_rearm_after_cooldown" };
      } else {
        return { valid: false, error: "unexpected_arm_phase" };
      }

      if (t0 === null) t0 = t;

      lastArmSeq = aseq;
      armedSeq = aseq;
      armedForeperiod = fp;
      armedStart = t;
      signalAt = null;
      phase = "armed";
    } else if (type === "signal") {
      if (phase !== "armed") continue;
      const rnd = e.round === null || e.round === undefined ? 0 : Number(e.round);
      const aseq = e.arm_seq === null || e.arm_seq === undefined ? 0 : Number(e.arm_seq);
      if (aseq !== armedSeq) continue;
      if (rnd !== expectedRound) return { valid: false, error: "signal_wrong_round" };
      const gap = (t - armedStart) - armedForeperiod;
      if (Math.abs(gap) > tol) return { valid: false, error: "signal_spacing_violation" };
      signalAt = t;
      phase = "signal";
    }
  }

  if (complete && (rawCompletionMs === null || t0 === null)) {
    return { valid: false, error: "missing_start_anchor" };
  }

  const med = validTaps > 0 ? medianOf(reactions) : null;
  if (med !== null && med < medReact && !flags.includes("median_reaction_low")) {
    flags.push("median_reaction_low");
  }

  return {
    valid: true,
    error: null,
    complete,
    failure_reason: failureReason,
    raw_completion_ms: rawCompletionMs,
    mistakes,
    penalty_total_ms: mistakes * penaltyMs,
    adjusted_completion_ms: rawCompletionMs !== null ? rawCompletionMs + mistakes * penaltyMs : null,
    valid_taps: validTaps,
    reactions_ms: reactions,
    median_reaction_ms: med,
    ignored_taps: ignoredTaps,
    bounce_taps: bounceTaps,
    flags,
    expected_round: expectedRound,
    phase,
    t0,
    last_t: lastT,
    first_t: firstT,
    visible_idle_ms: idleVisibleMs,
    inactivity_warning: !complete && idleVisibleMs >= warnLimit
  };
}

export function classifyClientEvents(rawEvents, arms, cfg = S1_DEFAULT_CONFIG) {
  const canon = canonicalizeEvents(rawEvents);
  if (!canon.ok) return { valid: false, error: canon.error };
  return classifyQuickTrigger(canon.events, arms, cfg);
}
