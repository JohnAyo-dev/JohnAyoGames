import { Link } from "react-router-dom";
import { MAX_INTERNAL, MAX_TOURNAMENT, formatTime } from "../logic/format.js";

export default function ResultsPanel({ view }) {
  return (
    <section className="ws-panel ws-results">
      <div className="section-kicker">ARENA 02 / FINAL RESULT</div>
      <h1 className="ws-title">THE<br /><em>RESULTS.</em></h1>

      <div className="ws-result-grid">
        <div><span>INTERNAL SCORE</span><strong>{view.internal_score}</strong><em>of {MAX_INTERNAL}</em></div>
        <div><span>TOURNAMENT SCORE</span><strong>{view.tournament_score}</strong><em>of {MAX_TOURNAMENT}</em></div>
        <div><span>PERFORMANCE</span><strong>{view.performance_percent}%</strong><em>internal</em></div>
        <div><span>TIME TAKEN</span><strong>{formatTime(view.completion_seconds)}</strong><em>mm:ss</em></div>
      </div>

      <table className="ws-results-table">
        <thead><tr><th scope="col">MODE</th><th scope="col">POINTS</th></tr></thead>
        <tbody>
          {view.modes.map((m) => (
            <tr key={m.mode}><td>{String(m.mode).padStart(2, "0")} {m.name}</td><td>{m.points}</td></tr>
          ))}
        </tbody>
      </table>

      <ul className="ws-stats">
        <li>Correct tasks <strong>{view.correct}</strong></li>
        <li>Incorrect tasks <strong>{view.incorrect}</strong></li>
        <li>Unanswered tasks <strong>{view.unanswered}</strong></li>
        <li>Hints used <strong>{view.hints_used}</strong></li>
      </ul>

      <p className="ws-note">Your tournament score is recorded on the leaderboard automatically.</p>
      <Link className="button button-red" to="/leaderboard">VIEW THE LEADERBOARD</Link>
    </section>
  );
}
