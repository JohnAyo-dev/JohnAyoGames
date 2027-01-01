import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, ShieldCheck, Timer, Zap } from "lucide-react";
import { supabase } from "../supabase.js";
import { useAuth } from "../contexts/AuthContext.jsx";
import "./reflex.css";

const STAGES = [
  ["Quick Trigger", "EASY", "React to eight randomly timed signals."],
  ["Colour Rush", "EASY", "Match the named colour under pressure."],
  ["Rapid Fire", "MEDIUM", "Choose HIT or PASS for each symbol."],
  ["Target Hunt", "MEDIUM", "Find the matching target in a growing grid."],
  ["Flash Memory", "HARD", "Watch the sequence, then repeat it."],
  ["Dodge", "EXPERT", "Move one lane to avoid blocked paths."]
];

function rpc(name, args) {
  return supabase.rpc(name, args).then(({ data, error }) => {
    if (error) throw error;
    return data;
  });
}

const uuid = () => crypto.randomUUID();

export default function Reflex() {
  const { profile, signOut } = useAuth();
  const [gameState, setGameState] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [phase, setPhase] = useState("ready");
  const [round, setRound] = useState(1);
  const [mistakes, setMistakes] = useState(0);
  const [result, setResult] = useState(null);
  const [recoveryOpen, setRecoveryOpen] = useState(false);
  const [recoveryText, setRecoveryText] = useState("");
  const [recoveryCategory, setRecoveryCategory] = useState("device_fault");
  const clock = useRef({ base: 0, perf: 0, seq: 0, attempt: null });
  const pending = useRef(Promise.resolve());
  const signalTimer = useRef(null);

  const load = useCallback(async () => {
    setLoading(true);
    setNotice("");
    try {
      const data = await rpc("reflex_get_state", {});
      setGameState(data);
      const active = data?.open_attempt;
      if (active) {
        clock.current = {
          base: Number(active.resume_base_ms || 0),
          perf: performance.now(),
          seq: (active.events || []).reduce((n, event) => Math.max(n, Number(event.seq || 0)), 0),
          attempt: active.id
        };
        setRound(Math.min(8, Number(active.progress_valid_taps || 0) + 1));
        setMistakes(Number(active.progress_mistakes || 0));
        setPhase("resume");
      } else {
        setPhase("ready");
      }
    } catch (error) {
      setNotice(error.message || "REFLEX could not load. Please try again.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); return () => clearTimeout(signalTimer.current); }, [load]);

  useEffect(() => {
    if (!gameState?.open_attempt) return undefined;
    const heartbeat = setInterval(() => { void saveEvent("heartbeat"); }, 10000);
    const visibility = () => {
      if (document.hidden) {
        clearTimeout(signalTimer.current);
        setPhase(current => current === "armed" || current === "signal" ? "resume" : current);
      }
      void saveEvent("visibility", { hidden: document.hidden });
    };
    document.addEventListener("visibilitychange", visibility);
    return () => {
      clearInterval(heartbeat);
      document.removeEventListener("visibilitychange", visibility);
    };
  }, [gameState?.open_attempt?.id]);

  const eventTime = () => Math.max(0, Math.round(clock.current.base + performance.now() - clock.current.perf));
  const saveEvent = (type, extra = {}) => {
    const event = { id: uuid(), seq: ++clock.current.seq, type, t: eventTime(), ...extra };
    pending.current = pending.current.catch(() => {}).then(async () => {
      const response = await rpc("reflex_record_events", {
        p_attempt_id: clock.current.attempt,
        p_events: [event]
      });
      if (response?.code === "INTEGRITY_REJECTED") throw new Error("The attempt needs organiser review. Please use the recovery request option.");
      if (response?.state) setGameState(response.state);
      return response;
    });
    pending.current.catch(error => setNotice(error.message || "Your attempt could not be saved."));
    return pending.current;
  };

  async function startAttempt() {
    setBusy(true); setNotice("");
    try {
      const data = await rpc("reflex_start_attempt", { p_stage: 1, p_start_request_id: uuid() });
      setGameState(data);
      if (data?.open_attempt) {
        clock.current = {
          base: Number(data.open_attempt.resume_base_ms || 0),
          perf: performance.now(), seq: 0, attempt: data.open_attempt.id
        };
        setRound(1); setMistakes(0); setPhase("ready");
      }
    } catch (error) {
      setNotice(error.message || "The attempt could not be started.");
    } finally { setBusy(false); }
  }

  async function armRound(resuming = false) {
    const attemptId = clock.current.attempt;
    if (!attemptId || busy) return;
    setBusy(true); setNotice("");
    try {
      if (resuming) await saveEvent("resume");
      const armSeq = (gameState?.open_attempt?.arm_cursor || 0) + 1;
      const arm = await rpc("reflex_arm_round", { p_attempt_id: attemptId, p_arm_seq: armSeq });
      if (!arm?.ok) throw new Error("The server could not arm this round.");
      // Queue the arm event immediately. Waiting for its write round-trip here
      // would add network latency to the controlled foreperiod.
      void saveEvent("arm", { round, arm_seq: armSeq });
      setPhase("armed");
      signalTimer.current = setTimeout(() => {
        setPhase(current => current === "armed" ? "signal" : current);
        void saveEvent("signal", { round, arm_seq: armSeq });
      }, Number(arm.foreperiod_ms));
    } catch (error) {
      setNotice(error.message || "This round could not be started.");
    } finally { setBusy(false); }
  }

  async function pressTarget(event) {
    if (phase !== "armed" && phase !== "signal") return;
    event.preventDefault();
    clearTimeout(signalTimer.current);
    const falseStart = phase === "armed";
    setPhase(falseStart ? "lockout" : "saving");
    if (falseStart) setMistakes(value => value + 1);
    const response = await saveEvent("tap", {
      trusted: event.nativeEvent.isTrusted,
      button: event.button ?? 0
    });
    if (response?.failed) {
      setNotice("This attempt ended under the technical timeout rules.");
      setGameState(response.state);
      setPhase("ready");
      return;
    }
    if (falseStart) {
      setTimeout(() => setPhase("ready"), 600);
      return;
    }
    if (round >= 8) {
      setBusy(true);
      try {
        await pending.current;
        const submitted = await rpc("reflex_submit_attempt", {
          p_attempt_id: clock.current.attempt,
          p_outcome: "complete",
          p_idempotency_key: uuid(),
          p_final_events: null,
          p_reason: null
        });
        setResult(submitted?.attempt || null);
        setGameState(submitted?.state || gameState);
        setPhase("finished");
      } catch (error) {
        setNotice(error.message || "The result could not be submitted.");
        setPhase("ready");
      } finally { setBusy(false); }
    } else {
      setRound(value => value + 1);
      setPhase("ready");
    }
  }

  const stages = gameState?.stages || [];
  const stageOne = stages[0];
  const canStart = gameState?.competition?.launched && gameState?.competition?.benchmarks_ready &&
    gameState?.game?.is_open && stageOne?.status === "available";
  const active = Boolean(gameState?.open_attempt);

  async function requestRecovery(event) {
    event.preventDefault();
    const attemptId = clock.current.attempt;
    if (!attemptId || recoveryText.trim().length < 3) return;
    setBusy(true);
    try {
      await rpc("reflex_report_recovery", {
        p_attempt_id: attemptId,
        p_category: recoveryCategory,
        p_description: recoveryText.trim(),
        p_client_checkpoint: { visible_round: round, visible_mistakes: mistakes }
      });
      setNotice("Recovery request recorded for organiser review.");
      setRecoveryOpen(false);
    } catch (error) { setNotice(error.message || "Recovery request could not be recorded."); }
    finally { setBusy(false); }
  }

  return <div className="app-shell reflex-shell">
    <header className="topbar">
      <Link to="/" className="brand"><span className="brand-mark">JG</span><span>JOHNAYO <b>GAMES</b></span></Link>
      <nav aria-label="Main navigation"><Link to="/player/dashboard" className="nav-login">PLAYER HOME</Link><Link to="/leaderboard" className="nav-login">LEADERBOARD</Link><button className="nav-cta" type="button" onClick={signOut}>SIGN OUT <ArrowRight size={14}/></button></nav>
    </header>
    <main className="reflex-page">
      <div className="section-kicker">SEASON 01 / GAME 04 / INDIVIDUAL</div>
      <div className="reflex-heading"><div><h1>RE<span>F</span>LEX.</h1><p>Speed matters. Accuracy matters too.</p><small>Signed in as {profile?.display_name || profile?.full_name || profile?.username}</small></div><div className="reflex-total"><span>MAXIMUM</span><strong>600</strong><small>POINTS</small></div></div>
      {notice && <div className="alert error" role="alert">{notice}</div>}
      {loading ? <div className="reflex-loading" role="status">Loading your official game state.</div> : <>
        <section className="reflex-rules">
          <div><Zap/><h2>QUICK TRIGGER / STAGE 01</h2><p>Complete eight rounds. Press once the target appears. A press before the signal is a mistake and adds two seconds.</p></div>
          <ul><li>Two official attempts; both are recorded.</li><li>Your faster adjusted time sets the stage result.</li><li>Stages unlock in order after both attempts are resolved.</li></ul>
        </section>
        <section className="reflex-arena" aria-live="polite">
          <div className="reflex-arena-top"><span>STAGE 01 / QUICK TRIGGER</span><span>{active ? `ROUND ${Math.min(round, 8)} OF 8` : stageOne?.status?.toUpperCase() || "AVAILABLE"}</span></div>
          {!active && !result && <div className="reflex-arena-intro"><Timer/><h2>{canStart ? "READY WHEN YOU ARE." : "COMPETITION NOT OPEN"}</h2><p>{canStart ? "Your official attempt will begin on the server. You can return to an active attempt after a refresh." : "Official attempts open after all six benchmark sets have been calibrated and the competition is launched."}</p><button className="button button-red" type="button" disabled={!canStart || busy} onClick={startAttempt}>{busy ? "CONNECTING..." : "START OFFICIAL ATTEMPT"}<ArrowRight size={15}/></button></div>}
          {active && <div className={`reflex-target-wrap reflex-${phase}`}>
            <div className="reflex-progress"><span>{Math.min(round - 1, 8)} / 8 SIGNALS</span><span>{mistakes} MISTAKES</span></div>
            <button className="reflex-target" type="button" onPointerDown={pressTarget} disabled={!['armed','signal'].includes(phase)} aria-label={phase === "signal" ? "Signal is active: tap now" : "Wait for the signal"}>
              {phase === "signal" ? "TAP" : phase === "armed" ? "WAIT" : phase === "lockout" ? "HOLD" : phase === "saving" ? "SAVING" : "READY"}
            </button>
            {phase === "ready" && <button className="button button-ghost" disabled={busy} onClick={() => armRound(false)}>ARM ROUND {round}</button>}
            {phase === "resume" && <button className="button button-ghost" disabled={busy} onClick={() => armRound(true)}>RESUME ROUND {round}</button>}
            <p>{phase === "armed" ? "Wait for the signal. Early presses count as mistakes." : phase === "signal" ? "Signal live. Tap now." : "Use one deliberate tap when the signal appears."}</p>
            {!recoveryOpen ? <button className="reflex-recovery" disabled={busy} onClick={() => setRecoveryOpen(true)}>REPORT A TECHNICAL ISSUE</button> : <form className="reflex-recovery-form" onSubmit={requestRecovery}><label htmlFor="reflex-category">Issue type</label><select id="reflex-category" value={recoveryCategory} onChange={event => setRecoveryCategory(event.target.value)}><option value="device_fault">Device fault</option><option value="browser_crash">Browser crash</option><option value="network_outage">Network outage</option><option value="other">Other</option></select><label htmlFor="reflex-recovery">Describe what happened</label><textarea id="reflex-recovery" minLength={3} maxLength={1000} required value={recoveryText} onChange={event => setRecoveryText(event.target.value)} /><div><button className="reflex-recovery" type="button" onClick={() => setRecoveryOpen(false)}>CANCEL</button><button className="button button-ghost" type="submit" disabled={busy || recoveryText.trim().length < 3}>SEND FOR REVIEW</button></div></form>}
          </div>}
          {result && <div className="reflex-result"><ShieldCheck/><h2>ATTEMPT RECORDED</h2><p>Raw time {((result.raw_completion_ms || 0) / 1000).toFixed(2)}s / {result.mistake_count} mistakes / adjusted time {((result.adjusted_completion_ms || 0) / 1000).toFixed(2)}s</p><strong>{result.score ?? "--"} / 100</strong><button className="button button-ghost" onClick={() => { setResult(null); void load(); }}>VIEW STAGE STATUS</button></div>}
          {!active && stageOne?.attempts?.length > 0 && <div className="reflex-attempts"><h3>OFFICIAL ATTEMPTS</h3>{stageOne.attempts.map(attempt => <div key={attempt.id}><span>ATTEMPT {attempt.attempt_number}</span><strong>{attempt.status === "completed" ? `${(attempt.adjusted_completion_ms / 1000).toFixed(2)}s adjusted  ${attempt.score} pts` : attempt.status.toUpperCase()}</strong></div>)}</div>}
        </section>
        <section className="reflex-stages"><div className="section-kicker">THE SIX STAGES</div>{STAGES.map(([name, difficulty, description], index) => { const stage = stages[index]; return <article className={stage?.status === "passed" ? "passed" : ""} key={name}><span>{String(index + 1).padStart(2, "0")}</span><div><h3>{name}</h3><p>{description}</p></div><b>{difficulty}</b><small>{stage?.status?.replaceAll("_", " ") || "LOCKED"}</small></article>; })}</section>
      </>}
    </main>
    <footer><span>JOHNAYO GAMES <b>SEASON 01</b></span><span>DIFFERENT LOCATIONS. ONE LEADERBOARD.</span></footer>
  </div>;
}
