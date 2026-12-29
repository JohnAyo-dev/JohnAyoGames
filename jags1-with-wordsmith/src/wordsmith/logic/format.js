// Display helpers only. Scoring is decided by the server.

export const MODE_NAMES = [
  "Word Scramble",
  "Wordle",
  "Missing Letters",
  "Anagrams",
  "Word Association",
  "Riddles",
];

export const MODE_TIMERS_SECONDS = [180, 480, 180, 240, 180, 240];
export const MAX_INTERNAL = 1050;
export const MAX_TOURNAMENT = 80;

export function formatTime(totalSeconds) {
  const s = Math.max(0, Math.floor(totalSeconds));
  const minutes = Math.floor(s / 60);
  const seconds = s % 60;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

export function sumPoints(modes = []) {
  return modes.reduce((total, mode) => total + (mode.points || 0), 0);
}

export function pickDefaultTask(questions = []) {
  return questions.find((q) => !q.closed) || questions[0] || null;
}
