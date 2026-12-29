import { ArrowRight } from "lucide-react";
import { MODE_NAMES, MODE_TIMERS_SECONDS, formatTime } from "../logic/format.js";

const RULES = [
  "Each mode has its own timer. The clock never pauses, even if your connection drops.",
  "Each mode has five tasks: two easy, two medium and one hard.",
  "A hint costs 25% of that task's points.",
  "Wordle gives you six guesses per puzzle.",
  "One attempt per player. Your score is saved automatically when you finish.",
  "Your internal score out of 1,050 is converted to a tournament score out of 80, rounded up.",
];

export default function Instructions({ onStart, busy, error }) {
  const total = MODE_TIMERS_SECONDS.reduce((a, b) => a + b, 0);
  return (
    <section className="ws-panel">
      <div className="section-kicker">ARENA 02 / INDIVIDUAL</div>
      <h1 className="ws-title">THE WORD<br /><em>SMITH.</em></h1>
      <p className="hero-sub">Six challenges. One word champion.</p>

      <ol className="ws-modes">
        {MODE_NAMES.map((name, i) => (
          <li key={name}>
            <span>{String(i + 1).padStart(2, "0")}</span>
            <strong>{name}</strong>
            <em>{formatTime(MODE_TIMERS_SECONDS[i])}</em>
          </li>
        ))}
      </ol>
      <p className="ws-total">Total time on the clock: {formatTime(total)}</p>

      <ul className="ws-rules">
        {RULES.map((rule) => <li key={rule}>{rule}</li>)}
      </ul>

      {error && <div className="alert error" role="alert">{error}</div>}
      <button className="button button-red ws-start" type="button" onClick={onStart} disabled={busy}>
        {busy ? "STARTING..." : "START THE WORD SMITH"} <ArrowRight size={17} />
      </button>
    </section>
  );
}
