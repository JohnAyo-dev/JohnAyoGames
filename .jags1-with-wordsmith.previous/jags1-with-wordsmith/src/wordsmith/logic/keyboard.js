// Builds on-screen keyboard colours from guess feedback the server returned.
// No answer data is used or needed here.

const RANK = { absent: 1, present: 2, correct: 3 };

export const KEY_ROWS = [
  ["q", "w", "e", "r", "t", "y", "u", "i", "o", "p"],
  ["a", "s", "d", "f", "g", "h", "j", "k", "l"],
  ["ENTER", "z", "x", "c", "v", "b", "n", "m", "BACK"],
];

export function letterStatuses(guesses = []) {
  const out = {};
  for (const { guess, feedback } of guesses) {
    [...guess].forEach((letter, i) => {
      const status = feedback[i];
      if (!out[letter] || RANK[status] > RANK[out[letter]]) out[letter] = status;
    });
  }
  return out;
}
