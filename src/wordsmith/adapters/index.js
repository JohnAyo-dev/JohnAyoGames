// The host app always uses its authenticated Supabase session for game actions.
export async function getWordsmithAdapter() {
  const { createSupabaseAdapter } = await import("./supabaseAdapter.js");
  return createSupabaseAdapter();
}
