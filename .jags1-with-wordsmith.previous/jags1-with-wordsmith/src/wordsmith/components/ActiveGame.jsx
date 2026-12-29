import { useEffect, useRef, useState } from "react";
import ModeTrack from "./ModeTrack.jsx";
import TypedTask from "./TypedTask.jsx";
import WordleTask from "./WordleTask.jsx";
import { MODE_NAMES, formatTime, pickDefaultTask, sumPoints } from "../logic/format.js";

export default function ActiveGame({ view, remaining, busy, error, onAnswer, onGuess, onHint, onFinish }) {
  const questions = view.questions || [];
  const [selectedId, setSelectedId] = useState(null);
  const [confirming, setConfirming] = useState(false);
  const [popup, setPopup] = useState(null);

  const selected =
    questions.find((q) => q.question_id === selectedId) || pickDefaultTask(questions);

  // On a new mode, select its first open task. Within a mode the selection stays put,
  // so a player still sees the result of the task they just answered.
  useEffect(() => {
    setConfirming(false);
    setPopup(null);
    setSelectedId(pickDefaultTask(questions)?.question_id ?? null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view.current_mode]);
  useEffect(() => {
    if (!confirming) return undefined;
    const t = setTimeout(() => setConfirming(false), 4000);
    return () => clearTimeout(t);
  }, [confirming]);

  // Show the result, then move to the next open puzzle (or the next round).
  const nextOpen = popup && questions.find((q) => !q.closed && q.question_id !== popup.id);
  function continueOn() {
    setPopup(null);
    if (nextOpen) setSelectedId(nextOpen.question_id);
    // Skip the automatic finish near time-out, so it cannot close the following round.
    else if (remaining > 5) onFinish();
  }
  const continueRef = useRef(continueOn);
  continueRef.current = continueOn;
  useEffect(() => {
    if (!popup) return undefined;
    const t = setTimeout(() => continueRef.current(), 2500);
    return () => clearTimeout(t);
  }, [popup]);

  const modePoints = questions.reduce((t, q) => t + (q.points_awarded || 0), 0);
  const totalSoFar = sumPoints(view.modes);
  const low = remaining <= 30;
  const modeName = MODE_NAMES[view.current_mode - 1];

  return (
    <section className="ws-game">
      <div className="ws-header">
        <div>
          <div className="section-kicker">ARENA 02 / THE WORDSMITH</div>
          <h1 className="ws-mode-title">{modeName}</h1>
          <p className="ws-sub">Mode {view.current_mode} of {view.mode_count}</p>
        </div>
        <div className="ws-clock" aria-live="off">
          <span>TIME LEFT</span>
          <strong className={`ws-timer ${low ? "is-low" : ""}`}>{formatTime(remaining)}</strong>
        </div>
      </div>

      <ModeTrack modes={view.modes} />

      <div className="ws-score-row">
        <span>MODE POINTS <strong>{modePoints}</strong></span>
        <span>TOTAL SO FAR <strong>{totalSoFar}</strong> / 1050</span>
      </div>

      {error && view.current_mode !== 2 && <div className="alert error" role="alert">{error}</div>}

      <div className="ws-chips" role="group" aria-label="Tasks in this mode">
        {questions.map((q) => (
          <button
            key={q.question_id}
            type="button"
            className={`ws-chip ${q.closed ? "is-closed" : ""}`}
            aria-pressed={selected?.question_id === q.question_id}
            onClick={() => setSelectedId(q.question_id)}
          >
            {q.position}
            <span className="ws-chip-diff">{q.difficulty[0].toUpperCase()}</span>
          </button>
        ))}
      </div>

      {selected && (
        <div className="ws-panel ws-stage">
          {view.current_mode === 2
            ? <WordleTask key={selected.question_id} question={selected} busy={busy} error={error} locked={!!popup} onGuess={onGuess} onHint={onHint}
                onSolved={(id, result) => setPopup({ id, solved: result.solved, points: result.points_awarded })} />
            : <TypedTask key={selected.question_id} question={selected} busy={busy} locked={!!popup} onAnswer={onAnswer} onHint={onHint}
                onSolved={(id, result) => setPopup({ id, solved: result.solved, points: result.points_awarded })} />}
        </div>
      )}

      {popup && (
        <div className="ws-overlay" role="dialog" aria-modal="true" aria-label="Puzzle result">
          <div className={`ws-popup ${popup.solved ? "good" : ""}`}>
            <h2>{popup.solved ? "Correct!" : view.current_mode === 2 ? "Out of guesses" : "Not correct"}</h2>
            <p className="ws-popup-points">+{popup.points} points</p>
            <p>Total: {totalSoFar} / 1050</p>
            <button type="button" className="button button-red" autoFocus onClick={continueOn}>
              {nextOpen ? "NEXT QUESTION" : view.current_mode === view.mode_count ? "SEE RESULTS" : "NEXT ROUND"}
            </button>
          </div>
        </div>
      )}

      <div className="ws-finish">
        <button
          type="button"
          className="button button-ghost"
          disabled={busy}
          onClick={() => (confirming ? onFinish() : setConfirming(true))}
        >
          {confirming ? "TAP AGAIN TO FINISH THIS MODE" : "FINISH THIS MODE EARLY"}
        </button>
        <p className="ws-note">Unanswered tasks score zero. The next mode starts immediately.</p>
      </div>
    </section>
  );
}
