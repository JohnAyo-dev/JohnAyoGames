import { GAME, MODE_TIMERS_SECONDS, MODES } from "../../config/wordsmith.config.js";

export { GAME, MODE_TIMERS_SECONDS, MODES };
export const MODE_NAMES = MODES.map(m => m.name);
export const MODE_RULES = MODES.map(m => m.rules);
export const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
