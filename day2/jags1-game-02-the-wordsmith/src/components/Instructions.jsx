import { ArrowRight, Clock } from "lucide-react";
import { MODE_NAMES, MODE_RULES, MODE_TIMERS_SECONDS } from "../modes/modeConfig.js";
import { fmt } from "../utils/format.js";

export default function Instructions({ onStart, starting }) {
  return <div className="ws-panel">
    <div className="ws-panel-head">
      <div className="section-kicker">ONE RUN / SIX MODES / NO RESTART</div>
      <h2>SIX CHALLENGES.<br/><em>ONE WORD CHAMPION.</em></h2>
      <p>Every mode has its own countdown. When the clock expires, the next mode begins automatically. Refreshing resumes your attempt; it never resets the timer or gives extra time.</p>
    </div>
    <div className="ws-mode-list">
      {MODE_NAMES.map((name, i) => <div className="ws-mode-item" key={name}>
        <span className="ws-mode-number">{String(i + 1).padStart(2, "0")}</span>
        <div><h3>{name}</h3><p>{MODE_RULES[i]}</p></div>
        <span className="ws-mode-time"><Clock size={14}/> {fmt(MODE_TIMERS_SECONDS[i])}</span>
      </div>)}
    </div>
    <div className="ws-scoring-note">
      <div><strong>1,050</strong><span>INTERNAL MAX</span></div>
      <div><strong>80</strong><span>TOURNAMENT POINTS</span></div>
      <div><strong>1</strong><span>HINT PER TASK</span></div>
      <div><strong>01</strong><span>ATTEMPT PER PLAYER</span></div>
    </div>
    <p className="ws-fineprint">Your internal score is converted to tournament points as (internal / 1,050) × 80, rounded to the nearest whole number. Only tournament points appear on the leaderboard. Hints reduce that task's value; wrong or unanswered tasks earn 0.</p>
    <button type="button" className="button button-red ws-start" onClick={onStart} disabled={starting}>{starting ? "STARTING..." : "START THE WORDSMITH"} <ArrowRight size={17}/></button>
  </div>;
}
