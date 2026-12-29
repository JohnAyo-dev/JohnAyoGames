import { useCallback, useEffect, useState } from "react";
import { LETTERS } from "../modes/modeConfig.js";

export default function WordleBoard({ question, disabled, onSubmit }) {
  const [draft, setDraft] = useState("");
  const answerDisabled = disabled || question.closed;
  const guesses = Array.isArray(question.guesses) ? question.guesses : [];

  const keyStates = {};
  for (const entry of guesses) {
    const letters = String(entry.guess || "").split("");
    (entry.feedback || []).forEach((state, i) => {
      const letter = letters[i];
      if (!letter) return;
      if (state === "correct" || keyStates[letter] === "correct") keyStates[letter] = "correct";
      else if (state === "present" && keyStates[letter] !== "correct") keyStates[letter] = "present";
      else if (!keyStates[letter]) keyStates[letter] = "absent";
    });
  }

  const submitGuess = useCallback(() => {
    if (answerDisabled || draft.length !== 5) return;
    onSubmit(question.question_id, draft);
    setDraft("");
  }, [answerDisabled, draft, onSubmit, question.question_id]);

  useEffect(() => {
    if (answerDisabled) return;
    function onKey(event) {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      const tag = document.activeElement?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA") return;
      if (/^[a-zA-Z]$/.test(event.key)) {
        setDraft(prev => prev.length < 5 ? prev + event.key.toLowerCase() : prev);
      } else if (event.key === "Backspace") {
        setDraft(prev => prev.slice(0, -1));
      } else if (event.key === "Enter") {
        event.preventDefault();
        submitGuess();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [answerDisabled, submitGuess]);

  const rows = Array.from({ length: 6 }, (_, rowIndex) => {
    const entry = guesses[rowIndex];
    if (entry) return { letters: String(entry.guess || "").split(""), states: entry.feedback || [] };
    if (rowIndex === guesses.length && !question.closed) {
      return { letters: draft.padEnd(5, " ").split(""), states: Array(5).fill("draft") };
    }
    return { letters: Array(5).fill(""), states: Array(5).fill("empty") };
  });

  return <div className="ws-wordle">
    <div className="ws-wordle-remaining">
      {question.closed
        ? (question.correct ? "SOLVED" : "CLOSED")
        : `${Math.max(0, 6 - guesses.length)} GUESSES REMAINING`}
    </div>
    <div className="ws-wordle-grid" aria-label="Wordle guesses">
      {rows.map((row, r) => <div className="ws-wordle-row" key={r}>
        {row.letters.map((letter, c) => {
          const state = row.states[c] || "empty";
          const shown = state === "draft" && !letter.trim() ? "" : letter;
          return <span className={`ws-tile ws-tile-${state}`} key={c}>{shown ? shown.toUpperCase() : ""}</span>;
        })}
      </div>)}
    </div>
    {!answerDisabled && <div className="ws-wordle-controls">
      <div className="ws-wordle-keyboard">
        {LETTERS.split("").map(letter => <button
          type="button"
          key={letter}
          className={`ws-key ${keyStates[letter.toLowerCase()] ? "ws-key-" + keyStates[letter.toLowerCase()] : ""}`}
          onClick={() => setDraft(prev => prev.length < 5 ? prev + letter.toLowerCase() : prev)}
        >{letter}</button>)}
      </div>
      <div className="ws-wordle-actions">
        <button type="button" className="ws-key ws-key-wide" onClick={() => setDraft(prev => prev.slice(0, -1))}>DELETE</button>
        <button type="button" className="ws-key ws-key-wide ws-key-enter" onClick={submitGuess} disabled={draft.length !== 5}>ENTER</button>
      </div>
    </div>}
  </div>;
}
