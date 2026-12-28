import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Award, Gamepad2, Trophy } from "lucide-react";
import { useAuth } from "../../contexts/AuthContext.jsx";
import { rosterFor } from "../../roster.js";
import { isSupabaseConfigured, supabase } from "../../supabase.js";

export default function PlayerDashboard() {
  const { profile, signOut } = useAuth();
  const seat = rosterFor(profile);
  const navigate = useNavigate();
  const [games, setGames] = useState([]);
  const [scores, setScores] = useState([]);
  const [rank, setRank] = useState("-");
  const [totalPoints, setTotalPoints] = useState("-");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    async function load() {
      if (!supabase || !isSupabaseConfigured || !profile?.id) {
        if (active) setLoading(false);
        return;
      }
      const [gamesRes, scoresRes, boardRes] = await Promise.all([
        supabase.from("games").select("id,slug,title,category,description,max_points,config").eq("status", "published").order("day_number", { ascending: true }),
        supabase.from("scores").select("game_id,points,verified_at").eq("player_id", profile.id),
        supabase.from("leaderboard").select("rank,total_points").eq("username", profile.username).maybeSingle()
      ]);
      if (!active) return;
      setGames(gamesRes.data || []);
      setScores(scoresRes.data || []);
      if (boardRes.data) {
        setRank(String(boardRes.data.rank).padStart(2, "0"));
        setTotalPoints(boardRes.data.total_points ?? 0);
      } else {
        setRank("-");
        setTotalPoints(0);
      }
      setLoading(false);
    }
    load();
    return () => { active = false; };
  }, [profile?.id, profile?.username]);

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
      <article><Trophy/><strong>{totalPoints}</strong><span>TOURNAMENT POINTS</span></article>
      <article><Award/><strong>{rank}</strong><span>CURRENT RANK</span></article>
      <article><Gamepad2/><strong>{scores.length}</strong><span>CHALLENGES PLAYED</span></article>
    </div>
    {loading ? <div className="empty-state"><Gamepad2/><h3>LOADING CHALLENGES...</h3></div>
      : games.length === 0
        ? <div className="empty-state"><Gamepad2/><h3>THE FIRST CHALLENGE IS ALMOST HERE.</h3><p>Your active games and submissions will appear here when the tournament administrator publishes them.</p></div>
        : <div className="challenge-list">
            {games.map(game => {
              const score = scores.find(s => s.game_id === game.id);
              const slugPath = game.slug === "trivia" ? "/trivia" : "/trivia";
              return <article className="challenge-card" key={game.id}>
                <div>
                  <span className="section-kicker">{game.category?.toUpperCase()} / {game.max_points} POSSIBLE POINTS</span>
                  <h3>{game.title}</h3>
                  <p>{game.description}</p>
                  {score && <div className="quiz-saved">Verified score: <strong>{score.points} / {game.max_points}</strong></div>}
                </div>
                <Link className="button button-red" to={slugPath}>{score ? "VIEW RESULT" : "PLAY NOW"}</Link>
              </article>;
            })}
          </div>}
    <button className="button button-ghost" onClick={handleSignOut}>SIGN OUT</button>
  </main>;
}
