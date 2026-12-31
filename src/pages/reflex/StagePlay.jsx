import { useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { ArrowRight, ShieldCheck, Timer } from "lucide-react";
import { supabase } from "../../supabase.js";
import { useAuth } from "../../contexts/AuthContext.jsx";
import { STAGE_CONFIG } from "../../reflex/stageCatalog.js";
import "../reflex.css";

const OUTBOX_KEY = "jags-reflex-stage-outbox-v1";
const uid = () => crypto.randomUUID();

function readOutbox() {
  try { return JSON.parse(localStorage.getItem(OUTBOX_KEY) || "[]"); } catch { return []; }
}
function writeOutbox(items) {
  try { localStorage.setItem(OUTBOX_KEY, JSON.stringify(items)); } catch { /* the server remains authoritative */ }
}
function rpc(name, args) {
  return supabase.rpc(name, args).then(({ data, error }) => {
    if (error) throw error;
    return data;
  });
}

function StagePrompt({ stage, prompt, send, busy, memoryBlank }) {
  if (!prompt) return <p role="status">Loading the next server challenge…</p>;
  if (stage === 2) return <>
    <p className="stage-instruction">Select the colour named by the prompt.</p>
    <h2 className="stage-prompt">{prompt.label}</h2>
    <div className="stage-choice-grid" style={{ "--choice-count": prompt.choices?.length || 3 }}>
      {(prompt.choices || []).map(choice => <button key={choice.id} type="button" disabled={busy} onClick={() => send(choice.id)} className="stage-choice">
        <span className={`colour-swatch colour-${choice.colour}`} aria-hidden="true" />{choice.label}
      </button>)}
    </div>
  </>;
  if (stage === 3) return <>
    <p className="stage-instruction">Choose HIT for a target symbol or PASS for a decoy.</p>
    <div className="rapid-symbol" aria-label={prompt.symbol_label}>{prompt.symbol || "?"}</div>
    <div className="stage-action-row"><button type="button" disabled={busy} onClick={() => send("hit")}>HIT</button><button type="button" disabled={busy} onClick={() => send("pass")}>PASS</button></div>
  </>;
  if (stage === 4) return <>
    <p className="stage-instruction">Find the one item matching the target.</p>
    <div className="hunt-target">TARGET <strong>{prompt.target_label}</strong></div>
    <div className="hunt-grid" style={{ "--grid-size": prompt.size || 3 }} role="group" aria-label={`${prompt.size} by ${prompt.size} target board`}>
      {(prompt.cells || []).map((cell, index) => <button key={cell.id ?? index} type="button" disabled={busy} aria-label={`Cell ${index + 1}: ${cell.label}`} onClick={() => send(index)}>{cell.label}</button>)}
    </div>
  </>;
  if (stage === 5) return <>
    <p className="stage-instruction">Watch the sequence. Enter it once the input phase starts.</p>
    {prompt.phase === "presentation" ? <div className="flash-sequence" aria-live="polite">{prompt.visible_symbol && !memoryBlank ? <span>{prompt.visible_symbol}</span> : <span className="flash-blank" aria-label="Blank interval" />}</div> : <>
      <div className="flash-entry" aria-label={`Sequence entry ${prompt.entered_count || 0} of ${prompt.length}`}>
        {(prompt.entered || []).map((symbol, index) => <span key={`${index}-${symbol}`}>{symbol}</span>)}
        <small>{prompt.entered_count || 0} / {prompt.length}</small>
      </div>
      <div className="symbol-pad">{(prompt.symbols || []).map(symbol => <button key={symbol.id} type="button" disabled={busy} onClick={() => send(symbol.id)} aria-label={`Enter ${symbol.label}`}>{symbol.glyph}</button>)}</div>
      {prompt.can_clear && <button className="stage-secondary" type="button" disabled={busy} onClick={() => send("clear")}>CLEAR ENTRY</button>}
    </>}
  </>;
  if (stage === 6) return <>
    <p className="stage-instruction">Move at most one lane. Avoid both blocked lanes in every row.</p>
    <div className="dodge-course" aria-label={`${prompt.beats} beat obstacle course`}>
      {(prompt.rows || []).map((row, index) => <div key={index} className="dodge-row"><span>BEAT {index + 1}</span>{[0, 1, 2, 3].map(lane => <i key={lane} className={row.blocked?.includes(lane) ? "blocked" : "open"}>{row.blocked?.includes(lane) ? "BLOCKED" : "OPEN"}</i>)}</div>)}
    </div>
    <div className="lane-pad" aria-label="Choose your lane for this beat">{[0, 1, 2, 3].map(lane => <button key={lane} type="button" disabled={busy} aria-label={`Lane ${lane + 1}`} onClick={() => send(lane)}>{lane + 1}</button>)}</div>
    <small className="lane-status">Current lane: {Number(prompt.current_lane ?? 1) + 1}</small>
  </>;
  return <p role="alert">This stage configuration is unavailable.</p>;
}

export default function StagePlay() {
  const { stage: rawStage } = useParams();
  const stage = Number(rawStage);
  const config = STAGE_CONFIG[stage];
  const { profile, signOut } = useAuth();
  const [state, setState] = useState(null);
  const [attempt, setAttempt] = useState(null);
  const [prompt, setPrompt] = useState(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [result, setResult] = useState(null);
  const [syncing, setSyncing] = useState(!navigator.onLine);
  const [recoveryOpen, setRecoveryOpen] = useState(false);
  const [recoveryText, setRecoveryText] = useState("");
  const [recoveryCategory, setRecoveryCategory] = useState("network_outage");
  const [memoryBlank, setMemoryBlank] = useState(false);

  const refresh = useCallback(async () => {
    const data = await rpc("reflex_get_stage_state", { p_stage: stage });
    setState(data);
    setAttempt(data?.attempt || null);
    setPrompt(data?.prompt || null);
    setResult(data?.result || null);
  }, [stage]);

  useEffect(() => { refresh().catch(error => setNotice(error.message || "Stage state could not be loaded.")); }, [refresh]);

  const flushOutbox = useCallback(async () => {
    const items = readOutbox().filter(item => item.stage === stage);
    if (!items.length || !navigator.onLine) return;
    setSyncing(true);
    for (const item of items) {
      try {
        const response = await rpc("reflex_stage_action", {
          p_attempt_id: item.attemptId,
          p_event_id: item.eventId,
          p_action: item.action
        });
        writeOutbox(readOutbox().filter(pending => pending.eventId !== item.eventId));
        if (response?.state) setState(response.state);
        if (response?.prompt) setPrompt(response.prompt);
        if (response?.attempt) setAttempt(response.attempt);
        if (response?.result) setResult(response.result);
        if (response?.result) await refresh();
      } catch (error) {
        setNotice(error.message || "Your action is saved locally and will retry after reconnecting.");
        break;
      }
    }
    setSyncing(false);
  }, [stage]);

  useEffect(() => {
    const online = () => { setSyncing(false); void flushOutbox(); };
    const offline = () => setSyncing(true);
    window.addEventListener("online", online);
    window.addEventListener("offline", offline);
    return () => { window.removeEventListener("online", online); window.removeEventListener("offline", offline); };
  }, [flushOutbox]);

  async function start() {
    setBusy(true); setNotice("");
    try {
      const data = await rpc("reflex_start_stage_attempt", { p_stage: stage, p_start_request_id: uid() });
      setState(data?.state || data);
      setAttempt(data?.attempt || data?.state?.attempt);
      setPrompt(data?.prompt || data?.state?.prompt);
    } catch (error) { setNotice(error.message || "The official attempt could not start."); }
    finally { setBusy(false); }
  }

  async function send(answer) {
    if (!attempt?.attempt_id || busy) return;
    const item = { stage, attemptId: attempt.attempt_id, eventId: uid(), action: { round: Number(prompt?.round || 1), answer } };
    writeOutbox([...readOutbox(), item]);
    if (!navigator.onLine) { setNotice("Offline. This action is buffered and will be submitted when you reconnect; server receipt time remains official."); return; }
    setBusy(true); setNotice("");
    await flushOutbox();
    setBusy(false);
  }

  useEffect(() => {
    if (!active || stage !== 5 || prompt?.phase !== "presentation") return undefined;
    const visible = prompt.visible_symbol != null;
    setMemoryBlank(!visible);
    const delay = Math.max(0, Number(prompt.remaining_ms ?? (visible ? 800 : 300)));
    const timer = setTimeout(() => {
      if (visible) setMemoryBlank(true);
      void send("memory_next");
    }, delay);
    return () => clearTimeout(timer);
    // The server validates the minimum presentation interval; this timer only schedules the display.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, stage, prompt?.phase, prompt?.visible_symbol, prompt?.round]);

  async function requestRecovery(event) {
    event.preventDefault();
    if (!attempt?.attempt_id || recoveryText.trim().length < 3) return;
    setBusy(true);
    try {
      await rpc("reflex_report_recovery", {
        p_attempt_id: attempt.attempt_id,
        p_category: recoveryCategory,
        p_description: recoveryText.trim(),
        p_client_checkpoint: { progress, mistakes, stage }
      });
      setNotice("Recovery request is recorded for organiser review. The attempt remains in its current slot while review is pending.");
      setRecoveryOpen(false);
    } catch (error) { setNotice(error.message || "Recovery request could not be recorded."); }
    finally { setBusy(false); }
  }

  const progress = Number(attempt?.progress_valid_taps || state?.progress || 0);
  const mistakes = Number(attempt?.progress_mistakes || state?.mistakes || 0);
  const rounds = config?.rounds || 0;
  const canStart = state?.can_start === true;
  const active = attempt?.status === "in_progress";

  return <div className="app-shell reflex-shell">
    <header className="topbar"><Link to="/" className="brand"><span className="brand-mark">JG</span><span>JOHNAYO <b>GAMES</b></span></Link><nav aria-label="Main navigation"><Link to="/player/dashboard" className="nav-login">PLAYER HOME</Link><Link to="/leaderboard" className="nav-login">LEADERBOARD</Link><button className="nav-cta" type="button" onClick={signOut}>SIGN OUT <ArrowRight size={14}/></button></nav></header>
    <main className="reflex-page">
      <div className="section-kicker">SEASON 01 / GAME 04 / STAGE {String(stage).padStart(2, "0")}</div>
      <div className="reflex-heading"><div><h1>RE<span>F</span>LEX.</h1><p>{config?.name || "Unknown stage"} · {REFLEX_DIFFICULTY[stage]}</p><small>Signed in as {profile?.display_name || profile?.full_name || profile?.username}</small></div><div className="reflex-total"><span>ATTEMPT</span><strong>{attempt?.attempt_number || "—"}</strong><small>OF 2</small></div></div>
      {notice && <div className="alert error" role="status">{notice}</div>}
      <section className="reflex-arena stage-arena" aria-live="polite">
        <div className="reflex-arena-top"><span>STAGE {String(stage).padStart(2, "0")} / {config?.name?.toUpperCase()}</span><span>{active ? `ROUND ${Math.min(progress + 1, rounds)} OF ${rounds}` : state?.status?.toUpperCase() || "LOADING"}</span></div>
        <div className="stage-metrics"><span>{mistakes} mistakes</span><span>{mistakes * 2}s penalty</span><span>{syncing ? "Sync pending" : "Synced"}</span></div>
        {!active && !result && <div className="reflex-arena-intro"><Timer/><h2>{canStart ? "READY WHEN YOU ARE." : "STAGE LOCKED OR NOT OPEN"}</h2><p>Two official attempts are recorded by the server. Correctness, mistakes, elapsed time and score are validated server-side.</p><button className="button button-red" type="button" disabled={!canStart || busy} onClick={start}>{busy ? "CONNECTING…" : "START OFFICIAL ATTEMPT"}<ArrowRight size={15}/></button></div>}
        {active && <div className="stage-game"><StagePrompt stage={stage} prompt={prompt} send={send} busy={busy || syncing}/><div className="stage-progress" aria-label={`Progress ${progress} of ${rounds}`}><span style={{ width: `${Math.min(100, progress / rounds * 100)}%` }}/></div><button type="button" className="reflex-recovery" disabled={busy} onClick={() => setNotice("For a technical failure, keep this attempt open and submit a recovery request through the JAGS organiser support channel. A pending review does not create a third attempt or unlock the next stage.")}>TECHNICAL FAILURE / RECOVERY POLICY</button></div>}
        {result && <div className="reflex-result"><ShieldCheck/><h2>ATTEMPT RECORDED</h2><p>Raw {(result.raw_completion_ms / 1000).toFixed(2)}s · {result.mistake_count} mistakes · adjusted {(result.adjusted_completion_ms / 1000).toFixed(2)}s</p><strong>{result.score} / 100</strong>{state?.can_start && <button className="button button-red" type="button" disabled={busy} onClick={start}>START OFFICIAL ATTEMPT 2 <ArrowRight size={15}/></button>}<p>Both official attempts are required before the next stage unlocks.</p></div>}
        {active && (!recoveryOpen ? <button type="button" className="reflex-recovery" disabled={busy} onClick={() => setRecoveryOpen(true)}>REPORT A TECHNICAL FAILURE</button> : <form className="reflex-recovery-form" onSubmit={requestRecovery}><label htmlFor="stage-recovery-category">Issue type</label><select id="stage-recovery-category" value={recoveryCategory} onChange={event => setRecoveryCategory(event.target.value)}><option value="device_fault">Device fault</option><option value="browser_crash">Browser crash</option><option value="network_outage">Network outage</option><option value="other">Other</option></select><label htmlFor="stage-recovery-description">Describe what happened</label><textarea id="stage-recovery-description" minLength={3} maxLength={1000} required value={recoveryText} onChange={event => setRecoveryText(event.target.value)} /><div><button className="reflex-recovery" type="button" onClick={() => setRecoveryOpen(false)}>CANCEL</button><button className="button button-ghost" type="submit" disabled={busy || recoveryText.trim().length < 3}>SEND FOR REVIEW</button></div></form>)}
        <p className="stage-footnote">Official completion time uses server receipt timestamps. Offline actions stay buffered until received; their client timestamps are not used for scoring.</p>
      </section>
      <div className="stage-back"><Link to="/reflex">RETURN TO REFLEX STATUS <ArrowRight size={14}/></Link></div>
    </main>
  </div>;
}

const REFLEX_DIFFICULTY = Object.freeze({ 2: "EASY", 3: "MEDIUM", 4: "MEDIUM", 5: "HARD", 6: "EXPERT" });
