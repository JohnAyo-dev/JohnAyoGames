import { useEffect, useRef, useState } from "react";
import { KEY_ROWS, letterStatuses } from "../logic/keyboard.js";

const MAX_GUESSES = 6;

export default function WordleTask({ question, busy, onGuess, onHint }) {
  const [draft, setDraft] = useState("");
  const open = !question.closed;
  const guesses = question.guesses || [];
  const statuses = letterStatuses(guesses);

  // Keep the latest handler in a ref so the keyboard listener never acts on stale state.
  const handlerRef = useRef(null);
  handlerRef.current = (key) => {
    if (!open || busy) return;
    if (key === "BACK" || key === "Backspace") { setDraft((d) => d.slice(0, -1)); return; }
    if (key === "ENTER" || key === "Enter") { submit(); return; }
    if (/^[a-zA-Z]$/.test(key)) setDraft((d) => (d.length < 5 ? (d + key).toLowerCase() : d));
  };

  async function submit() {
    if (!open || busy || draft.length !== 5) return;
    const ok = await onGuess(question.question_id, draft);
    if (ok) setDraft("");
  }

  useEffect(() => {
    if (!open) return undefined;
    const listener = (event) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      if (event.key === "Enter" || event.key === "Backspace" || /^[a-zA-Z]$/.test(event.key)) {
        event.preventDefault();
        handlerRef.current(event.key);
      }
    };
    window.addEventListener("keydown", listener);
    return () => window.removeEventListener("keydown", listener);
  }, [open]);

  const rows = Array.from({ length: MAX_GUESSES }, (_, i) => guesses[i] || null);
  const remaining = Math.max(0, MAX_GUESSES - guesses.length);

  return (
    <div className="ws-task">
      <div className="ws-meta">
        <span className={`ws-badge diff-${question.difficulty}`}>{question.difficulty.toUpperCase()}</span>
        <span>{question.points} PTS</span>
        <span>{open ? `${remaining} GUESSES LEFT` : "FINISHED"}</span>
      </div>
      <p className="ws-prompt">{question.prompt}</p>

      <div className="ws-board" aria-label="Wordle board">
        {rows.map((row, r) => {
          const isDraftRow = open && r === guesses.length;
          return (
            <div className="ws-row" key={r}>
              {[0, 1, 2, 3, 4].map((c) => {
                if (row) {
                  return <span key={c} className={`ws-tile ${row.feedback[c]}`}>{row.guess[c].toUpperCase()}</span>;
                }
                const letter = isDraftRow ? draft[c] || "" : "";
                return <span key={c} className="ws-tile">{letter.toUpperCase()}</span>;
              })}
            </div>
          );
        })}
      </div>

      {(
        <div className="ws-keys" aria-label="On-screen keyboard">
          {KEY_ROWS.map((row, i) => (
            <div className="ws-keyrow" key={i}>
              {row.map((key) => {
                const wide = key === "ENTER" || key === "BACK";
                const status = wide ? "" : statuses[key] || "";
                const label = key === "BACK" ? "⌫" : key === "ENTER" ? "ENTER" : key.toUpperCase();
                return (
                  <button
                    key={key}
                    type="button"
                    className={`ws-key ${wide ? "wide" : ""} ${status}`}
                    onClick={() => (key === "ENTER" ? submit() : handlerRef.current(key))}
                    disabled={busy || !open}
                    aria-label={key === "BACK" ? "Delete" : key === "ENTER" ? "Submit guess" : key.toUpperCase()}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          ))}
        </div>
      )}

      {open && !question.hint_used && (
        <button className="button button-ghost ws-hint-btn" type="button" onClick={() => onHint(question.question_id)} disabled={busy}>
          USE HINT (-{question.hint_deduction} PTS)
        </button>
      )}
      {question.hint_used && question.hint && <p className="ws-hint">Hint: {question.hint}</p>}

      {question.closed && (
        <div className={`ws-feedback ${question.correct ? "good" : ""}`} role="status" aria-live="polite">
          {question.correct ? `Solved. +${question.points_awarded} points.` : "Out of guesses. No points for this puzzle."}
        </div>
      )}
    </div>
  );
}
