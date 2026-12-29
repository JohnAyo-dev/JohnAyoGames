export const ROSTER = [
  { number: "01", player_id: "JAG-0001", name: "JohnAyo", username: "JohnAyo", role: "player" },
  { number: "02", player_id: "JAG-0002", name: "Calistus", username: "cali.01", role: "player" },
  { number: "03", player_id: "JAG-0003", name: "Dubzi", username: "Dubzi_Flames", role: "player" },
  { number: "04", player_id: "JAG-0004", name: "Emmanuel", username: "TOWO", role: "player" },
  { number: "05", player_id: "JAG-0005", name: "Praise", username: "Priamixx", role: "player" },
  { number: "06", player_id: "JAG-0006", name: "Elizabeth", username: "Iconic.ayo", role: "player" },
  { number: "07", player_id: "JAG-0007", name: "Toluwanimi", username: "omoidk", role: "player" },
  { number: "08", player_id: "JAG-0008", name: "Feyi", username: "Feyi", role: "player" },
  { number: "09", player_id: "JAG-0009", name: "Modesire", username: "Desir3", role: "player" },
  { number: "10", player_id: "JAG-0010", name: "Sochima", username: "Sochi", role: "player" },
  { number: "11", player_id: "JAG-0011", name: "Benjamin", username: "?\u00BF", role: "player" },
  { number: "12", player_id: "JAG-0012", name: "Demola", username: "hmil.tn", role: "player" },
  { number: "13", player_id: "JAG-0013", name: "Eyitayo", username: "EyiTayooo", role: "player" },
  { number: "14", player_id: "JAG-0014", name: "Victor", username: "Unchained_jojo", role: "player" },
  { number: "15", player_id: "JAG-0015", name: "Feyisope", username: "Fey_Fey", role: "player" },
  { number: "16", player_id: "JAG-0016", name: "Shalom", username: "Sao", role: "player" }
];

export function rosterFor(profile) {
  if (!profile) return null;
  return ROSTER.find((entry) =>
    (profile.player_id && entry.player_id === profile.player_id) ||
    (profile.username && entry.username.toLowerCase() === String(profile.username).toLowerCase())
  ) || null;
}
