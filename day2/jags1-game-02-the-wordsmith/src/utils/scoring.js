import { DIFFICULTY_POINTS, GAME } from "../../config/wordsmith.config.js";

export function clampInternal(internal) {
  const value = Number(internal);
  if (!Number.isFinite(value)) return 0;
  return Math.min(GAME.maxInternalScore, Math.max(0, Math.round(value)));
}

export function tournamentPoints(internal) {
  const clamped = clampInternal(internal);
  return Math.min(
    GAME.maxTournamentScore,
    Math.ceil((clamped * GAME.maxTournamentScore) / GAME.maxInternalScore)
  );
}

export function performancePercent(internal) {
  return Math.round((clampInternal(internal) / GAME.maxInternalScore) * 1000) / 10;
}

export function questionPoints(difficulty, hintUsed = false) {
  const spec = DIFFICULTY_POINTS[difficulty];
  if (!spec) return 0;
  return Math.max(0, spec.points - (hintUsed ? spec.hintDeduction : 0));
}

// Wordle feedback with duplicate-letter handling, mirroring _wordsmith_feedback.
export function wordleFeedback(guess, answer) {
  const g = String(guess).toLowerCase().split("");
  const a = String(answer).toLowerCase().split("");
  const result = Array(5).fill("absent");
  const remaining = [];
  for (let i = 0; i < 5; i++) {
    if (g[i] === a[i]) result[i] = "correct";
    else remaining.push(a[i]);
  }
  for (let i = 0; i < 5; i++) {
    if (result[i] === "correct") continue;
    const j = remaining.indexOf(g[i]);
    if (j !== -1) {
      result[i] = "present";
      remaining.splice(j, 1);
    }
  }
  return result;
}
