// CONTRACT TEST. Runs the real 017 SQL functions and checks that every named parameter the
// front end sends exists, and that every field the screens read is present.
import { test, before } from "node:test";
import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import fs from "fs"; import path from "path"; import { fileURLToPath } from "url";

const here = path.dirname(fileURLToPath(import.meta.url));
const db = new PGlite();
const USER = "00000000-0000-0000-0000-000000000001";

async function as(uid) { await db.query("select set_config('request.jwt.claim.sub', $1, false)", [uid]); }
// Named arguments, exactly as src/wordsmith/adapters/supabaseAdapter.js sends them.
async function rpc(name, args = {}) {
  const keys = Object.keys(args);
  const list = keys.map((k, i) => `${k} => $${i + 1}`).join(", ");
  const res = await db.query(`select public.${name}(${list}) as r`, keys.map((k) => args[k]));
  return res.rows[0].r;
}
const taskIds = {};

before(async () => {
  await db.exec(fs.readFileSync(path.join(here, "stub_schema.sql"), "utf8"));
  await db.exec(fs.readFileSync(path.join(here, "../migration/017_wordsmith.sql"), "utf8"));
  await db.query("insert into auth.users (id) values ($1)", [USER]);
  await db.query("insert into public.profiles (id, role, status) values ($1, 'player', 'active')", [USER]);
  await db.query("update public.games set status = 'published' where slug = 'wordsmith'");
  await as(USER);
  const rows = (await db.query("select id, mode, position, answer from public.wordsmith_questions")).rows;
  for (const r of rows) taskIds[`${r.mode}-${r.position}`] = { id: r.id, answer: r.answer };
});

test("parameter names used by the adapter exist in the database", async () => {
  await rpc("wordsmith_start");
  const r1 = await rpc("wordsmith_submit_answer", { p_question_id: taskIds["1-1"].id, p_answer: "wrong" });
  assert.equal(typeof r1.correct, "boolean");
  const h = await rpc("wordsmith_use_hint", { p_question_id: taskIds["1-2"].id });
  assert.ok(typeof h.hint === "string" && typeof h.deduction === "number");
  await rpc("wordsmith_finish_mode");
  const g = await rpc("wordsmith_submit_guess", { p_question_id: taskIds["2-1"].id, p_guess: "crane" });
  for (const k of ["feedback", "solved", "closed", "guesses_used", "guesses_remaining", "points_awarded"]) {
    assert.ok(k in g, `guess response missing ${k}`);
  }
});

test("in-progress state has every field the screens read, and no answer data", async () => {
  await as(USER);
  const s = await rpc("wordsmith_get_state");
  for (const k of ["status", "current_mode", "mode_name", "mode_count", "expires_at", "remaining_seconds", "modes", "questions"]) {
    assert.ok(k in s, `state missing ${k}`);
  }
  assert.equal(s.modes.length, 6);
  for (const m of s.modes) for (const k of ["mode", "name", "status", "points"]) assert.ok(k in m, `mode missing ${k}`);
  for (const q of s.questions) {
    for (const k of ["question_id", "position", "difficulty", "points", "hint_deduction", "prompt", "closed", "correct", "points_awarded", "hint_used", "hint", "guesses"]) {
      assert.ok(k in q, `question missing ${k}`);
    }
    assert.ok(!("answer" in q) && !("alternatives" in q), "answer data must not be in the state");
  }
  const json = JSON.stringify(s);
  for (const [key, t] of Object.entries(taskIds)) {
    if (key.startsWith(`${s.current_mode}-`)) assert.ok(!json.includes(`"${t.answer}"`), `answer for ${key} leaked`);
  }
});

test("guess feedback is an array per guess, as the keyboard colouring expects", async () => {
  await as(USER);
  const s = await rpc("wordsmith_get_state");
  const wordle = s.questions.find((q) => q.guesses.length > 0);
  if (!wordle) {
    // Mode 2 is current only after the mode-1 finish above, so make sure a guess exists.
    const st = await rpc("wordsmith_get_state");
    assert.equal(st.current_mode, 2);
  }
  const after = await rpc("wordsmith_get_state");
  const q = after.questions.find((x) => x.guesses.length > 0);
  assert.ok(q, "a Wordle guess should be recorded");
  assert.equal(q.guesses[0].guess.length, 5);
  assert.equal(q.guesses[0].feedback.length, 5);
  for (const f of q.guesses[0].feedback) assert.ok(["correct", "present", "absent"].includes(f));
});

test("errors come back as the readable messages the screens display", async () => {
  await as(USER);
  // Mode 2 is current at this point (mode 1 was finished above).
  await assert.rejects(rpc("wordsmith_submit_guess", { p_question_id: taskIds["2-1"].id, p_guess: "zzzzq" }), /allowed list/);
  await assert.rejects(rpc("wordsmith_submit_guess", { p_question_id: taskIds["2-1"].id, p_guess: "ab" }), /five letters/);
  await assert.rejects(rpc("wordsmith_submit_answer", { p_question_id: taskIds["1-1"].id, p_answer: "again" }), /not in your current mode/);
});

test("a complete run returns the results fields the results screen reads", async () => {
  await as(USER);
  for (let guard = 0; guard < 12; guard++) {
    const s = await rpc("wordsmith_get_state");
    if (s.status !== "in_progress") break;
    const mode = s.current_mode;
    for (const q of s.questions) {
      if (q.closed) continue;
      const t = taskIds[`${mode}-${q.position}`];
      if (mode === 2) await rpc("wordsmith_submit_guess", { p_question_id: t.id, p_guess: t.answer });
      else await rpc("wordsmith_submit_answer", { p_question_id: t.id, p_answer: t.answer });
    }
    await rpc("wordsmith_finish_mode");
  }
  const done = await rpc("wordsmith_get_state");
  assert.equal(done.status, "completed");
  for (const k of ["internal_score", "max_internal", "tournament_score", "max_tournament", "performance_percent", "correct", "incorrect", "unanswered", "hints_used", "completion_seconds", "modes"]) {
    assert.ok(k in done, `results missing ${k}`);
  }
  assert.ok(done.tournament_score <= 80);
  assert.ok(done.internal_score <= 1050);
});
