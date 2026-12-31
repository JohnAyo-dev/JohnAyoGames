import { useEffect, useState } from "react";
import { Link, Navigate, Route, Routes } from "react-router-dom";
import { lazy, Suspense } from "react";
import {
  ArrowRight, Bell, CalendarDays, ChevronRight, Gamepad2,
  Globe2, LockKeyhole, ShieldCheck, Trophy
} from "lucide-react";
import { isSupabaseConfigured, supabase } from "./supabase";
import { AuthProvider } from "./contexts/AuthContext.jsx";
import ProtectedRoute from "./routes/ProtectedRoute.jsx";
const Login = lazy(() => import("./pages/Login.jsx"));
const Trivia = lazy(() => import("./pages/Trivia.jsx"));
const Wordsmith = lazy(() => import("./pages/Wordsmith.jsx"));
const DrawGuess = lazy(() => import("./pages/DrawGuess.jsx"));
const Reflex = lazy(() => import("./pages/Reflex.jsx"));
const ReflexStagePlay = lazy(() => import("./pages/reflex/StagePlay.jsx"));
const ReflexStageHub = lazy(() => import("./pages/reflex/StageHub.jsx"));
const PlayerDashboard = lazy(() => import("./pages/player/Dashboard.jsx"));
const AdminDashboard = lazy(() => import("./pages/admin/Dashboard.jsx"));
import { LeaderboardSkeleton } from "./components/common/LoadingSkeletons.jsx";
import RankChangeIndicator, { RANK_HISTORY_KEY, readSavedRanks } from "./components/common/RankChangeIndicator.jsx";

const games = [
  { n: "01", title: "Trivia", desc: "Knowledge, logic and quick thinking.", type: "INDIVIDUAL" },
  { n: "02", title: "The Word Smith", desc: "Six timed modes. Thirty word challenges.", type: "INDIVIDUAL" },
  { n: "03", title: "Draw & Guess", desc: "Turn strange prompts into sketches.", type: "INDIVIDUAL" },
  { n: "04", title: "REFLEX", desc: "Six stages of reaction, speed and accuracy.", type: "INDIVIDUAL" },
  { n: "05", title: "Scavenger Hunt", desc: "Follow clues and uncover the answer.", type: "INDIVIDUAL" },
  { n: "06", title: "Strategy games", desc: "Plan carefully. Outthink the field.", type: "MIXED" }
];

function Shell({ children }) {
  return <div className="app-shell">
    <header className="topbar">
      <Link to="/" className="brand"><span className="brand-mark">JG</span><span>JOHNAYO <b>GAMES</b></span></Link>
      <nav aria-label="Main navigation"><a href="/#format">FORMAT</a><a href="/#games">GAMES</a><a href="/about.html">ABOUT</a><Link to="/announcements" className="nav-login">UPDATES</Link><Link to="/leaderboard" className="nav-login">LEADERBOARD</Link><Link to="/login" className="nav-cta">LOGIN <ArrowRight size={14}/></Link></nav>
    </header>
    {children}
    <footer><span>JOHNAYO GAMES <b>SEASON 01</b></span><span>DIFFERENT LOCATIONS. ONE LEADERBOARD.</span></footer>
  </div>;
}

function Home() {
  return <Shell>
    <main>
      <section className="hero">
        <div className="hero-noise"></div>
        <div className="hero-visual" aria-hidden="true">
          <img src="/JAGS1.webp" alt="" fetchPriority="high" decoding="async" />
          <span>SEASON 01 · OFFICIAL ART</span>
        </div>
        <div className="hero-copy">
          <div className="eyebrow"><span className="live-dot"></span> SEASON 01 — OFFICIAL ROSTER ONLY</div>
          <h1>PLAY<br/><em>TO WIN.</em></h1>
          <p className="hero-sub">Seven days. Six game arenas. One ultimate champion.</p>
          <p className="hero-body">A week-long competition for friends across different locations and time zones. Play on your schedule. Climb the leaderboard. Earn your place in the final.</p>
          <div className="hero-actions">
            <Link className="button button-red" to="/login">PLAYER LOGIN <ArrowRight size={17}/></Link>
            <a className="button button-ghost" href="#games">EXPLORE THE GAMES</a>
            <Link className="button button-ghost" to="/leaderboard">VIEW LEADERBOARD <Trophy size={16}/></Link>
          </div>
          <div className="hero-meta"><span><CalendarDays size={15}/> DEC 28, 2026 - JAN 03, 2027</span><span><Globe2 size={15}/> ONLINE — ASYNCHRONOUS</span></div>
        </div>
        <div className="hero-side">
          <div className="season-stamp"><span>THE</span><strong>01</strong><span>INAUGURAL SEASON</span></div>
          <div className="vertical-label">THE ARENA IS OPEN</div>
        </div>
        <div className="hero-bottom"><span>01 / 07 — THE OPENING ROUND</span><span>SCROLL TO ENTER <ChevronRight size={14}/></span></div>
      </section>

      <section className="stats-strip">
        <div><strong>16-24</strong><span>PLAYER TARGET</span></div>
        <div><strong>07</strong><span>DAYS OF COMPETITION</span></div>
        <div><strong>06</strong><span>GAME CATEGORIES</span></div>
        <div><strong>01</strong><span>SEASON CHAMPION</span></div>
      </section>

      <section className="section" id="format">
        <div className="section-kicker">THE FORMAT / 001</div>
        <div className="section-heading"><h2>YOUR TIME.<br/><em>YOUR GAME.</em></h2><p>No need to be online at the same time. Challenges open for a set window, so players can compete from wherever they are.</p></div>
        <div className="format-grid">
          <article><span>01</span><LockKeyhole/><h3>PRIVATE ENTRY</h3><p>Only the published Season 01 roster can sign in. No open public sign-ups.</p></article>
          <article><span>02</span><Gamepad2/><h3>PLAY ON YOUR TIME</h3><p>Complete eligible challenges within their published deadlines.</p></article>
          <article><span>03</span><Trophy/><h3>CLIMB THE TABLE</h3><p>Earn verified points and follow your position on the leaderboard.</p></article>
        </div>
      </section>

      <section className="about-strip" id="about">
        <div className="section-kicker">ABOUT THE CHAMPIONSHIP / 002</div>
        <div><h2>DIFFERENT LOCATIONS.<br/><em>ONE LEADERBOARD.</em></h2><p>JohnAyo Games brings players together for a week of asynchronous competition. Take on the published challenges, submit your work before each deadline, and earn verified points toward the Season 01 title.</p></div>
      </section>

      <section className="section games-section" id="games">
        <div className="section-kicker">THE ARENAS / 002</div>
        <div className="section-heading"><h2>SIX WAYS<br/><em>TO COMPETE.</em></h2><p>Different skills. Different formats. One overall individual ranking.</p></div>
        <div className="games-grid">{games.map(g => <article className="game-card" key={g.n}><div className="game-card-top"><span>{g.n}</span><span>{g.type}</span></div><h3>{g.title}</h3><p>{g.desc}</p><div className="card-line"></div></article>)}</div>
      </section>

      <section className="closing-cta">
        <div className="section-kicker">YOUR PLACE IS WAITING / 003</div>
        <h2>READY TO<br/><em>ENTER?</em></h2>
        <p>Your seat is already assigned. Find your number on the roster and sign in.</p>
        <Link className="button button-red" to="/login">ENTER THE ARENA <ArrowRight size={17}/></Link>
      </section>
    </main>
  </Shell>;
}

function Leaderboard() {
  const [rows,setRows] = useState([]);
  const [prevRanks,setPrevRanks] = useState(readSavedRanks);
  const [loading,setLoading] = useState(true);
  const [error,setError] = useState("");

  async function loadStandings() {
    if (!supabase || !isSupabaseConfigured) {
      setError("The leaderboard is not connected yet. Configure Supabase and try again.");
      setLoading(false);
      return;
    }
    setLoading(true);
    setError("");
    try {
      let { data, error: queryError } = await supabase
        .from("leaderboard_precise")
        .select("rank,username,total_points,games_scored,first_place_finishes")
        .order("rank", { ascending: true })
        .order("username", { ascending: true });
      if (queryError) {
        const fallback = await supabase
          .from("leaderboard")
          .select("rank,username,total_points,games_scored,first_place_finishes")
          .order("rank", { ascending: true })
          .order("username", { ascending: true });
        data = fallback.data;
        queryError = fallback.error;
      }
      if (queryError) throw queryError;
      const standings = (data || []).map(row => ({
        ...row,
        rank: Number(row.rank || 0),
        total_points: Number(row.total_points || 0),
        games_scored: Number(row.games_scored || 0),
        first_place_finishes: Number(row.first_place_finishes || 0)
      }));
      const hasShalom = standings.some(row => String(row.username).toLowerCase() === "sao");
      setRows(hasShalom ? standings : [
        ...standings,
        { rank: 0, username: "Sao", total_points: 0, games_scored: 0, first_place_finishes: 0 }
      ]);
    } catch {
      setError("Standings couldn't be loaded. Please try again in a moment.");
      setRows([]);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { loadStandings(); }, []);

  const rankedRows = rows.map(row => ({ ...row, points: Number(row.total_points || 0) }));
  const rankSnapshot = rankedRows.map(row => `${row.username}:${row.rank}`).join("|");
  useEffect(() => {
    if (!rankSnapshot || loading) return;
    const current = {};
    rankedRows.forEach(row => { current[row.username] = row.rank; });
    try { localStorage.setItem(RANK_HISTORY_KEY, JSON.stringify(current)); } catch {}
  }, [rankSnapshot, loading]);

  const hasScores = rankedRows.length > 0;

  return <Shell><main className="leaderboard-page">
    <div className="leaderboard-heading">
      <div><div className="section-kicker">SEASON 01 / OFFICIAL STANDINGS</div><h1>THE<br/><em>LEADERBOARD.</em></h1><p>Verified results. One championship table.</p></div>
      <button className="button button-ghost" type="button" onClick={loadStandings} disabled={loading}>{loading ? "UPDATING..." : "REFRESH STANDINGS"}</button>
    </div>
    {error && <div className="alert error" role="alert">{error}</div>}
    {loading && <LeaderboardSkeleton />}
    {!loading && !error && !hasScores && <div className="leaderboard-empty"><Trophy size={28}/><h2>THE TABLE IS WAITING.</h2><p>Verified scores will appear here when the first results are recorded.</p></div>}
    {hasScores && <div className="leaderboard-table-wrap"><table className="leaderboard-table">
      <thead><tr><th scope="col">RANK</th><th scope="col">PLAYER</th><th scope="col">VERIFIED POINTS</th><th scope="col">SCORED ROUNDS</th></tr></thead>
      <tbody>{rankedRows.map(row => <tr className={row.rank <= 3 ? `leaderboard-top leaderboard-rank-${row.rank}` : ""} key={row.username}>
        <td><span className="leaderboard-rank">{String(row.rank).padStart(2, "0")}</span><RankChangeIndicator currentRank={row.rank} previousRank={prevRanks[row.username]}/></td>
        <td><strong>@{row.username}</strong>{Number(row.first_place_finishes || 0) > 0 && <span className="leaderboard-note">{row.first_place_finishes} first-place finishes</span>}</td>
        <td className="leaderboard-points">{row.points}</td>
        <td>{Number(row.games_scored || 0)}</td>
      </tr>)}</tbody>
    </table></div>}
  </main></Shell>;
}

function Announcements() {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    async function load() {
      if (!supabase || !isSupabaseConfigured) {
        if (active) { setError("Announcements are not connected right now."); setLoading(false); }
        return;
      }
      const { data, error: queryError } = await supabase
        .from("announcements")
        .select("id,title,body,created_at")
        .eq("published", true)
        .order("created_at", { ascending: false });
      if (!active) return;
      if (queryError) setError("Tournament updates could not be loaded. Please try again shortly.");
      else setItems(data || []);
      setLoading(false);
    }
    load().catch(() => {
      if (!active) return;
      setError("Tournament updates could not be loaded. Check your connection and try again.");
      setLoading(false);
    });
    return () => { active = false; };
  }, []);

  return <Shell><main className="announcements-page">
    <div className="section-kicker">SEASON 01 / OFFICIAL BROADCAST</div>
    <h1>THE<br/><em>ANNOUNCEMENTS.</em></h1>
    <p className="announcements-intro">Competition updates from the JohnAyo Games organisers.</p>
    {error && <div className="alert error" role="alert">{error}</div>}
    {loading ? <div className="announcements-loading" role="status" aria-label="Loading announcements"><i/><i/><i/></div> : !error && items.length === 0 ? <div className="leaderboard-empty"><Bell size={28}/><h2>NO UPDATES YET.</h2><p>Official tournament announcements will appear here.</p></div> : <div className="announcements-list">{items.map((item, index) => <article className="announcement-item" key={item.id}><span className="announcement-number">{String(index + 1).padStart(2, "0")}</span><div><time>{new Intl.DateTimeFormat(undefined, { dateStyle: "long" }).format(new Date(item.created_at))}</time><h2>{item.title}</h2><p>{item.body}</p></div></article>)}</div>}
  </main></Shell>;
}

function NotFound() { return <Shell><main className="login-page"><h1>404<br/><em>OUT OF BOUNDS.</em></h1><Link className="button button-red" to="/">RETURN HOME</Link></main></Shell>; }

export default function App() {
  return <AuthProvider><Suspense fallback={<main className="route-loading" role="status">Loading page…</main>}><Routes>
    <Route path="/" element={<Home/>}/>
    <Route path="/register" element={<Navigate to="/login" replace/>}/>
    <Route path="/login" element={<Login/>}/>
    <Route path="/leaderboard" element={<Leaderboard/>}/>
    <Route path="/announcements" element={<Announcements/>}/>
    <Route path="/player/dashboard" element={<ProtectedRoute role="player"><PlayerDashboard/></ProtectedRoute>}/>
    <Route path="/trivia" element={<ProtectedRoute role="player"><Trivia/></ProtectedRoute>}/>
    <Route path="/wordsmith" element={<ProtectedRoute role="player"><Wordsmith/></ProtectedRoute>}/>
    <Route path="/draw-and-guess" element={<ProtectedRoute role="player"><DrawGuess/></ProtectedRoute>}/>
    <Route path="/reflex" element={<ProtectedRoute role="player"><Reflex/></ProtectedRoute>}/>
    <Route path="/reflex/stages" element={<ProtectedRoute role="player"><ReflexStageHub/></ProtectedRoute>}/>
    <Route path="/reflex/stage/:stage" element={<ProtectedRoute role="player"><ReflexStagePlay/></ProtectedRoute>}/>
    <Route path="/word-puzzles" element={<ProtectedRoute role="player"><Wordsmith/></ProtectedRoute>}/>
    <Route path="/admin/dashboard" element={<ProtectedRoute role="admin"><AdminDashboard/></ProtectedRoute>}/>
    <Route path="/dashboard" element={<Navigate to="/player/dashboard" replace/>}/>
    <Route path="/admin" element={<Navigate to="/admin/dashboard" replace/>}/>
    <Route path="*" element={<NotFound/>}/>
  </Routes></Suspense></AuthProvider>;
}
