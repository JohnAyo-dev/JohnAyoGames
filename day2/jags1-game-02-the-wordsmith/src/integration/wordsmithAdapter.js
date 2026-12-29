// Integration adapter: the ONLY place that talks to Supabase for The Wordsmith.
// Accepts the host application's authenticated Supabase client; never stores
// credentials, never hardcodes a player identity, and never bypasses Row Level
// Security (all calls are SECURITY DEFINER RPCs that check auth.uid()).

export function createWordsmithAdapter({ supabase }) {
  if (!supabase || typeof supabase.rpc !== "function") {
    throw new Error("An authenticated Supabase client is required.");
  }

  async function call(name, params = {}) {
    const { data, error } = await supabase.rpc(name, params);
    if (error) throw error;
    return data;
  }

  return {
    getState: () => call("wordsmith_get_state"),
    start: () => call("wordsmith_start"),
    submitAnswer: (questionId, answer) =>
      call("wordsmith_submit_answer", { p_question_id: questionId, p_answer: answer }),
    useHint: (questionId) =>
      call("wordsmith_use_hint", { p_question_id: questionId }),
    submitGuess: (questionId, guess) =>
      call("wordsmith_submit_guess", { p_question_id: questionId, p_guess: guess })
  };
}
