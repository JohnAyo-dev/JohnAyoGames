import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Clock } from "lucide-react";
import { createWordsmithAdapter } from "./integration/index.js";
import { MODE_NAMES } from "./modes/modeConfig.js";
import { fmt } from "./utils/format.js";
import WordsmithShell from "./components/WordsmithShell.jsx";
import Instructions from "./components/Instructions.jsx";
import ModeProgress from "./components/ModeProgress.jsx";
import QuestionCard from "./components/QuestionCard.jsx";
import ModeTransition from "./components/ModeTransition.jsx";
import Results from "./components/Results.jsx";

export default function Wordsmith({ supabase, profile, onSignOut }) {
  const adapter = useMemo(() => createWordsmithAdapter({ supabase }), [supabase]);
  const [phase, setPhase] = useState("loading");
  const [error, setError] = useState("");
  const [state, setState] = useState(null);
  const [remaining, setRemaining] = useState(0);
  const [starting, setStarting] = useState(false);
  const [transition, setTransition] = useState(null);
  const refreshPending = useRef(false);
  const lastMode = useRef(null);

  const applyState = useCallback(data => {
    if (!data) return;
    setState(data);
    if (data.status === "not_started") {
      lastMode.current = null;
      setTransition(null);
      setPhase("instructions");
    } else if (data.status === "completed") {
      lastMode.current = null;
      setTransition(null);
      setPhase("completed");
    } else {
      if (lastMode.current !== null && data.current_mode > lastMode.current) {
        const finishedMode = (data.modes || []).find(m => m.mode === lastMode.current);
        const nextMode = (data.modes || []).find(m => m.mode === data.current_mode);
        if (finishedMode) {
          setTransition({
            finishedMode: { ...finishedMode, name: MODE_NAMES[finishedMode.mode - 1] },
            nextMode: nextMode ? { ...nextMode, name: MODE_NAMES[nextMode.mode - 1] } : null
          });
        }
      }
      lastMode.current = data.current_mode;
      setPhase("playing");
      setRemaining(data.remaining_seconds ?? 0);
    }
  }, []);

  const refreshState = useCallback(async () => {
    const data = await adapter.getState();
    applyState(data);
  }, [adapter, applyState]);

  useEffect(() => {
    let active = true;
    refreshState()
      .catch(err => {
        if (!active) return;
        setError(err.message || "Could not load your Wordsmith attempt.");
        setPhase("error");
      });
    return () => { active = false; };
  }, [refreshState]);

  useEffect(() => {
    if (phase !== "playing" || !state?.expires_at) return;
    const expiresMs = new Date(state.expires_at).getTime();
    const tick = () => {
      const left = Math.max(0, Math.ceil((expiresMs - Date.now()) / 1000));
      setRemaining(left);
      if (left === 0 && !refreshPending.current) {
        refreshPending.current = true;
        refreshState()
          .catch(err => setError(err.message || "Could not advance to the next mode."))
          .finally(() => { refreshPending.current = false; });
      }
    };
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [phase, state?.expires_at, refreshState]);

  async function startRun() {
    setStarting(true);
    setError("");
    try {
      applyState(await adapter.start());
    } catch (err) {
      setError(err.message || "Could not start The Wordsmith.");
    } finally {
      setStarting(false);
    }
  }

  async function handleAnswer(questionId, answer) {
    const result = await adapter.submitAnswer(questionId, answer);
    await refreshState();
    return result;
  }

  async function handleGuess(questionId, guess) {
    const result = await adapter.submitGuess(questionId, guess);
    await refreshState();
    return result;
  }

  async function handleHint(questionId) {
    await adapter.useHint(questionId);
    await refreshState();
  }

  const activeMode = state?.current_mode;
  const modePoints = (state?.modes || []).find(m => m.mode === activeMode)?.points ?? 0;

  return <WordsmithShell onSignOut={onSignOut} profile={profile}>
    {error && <div className="alert error" role="alert">{error}</div>}
    {phase === "loading" && <div className="ws-loading" role="status">LOADING THE WORDSMITH...</div>}
    {phase === "error" && <div className="alert error" role="alert">The Wordsmith could not be loaded. Check your connection and try again.</div>}
    {phase === "instructions" && <Instructions onStart={startRun} starting={starting}/>}
    {phase === "completed" && state && <Results state={state} profile={profile}/>}
    {phase === "playing" && state && <div className="ws-panel">
      <div className="ws-run-head">
        <div>
          <div className="section-kicker">MODE {String(activeMode).padStart(2, "0")} OF 06 / {MODE_NAMES[activeMode - 1]?.toUpperCase()}</div>
          <h2>{MODE_NAMES[activeMode - 1]}</h2>
        </div>
        <div className={`ws-timer ${remaining <= 30 ? "ws-timer-low" : ""}`}><Clock size={18}/><span>{fmt(remaining)}</span></div>
      </div>
      <div className="ws-mode-points">MODE SCORE: <strong>{modePoints} PTS</strong></div>
      <ModeProgress modes={state.modes}/>
      <div className="ws-question-list">
        {(state.questions || []).map(q => <QuestionCard
          key={q.question_id}
          question={q}
          mode={activeMode}
          disabled={starting || remaining <= 0}
          onAnswer={handleAnswer}
          onHint={handleHint}
          onGuess={handleGuess}
        />)}
      </div>
      <div className="ws-mode-footer">
        <p>One attempt. Each mode advances automatically when its server clock expires; refreshing or disconnecting never grants extra time.</p>
      </div>
      {transition && <ModeTransition
        finishedMode={transition.finishedMode}
        nextMode={transition.nextMode}
        onContinue={() => setTransition(null)}
      />}
    </div>}
  </WordsmithShell>;
}
