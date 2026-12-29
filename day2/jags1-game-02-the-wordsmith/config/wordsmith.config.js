export const GAME = {
  slug: "wordsmith",
  title: "The Wordsmith",
  dayNumber: 2,
  category: "Word Puzzles",
  tagline: "SIX CHALLENGES. ONE WORD CHAMPION.",
  maxInternalScore: 1050,
  maxTournamentScore: 80
};

export const MODE_TIMERS_SECONDS = [180, 480, 180, 240, 180, 240];

export const MODES = [
  { mode: 1, name: "Word Scramble", seconds: 180, rules: "Unscramble the shuffled letters." },
  { mode: 2, name: "Wordle", seconds: 480, rules: "Guess the hidden five-letter word in six tries." },
  { mode: 3, name: "Missing Letters", seconds: 180, rules: "Fill in the missing letters to complete the word." },
  { mode: 4, name: "Anagrams", seconds: 240, rules: "Rearrange the given letters into the answer." },
  { mode: 5, name: "Word Association", seconds: 180, rules: "Find the word that completes the relationship." },
  { mode: 6, name: "Riddles", seconds: 240, rules: "Solve the riddle in a single word." }
];

export const DIFFICULTY_POINTS = {
  easy: { points: 20, hintDeduction: 5 },
  medium: { points: 35, hintDeduction: 8 },
  hard: { points: 65, hintDeduction: 16 }
};

export const TASKS_PER_MODE = 5;

export const DIFFICULTY_MIX = ["easy", "easy", "medium", "medium", "hard"];

export const GUESSES_PER_WORDLE = 6;

export const HINT_POLICY = {
  maxHintsPerTask: 1,
  deductionPercent: 25,
  deductions: { easy: 5, medium: 8, hard: 16 },
  note: "One hint per task; hint reduces that task's available points by ~25% (rounded down to whole points: 5/8/16). Wrong and unanswered tasks earn 0."
};

export const TOURNAMENT_FORMULA = "CEILING(internal_score * 80 / 1050), clamped to [0, 80]";

export const TIE_BREAKERS = [
  "Tournament score (0-80, ceiling of internal * 80 / 1050)",
  "Internal score (0-1050)",
  "Fewer hints used",
  "Faster completion time (tie-break only; no speed bonus)"
];
