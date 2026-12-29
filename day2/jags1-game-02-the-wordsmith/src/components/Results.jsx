import { Link } from "react-router-dom";
import { Trophy } from "lucide-react";

function fmtDuration(sec) {
  const value = Math.max(0, Math.floor(Number(sec) || 0));
  const h = Math.floor(value / 3600);
  const m = Math.floor((value % 3600) / 60);
  const s = value % 60;
  return (h ? String(h).padStart(2, "0") + ":" : "") +
    String(m).padStart(2, "0") + ":" + String(s).padStart(2, "0");
}

export default function Results({ state, profile }) {
  const identity = [profile?.display_name || profile?.full_name, profile?.player_id, profile?.username]
    .filter(Boolean).join(" · ");

  return <div className="ws-panel ws-results">
    <div className="ws-panel-head">
      <div className="section-kicker">RUN COMPLETE / VERIFIED RESULT</div>
      <h2>WORDSMITH<br/><em>FINISHED.</em></h2>
      {identity && <p className="ws-result-identity">PLAYER: <strong>{identity}</strong></p>}
      <p>Your score has been recorded for Season 01.</p>
    </div>
    <div className="ws-result-hero">
      <div><strong>{state.tournament_score ?? 0}</strong><span>TOURNAMENT POINTS / 80</span></div>
      <div><strong>{state.internal_score ?? 0}</strong><span>INTERNAL SCORE / 1050</span></div>
      <div><strong>{state.performance_percent ?? 0}%</strong><span>PERFORMANCE</span></div>
    </div>
    <div className="ws-mode-breakdown">
      {(state.modes || []).map(m => <div className="ws-breakdown-row" key={m.mode}>
        <span>{String(m.mode).padStart(2, "0")} · {m.name}</span>
        <strong>{m.points} PTS</strong>
      </div>)}
    </div>
    <div className="ws-scoring-note">
      <div><strong>{state.correct ?? 0}</strong><span>CORRECT</span></div>
      <div><strong>{state.incorrect ?? 0}</strong><span>INCORRECT</span></div>
      <div><strong>{state.unanswered ?? 0}</strong><span>UNANSWERED</span></div>
      <div><strong>{state.hints_used ?? 0}</strong><span>HINTS USED</span></div>
      <div><strong>{fmtDuration(state.completion_seconds)}</strong><span>COMPLETION TIME</span></div>
    </div>
    <div className="ws-result-actions">
      <Link className="button button-red" to="/leaderboard">VIEW LEADERBOARD <Trophy size={16}/></Link>
      <Link className="button button-ghost" to="/player/dashboard">PLAYER DASHBOARD</Link>
    </div>
  </div>;
}
