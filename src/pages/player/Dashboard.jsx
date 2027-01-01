import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ArrowRight, Award, Gamepad2, Trophy } from "lucide-react";
import { useAuth } from "../../contexts/AuthContext.jsx";
import { rosterFor } from "../../roster.js";
import { isSupabaseConfigured, supabase } from "../../supabase.js";
import { LeaderboardSkeleton } from "../../components/common/LoadingSkeletons.jsx";
import RankChangeIndicator, { RANK_HISTORY_KEY, readSavedRanks } from "../../components/common/RankChangeIndicator.jsx";

export default function PlayerDashboard() {
  const { profile, signOut } = useAuth();
  const seat = rosterFor(profile);
  const navigate = useNavigate();
  const [games, setGames] = useState([]);
  const [scores, setScores] = useState([]);
  const [leaderboard, setLeaderboard] = useState([]);
  const [prevRanks] = useState(readSavedRanks);
  const [loading, setLoading] = useState(true);
  const [pageError, setPageError] = useState("");
  const [leaderboardError, setLeaderboardError] = useState("");

  useEffect(() => {
    let active = true;
    async function load() {
      if (!supabase || !isSupabaseConfigured || !profile?.id) {
        if (active) {
          setPageError("Your competition data is not connected right now.");
          setLeaderboardError("Standings are unavailable until Supabase is connected.");
          setLoading(false);
        }
        return;
      }

      const [gamesRes, scoresRes, leaderboardRes] = await Promise.all([
        supabase.from("games")
          .select("id,slug,title,category,description,max_points,config")
          .eq("status", "published")
          .order("day_number", { ascending: true }),
        supabase.from("scores")
          .select("game_id,points,verified_at")
          .eq("player_id", profile.id)
          .not("verified_at", "is", null),
        supabase.from("leaderboard")
          .select("rank,username,total_points,games_scored,first_place_finishes")
          .order("rank", { ascending: true })
          .order("username", { ascending: true })
      ]);
      let leaderboardRows = leaderboardRes.data || [];
      let leaderboardLoadError = leaderboardRes.error;
      if (leaderboardLoadError) {
        const fallback = await supabase.from("leaderboard_precise")
          .select("rank,username,total_points,games_scored,first_place_finishes")
          .order("rank", { ascending: true })
          .order("username", { ascending: true });
        leaderboardRows = fallback.data || [];
        leaderboardLoadError = fallback.error;
      }

      if (!active) return;
      setGames(gamesRes.data || []);
      setScores(scoresRes.data || []);
      setLeaderboard(leaderboardRows);
      setPageError(gamesRes.error || scoresRes.error
        ? "Some player-home data could not be loaded. Try refreshing the page."
        : "");
      setLeaderboardError(leaderboardLoadError
        ? "Official standings could not be loaded. Try again shortly."
        : "");
      setLoading(false);
    }
    load().catch(() => {
      if (!active) return;
      setPageError("Your player-home data could not be loaded. Check your connection and try again.");
      setLeaderboardError("Official standings could not be loaded. Try again shortly.");
      setLoading(false);
    });
    return () => { active = false; };
  }, [profile?.id]);

  const leaderboardRankSnapshot = leaderboard.map(row => `${row.username}:${row.rank}`).join("|");
  useEffect(() => {
    if (!leaderboardRankSnapshot) return;
    const current = {};
    leaderboard.forEach(row => { current[row.username] = Number(row.rank); });
    try { localStorage.setItem(RANK_HISTORY_KEY, JSON.stringify(current)); } catch {}
  }, [leaderboardRankSnapshot]);

  const playerStanding = leaderboard.find(row =>
    String(row.username).toLowerCase() === String(profile?.username || "").toLowerCase()
  );
  const challengeGames = [...games];
  if (!challengeGames.some(game => game.slug === "draw-and-guess")) challengeGames.push({
    id: "draw-and-guess-preview", slug: "draw-and-guess-preview", title: "Draw & Guess",
    category: "GAME 03 / SOLO PREVIEW",
    description: "Try the drawing tools and 18 demo guesses on your own. Real tournament play opens when Game 03 is published.",
    max_points: 100, preview: true
  });
  if (!challengeGames.some(game => game.slug === "reflex")) challengeGames.push({
    id: "reflex-preview", slug: "reflex", title: "REFLEX", category: "GAME 04 / COMPETITION GATED",
    description: "Six sequential stages with two server-recorded attempts each. Official play opens after benchmark calibration and organiser launch.",
    max_points: 600, preview: true
  });
  const hasAnyVerifiedScores = leaderboard.some(row => Number(row.games_scored || 0) > 0);
  const totalPoints = playerStanding ? Number(playerStanding.total_points || 0) : 0;
  const rank = playerStanding ? String(playerStanding.rank).padStart(2, "0") : "-";

  async function handleSignOut() {
    await signOut();
    navigate("/login", { replace: true });
  }

  return <main className="player-home">
    <header className="player-home-nav">
      <Link to="/" className="brand"><span className="brand-mark">JG</span><span>JOHNAYO <b>GAMES</b></span></Link>
      <nav aria-label="Player home navigation">
        <Link to="/leaderboard">STANDINGS</Link>
        <a href="/games.html">GAMES</a>
        <a href="/about.html">ABOUT</a>
        <button type="button" onClick={handleSignOut}>SIGN OUT</button>
      </nav>
    </header>

    <section className="player-home-hero">
      <div>
        <div className="section-kicker">PLAYER HOME / SEASON 01 {seat ? `/ NO. ${seat.number}` : ""}</div>
        <h1>WELCOME TO<br/><em>YOUR ARENA.</em></h1>
        <p>Good to have you here, <strong>{profile?.full_name || profile?.display_name || profile?.username}</strong>. Track your verified results, check the field, and jump into the next published challenge.</p>
      </div>
      <div className="player-home-id"><span>PLAYER ID</span><strong>{profile?.player_id || "ID PENDING"}</strong><span>@{profile?.username}</span></div>
    </section>

    {pageError && <div className="alert error player-home-alert" role="alert">{pageError}</div>}

    <section className="player-home-metrics" aria-label="Your season statistics">
      <article><Trophy/><span>VERIFIED POINTS</span><strong>{loading ? <i className="player-value-skeleton" aria-hidden="true"/> : totalPoints}</strong></article>
      <article><Award/><span>OVERALL RANK</span><strong>{loading ? <i className="player-value-skeleton" aria-hidden="true"/> : rank}</strong></article>
      <article><Gamepad2/><span>CHALLENGES COMPLETED</span><strong>{loading ? <i className="player-value-skeleton" aria-hidden="true"/> : scores.length}</strong></article>
    </section>

    <div className="player-home-columns">
      <section className="player-home-section player-challenges-section">
        <div className="player-home-section-head">
          <div><div className="section-kicker">THE ARENA / LIVE</div><h2>CHALLENGES.</h2></div>
          <a className="player-text-link" href="/games.html">EXPLORE GAMES <ArrowRight size={15}/></a>
        </div>
        {loading ? <div className="player-challenge-loading" aria-label="Loading challenges">
          <span/><span/><span/>
        </div> : <>
          {games.length === 0 && <div className="player-home-empty">
            <Gamepad2/><h3>NO LIVE CHALLENGES YET.</h3>
            <p>Try the Game 03 solo preview while you wait for the next published arena.</p>
          </div>}
          <div className="player-challenge-list">
          {challengeGames.map((game, index) => {
            const score = game.preview ? null : scores.find(item => item.game_id === game.id);
            const canPlay = ["trivia", "wordsmith", "draw-and-guess", "reflex"].includes(game.slug);
            const gameRoute = game.slug === "wordsmith" ? "/wordsmith" : game.slug === "draw-and-guess" ? "/draw-and-guess" : game.slug === "reflex" ? "/reflex/stages" : "/trivia";
            return <article className={`player-challenge-row${game.preview ? " player-challenge-preview" : ""}`} key={game.id}>
              <div className="player-challenge-index">{game.preview ? (game.slug === "reflex" ? "04" : "03") : String(game.day_number || index + 1).padStart(2, "0")}</div>
              <div className="player-challenge-copy">
                <span className="section-kicker">{game.preview ? game.category : `${game.category?.toUpperCase()} / ${game.max_points} POINTS`}</span>
                <h3>{game.title}</h3>
                <p>{game.description}</p>
                {score && <span className="player-score-label">VERIFIED RESULT: {score.points} / {game.max_points}</span>}
              </div>
              {game.preview && game.slug !== "reflex"
                ? <a className="button button-ghost" href="/jags-game03/preview.html">TRY SOLO PREVIEW <ArrowRight size={15}/></a>
                : canPlay
                ? <Link className={`button ${game.preview ? "button-ghost" : "button-red"}`} to={gameRoute}>{game.preview ? "VIEW GAME" : score ? "VIEW RESULT" : "PLAY NOW"} <ArrowRight size={15}/></Link>
                : <a className="button button-ghost" href="/games.html">GAME INFO <ArrowRight size={15}/></a>}
            </article>;
          })}
          </div>
        </>}
      </section>

      <aside className="player-home-explore">
        <div className="section-kicker">BEYOND YOUR DASHBOARD</div>
        <h2>EXPLORE<br/><em>THE SEASON.</em></h2>
        <p>See the arenas, revisit the championship details, or follow the public standings.</p>
        <div className="player-explore-links">
          <Link to="/leaderboard"><span>01</span><strong>FULL LEADERBOARD</strong><ArrowRight size={16}/></Link>
          <a href="/games.html"><span>02</span><strong>ALL SIX GAME ARENAS</strong><ArrowRight size={16}/></a>
          <a href="/about.html"><span>03</span><strong>ABOUT SEASON 01</strong><ArrowRight size={16}/></a>
          <Link to="/"><span>04</span><strong>PUBLIC HOME PAGE</strong><ArrowRight size={16}/></Link>
        </div>
      </aside>
    </div>

    <section className="player-home-section player-home-standings">
      <div className="player-home-section-head">
        <div><div className="section-kicker">SEASON 01 / OFFICIAL STANDINGS</div><h2>THE FIELD.</h2></div>
        <Link className="player-text-link" to="/leaderboard">OPEN FULL TABLE <ArrowRight size={15}/></Link>
      </div>
      {leaderboardError && <div className="alert error" role="alert">{leaderboardError}</div>}
      {loading ? <LeaderboardSkeleton /> : leaderboardError ? null : !hasAnyVerifiedScores
        ? <div className="player-home-empty"><Trophy/><h3>THE TABLE IS READY.</h3><p>Verified results will show here after the first challenge has been scored.</p></div>
        : <div className="player-home-table-wrap"><table className="player-home-table">
            <thead><tr><th>RANK</th><th>PLAYER</th><th>POINTS</th><th>ROUNDS</th></tr></thead>
            <tbody>{leaderboard.map(row => {
              const ownRow = String(row.username).toLowerCase() === String(profile?.username || "").toLowerCase();
              return <tr key={row.username} className={`${Number(row.rank) <= 3 ? "player-home-podium" : ""}${ownRow ? " player-home-own-row" : ""}`}>
                <td><span className="leaderboard-rank">{String(row.rank).padStart(2, "0")}</span><RankChangeIndicator currentRank={Number(row.rank)} previousRank={prevRanks[row.username]}/></td>
                <td><strong>@{row.username}</strong>{ownRow && <span className="player-you-label">YOU</span>}</td>
                <td className="leaderboard-points">{Number(row.total_points || 0)}</td>
                <td>{Number(row.games_scored || 0)}</td>
              </tr>;
            })}</tbody>
          </table></div>}
    </section>

    <footer className="player-home-footer"><span>JOHNAYO GAMES <b>SEASON 01</b></span><span>DIFFERENT LOCATIONS. DIFFERENT SCHEDULES. ONE LEADERBOARD.</span></footer>
  </main>;
}
