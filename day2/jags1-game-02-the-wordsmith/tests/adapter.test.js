import test from "node:test";
import assert from "node:assert/strict";
import { createWordsmithAdapter } from "../src/integration/wordsmithAdapter.js";

function mockSupabase() {
  const calls = [];
  return {
    calls,
    rpc(name, params) {
      calls.push({ name, params });
      return Promise.resolve({ data: { status: "not_started", name, params }, error: null });
    }
  };
}

test("adapter requires an authenticated Supabase client", () => {
  assert.throws(() => createWordsmithAdapter({}), /authenticated Supabase client/);
  assert.throws(() => createWordsmithAdapter({ supabase: null }), /authenticated Supabase client/);
});

test("adapter maps all five RPCs and passes arguments without hardcoding player IDs", async () => {
  const client = mockSupabase();
  const adapter = createWordsmithAdapter({ supabase: client });
  await adapter.getState();
  await adapter.start();
  await adapter.submitAnswer("q-1", "rabbit");
  await adapter.useHint("q-1");
  await adapter.submitGuess("q-2", "crane");
  assert.deepEqual(client.calls.map(c => c.name), [
    "wordsmith_get_state",
    "wordsmith_start",
    "wordsmith_submit_answer",
    "wordsmith_use_hint",
    "wordsmith_submit_guess"
  ]);
  assert.equal(typeof adapter.finishMode, "undefined");
  assert.deepEqual(client.calls[2].params, { p_question_id: "q-1", p_answer: "rabbit" });
  assert.deepEqual(client.calls[4].params, { p_question_id: "q-2", p_guess: "crane" });
});

test("adapter surfaces RPC errors", async () => {
  const client = { rpc: () => Promise.resolve({ data: null, error: new Error("Sign in to play The Wordsmith.") }) };
  await assert.rejects(() => createWordsmithAdapter({ supabase: client }).start(), /Sign in to play/);
});
