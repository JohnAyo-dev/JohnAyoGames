export function fmt(sec) {
  const value = Math.max(0, Math.floor(Number(sec) || 0));
  const m = Math.floor(value / 60);
  const s = value % 60;
  return String(m).padStart(2, "0") + ":" + String(s).padStart(2, "0");
}

export function displayName(profile) {
  return profile?.display_name || profile?.full_name || profile?.username || "Player";
}
