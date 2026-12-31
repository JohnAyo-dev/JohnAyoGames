import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, LockKeyhole, ShieldCheck } from "lucide-react";
import { supabase } from "../../supabase.js";
import { useAuth } from "../../contexts/AuthContext.jsx";
import { REFLEX_STAGES } from "../../reflex/stageCatalog.js";
import "../reflex.css";

export default function StageHub() {
  const { profile, signOut } = useAuth();
  const [state, setState] = useState(null);
  const [leaders, setLeaders] = useState([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const load = useCallback(async () => {
    setLoading(true); setError("");
    const { data, error: rpcError } = await supabase.rpc("reflex_get_state");
    if (rpcError) setError(rpcError.message || "REFLEX status could not be loaded.");
    else {
      setState(data);
      const { data: board } = await supabase.from("reflex_leaderboard_precise").select("username,status,rank,total_score,jags_score,combined_adjusted_ms,total_mistakes,stage06_score,stages_completed,points_so_far").order("board_section").order("rank", { ascending: true, nullsFirst: false });
      setLeaders(board || []);
    }
    setLoading(false);
  }, []);
  useEffect(() => { void load(); }, [load]);
  const stages = state?.stages || [];
  return <div className="app-shell reflex-shell reflex-stage-shell">
    <header className="topbar"><Link to="/" className="brand"><span className="brand-mark">JG</span><span>JOHNAYO <b>GAMES</b></span></Link><nav aria-label="Main navigation"><Link to="/player/dashboard" className="nav-login">PLAYER HOME</Link><Link to="/leaderboard" className="nav-login">LEADERBOARD</Link><button className="nav-cta" type="button" onClick={signOut}>SIGN OUT <ArrowRight size={14}/></button></nav></header>
    <main className="reflex-page stage-reflex-page">
      <div className="section-kicker">SEASON 01 / GAME 04 / INDIVIDUAL</div>
      <div className="reflex-heading"><div><h1>RE<span>F</span>LEX.</h1><p>Six stages. Two official attempts per stage.</p><small>{profile?.display_name || profile?.full_name || profile?.username}</small></div><div className="reflex-total"><span>MAXIMUM</span><strong>600</strong><small>POINTS</small></div></div>
      {error && <div className="alert error" role="alert">{error}</div>}
      {loading ? <div className="reflex-loading" role="status">Loading official stage status…</div> : <section className="reflex-stages stage-hub-list" aria-label="REFLEX stages">
        {REFLEX_STAGES.map(stage => {
          const saved = stages.find(item => Number(item.stage) === stage.stage) || {};
          const allowed = saved.status === "available" || saved.status === "in_progress";
          const target = stage.stage === 1 ? "/reflex" : stage.path;
          const attempts = saved.attempts || [];
          return <article key={stage.stage} className="stage-hub-row">
            <span>{String(stage.stage).padStart(2,"0")}</span><div><strong>{stage.name}</strong><small>{stage.difficulty} · {saved.status || "locked"}</small>{attempts.length > 0 && <small>{attempts.length} official attempt slot{attempts.length === 1 ? "" : "s"} used</small>}</div>
            {allowed ? <Link className="button button-ghost" to={target}>{saved.status === "in_progress" ? "RESUME" : "OPEN STAGE"} <ArrowRight size={14}/></Link> : <span className="stage-hub-lock">{saved.status === "passed" ? <><ShieldCheck size={15}/> PASSED</> : <><LockKeyhole size={15}/> {String(saved.status || "locked").toUpperCase()}</>}</span>}
          </article>;
        })}
      </section>}
      {!loading && <p className="stage-footnote">A stage unlocks only after both official attempts are resolved and at least one is successful. A pending recovery request does not unlock progression.</p>}
      {!loading && <section className="stage-board" aria-labelledby="reflex-board-heading"><div className="section-kicker">OFFICIAL REFLEX STANDINGS</div><h2 id="reflex-board-heading">THE REFLEX TABLE</h2>{leaders.length === 0 ? <p>No official results yet.</p> : <ol>{leaders.map((row,index) => <li key={`${row.username}-${row.status}`}><span>{row.status === "completed" ? String(row.rank).padStart(2,"0") : "—"}</span><strong>@{row.username}</strong><small>{row.status === "completed" ? `${Number(row.total_score).toFixed(2)} total · ${Number(row.jags_score).toFixed(8)} JAGS` : `IN PROGRESS · ${row.stages_completed}/6 stages`}</small></li>)}</ol>}</section>}
    </main>
  </div>;
}
