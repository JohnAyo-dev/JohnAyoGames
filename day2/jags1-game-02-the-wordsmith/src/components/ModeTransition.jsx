import { ArrowRight, CheckCircle2, Clock, XCircle } from "lucide-react";

export default function ModeTransition({ finishedMode, nextMode, onContinue }) {
  const correct = finishedMode.correct ?? 0;
  const incorrect = finishedMode.incorrect ?? 0;

  return <div className="ws-transition" role="dialog" aria-label="Mode result">
    <div className="section-kicker">TIME UP / MODE {String(finishedMode.mode).padStart(2, "0")} COMPLETE</div>
    <h2>{finishedMode.name} — MODE RESULT</h2>
    <div className="ws-transition-score">
      <span>POINTS EARNED</span>
      <strong>{finishedMode.points} PTS</strong>
    </div>
    <div className="ws-transition-stats">
      <span><CheckCircle2 size={15}/> {correct} CORRECT</span>
      <span><XCircle size={15}/> {incorrect} INCORRECT / UNANSWERED</span>
    </div>
    {nextMode && <p className="ws-transition-next">
      <Clock size={15}/> NEXT: <strong>MODE {String(nextMode.mode).padStart(2, "0")} — {nextMode.name.toUpperCase()}</strong> (UNLOCKED — ITS CLOCK IS ALREADY RUNNING)
    </p>}
    <button type="button" className="button button-red" onClick={onContinue}>
      CONTINUE TO {nextMode ? `MODE ${String(nextMode.mode).padStart(2, "0")}` : "RESULTS"} <ArrowRight size={15}/>
    </button>
  </div>;
}
