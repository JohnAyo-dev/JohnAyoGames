// Chooses the data adapter.
// In production this always returns the live adapter. The mock is loaded only in
// development builds, because import.meta.env.DEV is false in production and the
// dead branch (and the mock file with its answers) is removed from the bundle.

export async function getWordsmithAdapter() {
  const useMock = import.meta.env.DEV && import.meta.env.VITE_WORDSMITH_ADAPTER !== "supabase";
  if (useMock) {
    const mod = await import("./mockAdapter.js");
    return mod.createMockAdapter();
  }
  const mod = await import("./supabaseAdapter.js");
  return mod.createSupabaseAdapter();
}
