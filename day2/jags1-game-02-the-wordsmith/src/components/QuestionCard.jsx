import { useState } from "react";
import { Lightbulb } from "lucide-react";
import WordleBoard from "./WordleBoard.jsx";

export default function QuestionCard({ question, mode, disabled, onAnswer, onHint, onGuess }) {
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const isWordle = mode === 2;
  const closed = question.closed;

  async function handleAnswer(event) {
    event.preventDefault();
    const value = input.trim();
    if (!value || busy || closed || disabled) return;
    setBusy(true);
    setNotice("");
    try {
      const result = await onAnswer(question.question_id, value);
      setNotice(result?.correct ? `Correct · +${result.points_awarded} pts` : "Not the answer · 0 pts");
      if (result?.correct) setInput("");
    } catch (err) {
      setNotice(err.message || "Could not submit answer.");
    } finally {
      setBusy(false);
    }
  }

  async function handleGuess(questionId, guess) {
    if (busy || closed || disabled) return;
    setBusy(true);
    setNotice("");
    try {
      const result = await onGuess(questionId, guess);
      if (result?.solved) setNotice(`Solved · +${result.points_awarded} pts`);
      else if (result?.closed) setNotice("Out of guesses · 0 pts");
    } catch (err) {
      setNotice(err.message || "Could not submit guess.");
    } finally {
      setBusy(false);
    }
  }

  async function handleHint() {
    if (busy || closed || disabled || question.hint_used) return;
    setBusy(true);
    setNotice("");
    try {
      await onHint(question.question_id);
    } catch (err) {
      setNotice(err.message || "Could not reveal hint.");
    } finally {
      setBusy(false);
    }
  }

  return <article className={`ws-card ${closed ? (question.correct ? "ws-card-correct" : "ws-card-closed") : ""}`}>
    <div className="ws-card-head">
      <span className="ws-card-index">TASK {String(question.position).padStart(2, "0")}</span>
      <span className={`ws-difficulty ws-difficulty-${question.difficulty}`}>{question.difficulty.toUpperCase()} · {question.points} PTS</span>
    </div>
    <p className="ws-prompt">{question.prompt}</p>
    {question.hint_used && question.hint && <div className="ws-hint"><Lightbulb size={15}/><span>{question.hint} <em>(-{question.hint_deduction} pts)</em></span></div>}
    {isWordle
      ? <WordleBoard question={question} disabled={disabled || busy} onSubmit={handleGuess}/>
      : <form className="ws-answer-form" onSubmit={handleAnswer}>
        <input
          type="text"
          value={input}
          onChange={e => setInput(e.target.value)}
          placeholder={closed ? (question.correct ? "Correct" : "Closed") : "Type your answer"}
          autoComplete="off"
          spellCheck="false"
          disabled={closed || disabled || busy}
          maxLength={60}
        />
        <button className="button button-red" type="submit" disabled={closed || disabled || busy || !input.trim()}>SUBMIT</button>
      </form>}
    <div className="ws-card-foot">
      <div className="ws-card-status">
        {closed && <span className={question.correct ? "ws-status-correct" : "ws-status-missed"}>
          {question.correct ? `CORRECT · +${question.points_awarded} PTS` : "0 PTS"}
        </span>}
        {notice && !closed && <span className="ws-notice">{notice}</span>}
      </div>
      {!closed && <button
        type="button"
        className="ws-hint-button"
        onClick={handleHint}
        disabled={disabled || busy || question.hint_used}
      ><Lightbulb size={14}/> {question.hint_used ? "HINT USED" : `HINT (-${question.hint_deduction} PTS)`}</button>}
    </div>
  </article>;
}
