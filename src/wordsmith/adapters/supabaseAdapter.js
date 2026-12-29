// Live adapter. Every call goes to a server function that checks the signed-in player.
// This file contains no answers and no scoring logic.
import { supabase, isSupabaseConfigured } from "../../supabase.js";

async function rpc(name, args) {
  if (!supabase || !isSupabaseConfigured) {
    throw new Error("The Word Smith is not connected yet. Please try again later.");
  }
  const { data, error } = await supabase.rpc(name, args);
  if (error) throw new Error(error.message || "Something went wrong. Please try again.");
  return data;
}

export function createSupabaseAdapter() {
  return {
    kind: "supabase",
    start: () => rpc("wordsmith_start"),
    getState: () => rpc("wordsmith_get_state"),
    submitAnswer: (questionId, answer) =>
      rpc("wordsmith_submit_answer", { p_question_id: questionId, p_answer: answer }),
    submitGuess: (questionId, guess) =>
      rpc("wordsmith_submit_guess", { p_question_id: questionId, p_guess: guess }),
    useHint: (questionId) => rpc("wordsmith_use_hint", { p_question_id: questionId }),
    finishMode: () => rpc("wordsmith_finish_mode"),
  };
}
