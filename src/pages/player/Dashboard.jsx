import { useNavigate } from "react-router-dom";
import { Award, Gamepad2, Trophy } from "lucide-react";
import { useAuth } from "../../contexts/AuthContext.jsx";
import { rosterFor } from "../../roster.js";

export default function PlayerDashboard() {
  const { profile, signOut } = useAuth();
  const seat = rosterFor(profile);
  const navigate = useNavigate();

  async function handleSignOut() {
    await signOut();
    navigate("/login", { replace: true });
  }

  return <main className="dashboard-page">
    <div className="section-kicker">PLAYER DASHBOARD / SEASON 01</div>
    <h1>YOUR ARENA.</h1>
    <div className="dashboard-card">
      <div>
        <span className="section-kicker">PLAYER IDENTITY {seat ? `/ NO. ${seat.number}` : ""}</span>
        <h2>{profile?.full_name || profile?.display_name || "Player"}</h2>
        <p>@{profile?.username} · {profile?.player_id || "ID PENDING"}</p>
      </div>
      <span className="player-tag">{String(profile?.status || "active").toUpperCase()}</span>
    </div>
    <div className="dashboard-grid">
      <article><Trophy/><strong>-</strong><span>TOURNAMENT POINTS</span></article>
      <article><Award/><strong>-</strong><span>CURRENT RANK</span></article>
      <article><Gamepad2/><strong>0</strong><span>CHALLENGES PLAYED</span></article>
    </div>
    <div className="empty-state"><Gamepad2/><h3>THE FIRST CHALLENGE IS ALMOST HERE.</h3><p>Your active games and submissions will appear here when the tournament administrator publishes them.</p></div>
    <button className="button button-ghost" onClick={handleSignOut}>SIGN OUT</button>
  </main>;
}
