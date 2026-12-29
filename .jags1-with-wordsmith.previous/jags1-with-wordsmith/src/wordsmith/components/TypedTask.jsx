import { useState } from "react";

export default function TypedTask({ question, busy, locked, onAnswer, onHint, onSolved }) {
  const [text, setText] = useState("");
  const open = !question.closed;

  async function submit() {
    const value = text.trim();
    if (!open || busy || locked || !value) return;
    const result = await onAnswer(question.question_id, value);
    if (!result) return;
    setText("");
    onSolved(question.question_id, { solved: result.correct, points_awarded: result.points_awarded });
  }

  return (
    <div className="ws-task">
      <div className="ws-meta">
        <span className={`ws-badge diff-${question.difficulty}`}>{question.difficulty.toUpperCase()}</span>
        <span>{question.points} PTS</span>
        <span>HINT COSTS {question.hint_deduction}</span>
      </div>
      <p className="ws-prompt">{question.prompt}</p>

      {open && (
        <div className="ws-input-row">
          <input
            className="ws-input"
            value={text}
            autoFocus
            enterKeyHint="go"
            onKeyDown={(e) => { if (e.key === "Enter" && !e.nativeEvent.isComposing) { e.preventDefault(); submit(); } }}
            onChange={(e) => setText(e.target.value)}
            aria-label="Your answer"
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            maxLength={60}
            readOnly={busy}
          />
          <button className="button button-red" type="button" onClick={submit} disabled={busy || !text.trim()}>SUBMIT</button>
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
          {question.correct
            ? `Correct. +${question.points_awarded} points.`
            : "No points for this task."}
        </div>
      )}
    </div>
  );
}
