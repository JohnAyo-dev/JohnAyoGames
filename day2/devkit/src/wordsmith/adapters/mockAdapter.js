// DEVELOPMENT ONLY. Mirrors the database rules so the screens can be built before the
// live database is connected. Returns the same response shapes as the server functions.
// This file imports dev/mockBank.js, which contains answers. Never ship it to production.
import { TASKS, GUESS_WORDS } from "../dev/mockBank.js";

const NAMES = ["Word Scramble", "Wordle", "Missing Letters", "Anagrams", "Word Association", "Riddles"];
const TIMER_MS = [180, 480, 180, 240, 180, 240].map((s) => s * 1000);
const POINTS = { easy: 20, medium: 35, hard: 65 };
const GUESS_SET = new Set(GUESS_WORDS);

function feedbackFor(guess, answer) {
  const g = [...guess], a = [...answer];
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

export function createMockAdapter({ clock = () => Date.now(), latencyMs = 250 } = {}) {
  let attempt = null; // { startedAt, status, current, runs, recs, completed }
  const byId = new Map(TASKS.map((t) => [t.id, t]));
  const delay = () => (latencyMs ? new Promise((r) => setTimeout(r, latencyMs)) : Promise.resolve());
  const questionsOf = (mode) => TASKS.filter((t) => t.mode === mode).sort((a, b) => a.position - b.position);
  const rec = (id) => {
    if (!attempt.recs[id]) attempt.recs[id] = { attempted: false, correct: false, hint: false, closed: false, points: 0, guessLog: [] };
    return attempt.recs[id];
  };

  function closeMode(mode, at) {
    for (const q of questionsOf(mode)) {
      const r = rec(q.id);
      if (!r.closed) { r.closed = true; r.correct = false; r.points = 0; }
    }
    attempt.runs[mode].finishedAt = at;
    if (mode < 6) {
      attempt.runs[mode + 1] = { startedAt: at, expiresAt: at + TIMER_MS[mode] };
      attempt.current = mode + 1;
    } else {
      complete(at);
    }
  }

  function complete(at) {
    const internal = TASKS.reduce((t, q) => t + (attempt.recs[q.id]?.points || 0), 0);
    attempt.status = "completed";
    attempt.completed = { internal: Math.min(internal, 1050), tournament: Math.min(80, Math.ceil((Math.min(internal, 1050) * 80) / 1050)), at };
  }

  function advance() {
    while (attempt && attempt.status === "in_progress") {
      const run = attempt.runs[attempt.current];
      if (!run || run.finishedAt || clock() < run.expiresAt) break;
      closeMode(attempt.current, run.expiresAt);
    }
  }

  function state() {
    if (!attempt) return { status: "not_started" };
    const completed = attempt.status === "completed";
    const modes = [1, 2, 3, 4, 5, 6].map((m) => ({
      mode: m,
      name: NAMES[m - 1],
      status: completed || m < attempt.current ? "finished" : m === attempt.current ? "active" : "locked",
      points: questionsOf(m).reduce((t, q) => t + (attempt.recs[q.id]?.points || 0), 0),
    }));
    if (completed) {
      const all = TASKS.map((q) => attempt.recs[q.id] || {});
      const c = attempt.completed;
      return {
        status: "completed",
        modes,
        internal_score: c.internal,
        max_internal: 1050,
        tournament_score: c.tournament,
        max_tournament: 80,
        performance_percent: Math.round((c.internal / 1050) * 1000) / 10,
        correct: all.filter((r) => r.correct).length,
        incorrect: all.filter((r) => r.attempted && !r.correct).length,
        unanswered: all.filter((r) => !r.attempted).length,
        hints_used: all.filter((r) => r.hint).length,
        completion_seconds: Math.round((c.at - attempt.startedAt) / 1000),
      };
    }
    const run = attempt.runs[attempt.current];
    return {
      status: "in_progress",
      current_mode: attempt.current,
      mode_name: NAMES[attempt.current - 1],
      mode_count: 6,
      expires_at: new Date(run.expiresAt).toISOString(),
      remaining_seconds: Math.max(0, Math.ceil((run.expiresAt - clock()) / 1000)),
      modes,
      questions: questionsOf(attempt.current).map((q) => {
        const r = rec(q.id);
        return {
          question_id: q.id,
          position: q.position,
          difficulty: q.difficulty,
          points: q.points,
          hint_deduction: q.hint_deduction,
          prompt: q.prompt,
          closed: r.closed,
          correct: r.correct,
          points_awarded: r.points,
          hint_used: r.hint,
          hint: r.hint ? q.hint : null,
          guesses: r.guessLog,
        };
      }),
    };
  }

  function requireTask(questionId, expectWordle) {
    if (!attempt) throw new Error("Start The Wordsmith first.");
    advance();
    if (attempt.status !== "in_progress") throw new Error("Your Wordsmith attempt is complete.");
    const task = byId.get(questionId);
    if (!task) throw new Error("Unknown task.");
    if (task.mode !== attempt.current) throw new Error("This task is not in your current mode.");
    if (expectWordle === true && task.mode !== 2) throw new Error("This task does not take that kind of input.");
    if (expectWordle === false && task.mode === 2) throw new Error("Wordle tasks take guesses, not typed answers.");
    return task;
  }

  return {
    kind: "mock",

    async start() {
      await delay();
      if (!attempt) {
        const at = clock();
        attempt = { startedAt: at, status: "in_progress", current: 1, runs: { 1: { startedAt: at, expiresAt: at + TIMER_MS[0] } }, recs: {}, completed: null };
      }
      advance();
      return state();
    },

    async getState() {
      await delay();
      advance();
      return state();
    },

    async submitAnswer(questionId, answer) {
      await delay();
      const task = requireTask(questionId, false);
      const r = rec(task.id);
      if (r.closed) throw new Error("This task has already been answered.");
      const input = String(answer ?? "").trim().toLowerCase();
      if (!input) throw new Error("Enter an answer before submitting.");
      if (input.length > 60) throw new Error("That answer is too long.");
      const correct = input === task.answer.toLowerCase() || (task.alternatives || []).some((a) => a.toLowerCase() === input);
      const points = correct ? task.points - (r.hint ? task.hint_deduction : 0) : 0;
      Object.assign(r, { attempted: true, correct, closed: true, points });
      return { correct, points_awarded: points };
    },

    async useHint(questionId) {
      await delay();
      const task = requireTask(questionId, null);
      const r = rec(task.id);
      if (r.closed) throw new Error("This task has already been answered.");
      r.hint = true;
      return { hint: task.hint, deduction: task.hint_deduction };
    },

    async submitGuess(questionId, guess) {
      await delay();
      const task = requireTask(questionId, true);
      const r = rec(task.id);
      if (r.closed) throw new Error("This puzzle is already finished.");
      const word = String(guess ?? "").trim().toLowerCase();
      if (!/^[a-z]{5}$/.test(word)) throw new Error("Guesses must be five letters.");
      if (!GUESS_SET.has(word)) throw new Error("That word is not in the allowed list.");
      const feedback = feedbackFor(word, task.answer.toLowerCase());
      const solved = word === task.answer.toLowerCase();
      r.guessLog = [...r.guessLog, { guess: word, feedback }];
      r.attempted = true;
      r.correct = solved;
      r.closed = solved || r.guessLog.length >= 6;
      r.points = solved ? task.points - (r.hint ? task.hint_deduction : 0) : 0;
      return {
        feedback,
        solved,
        closed: r.closed,
        guesses_used: r.guessLog.length,
        guesses_remaining: Math.max(0, 6 - r.guessLog.length),
        points_awarded: r.points,
      };
    },

    async finishMode() {
      await delay();
      if (!attempt) throw new Error("Start The Wordsmith first.");
      advance();
      if (attempt.status === "in_progress") closeMode(attempt.current, clock());
      advance();
      return state();
    },
  };
}
